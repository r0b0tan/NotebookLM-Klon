"""Deterministische Doubles fuer Embedding- und Chatmodell.

**Warum liegt das im Anwendungspaket und nicht unter tests/?**

Zwei Gruende, beide bewusst abgewogen (E-20):

1. Die Integrationstests sollen die *echte* Verdrahtung pruefen - Upload,
   Einlesen, Suche, Prompt-Aufbau, Zitatpruefung. Wuerden die Modelle von
   aussen in den Test injiziert, bliebe die Fabrik, die sie im Betrieb
   auswaehlt, ungetestet. Genau dort ist aber schon einmal etwas schiefgegangen
   (F-03: ein Pfad, der meldete, fertig zu sein, ohne etwas zu tun).
2. Wer das Repository auscheckt, soll den vollstaendigen Durchlauf ohne
   OpenAI-Schluessel und ohne Kosten sehen koennen. ``LLM_PROVIDER=fake``
   reicht dafuer.

Der Preis: Testcode im ausgelieferten Paket. Abgesichert ist das dadurch, dass
die Fabrik beim Einschalten laut warnt und ``LLM_PROVIDER`` im Betrieb auf
``openai`` steht.

Die Doubles sind *keine* Attrappen, die feste Antworten zurueckgeben. Sie
rechnen - nur eben nachvollziehbar statt gelernt. Ein Double, das immer
dasselbe liefert, wuerde die Zitatpruefung nie auf die Probe stellen.
"""

from __future__ import annotations

import hashlib
import math
import re
from typing import Any

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult

WORT = re.compile(r"\w+", re.UNICODE)


def _tokens(text: str) -> list[str]:
    return WORT.findall(text.lower())


class HashingEmbeddings(Embeddings):
    """Bag-of-Words, per Hash auf feste Dimensionen abgebildet.

    Kein gelerntes Modell, aber ein echtes Aehnlichkeitsmass: Texte, die
    dieselben Woerter enthalten, zeigen in dieselbe Richtung. Damit findet die
    Vektorsuche im Test tatsaechlich die passende Stelle und nicht
    irgendeine - anders als bei einem Double mit Zufallsvektoren, bei dem jeder
    Treffer gleich wahrscheinlich und der Test damit wertlos waere.

    Das Vorzeichen aus dem Hash verhindert, dass Kollisionen sich systematisch
    aufaddieren (signed hashing trick).
    """

    def __init__(self, dimensions: int = 1536) -> None:
        if dimensions <= 0:
            raise ValueError("dimensions muss positiv sein")
        self.dimensions = dimensions

    def _vector(self, text: str) -> list[float]:
        vec = [0.0] * self.dimensions
        for token in _tokens(text):
            h = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
            index = int.from_bytes(h[:4], "big") % self.dimensions
            vec[index] += 1.0 if h[4] % 2 == 0 else -1.0

        laenge = math.sqrt(sum(v * v for v in vec))
        if laenge == 0.0:
            # Leerer oder wortloser Text. Ein Nullvektor haette in der
            # Kosinus-Distanz keine definierte Richtung; eine feste Richtung
            # ist harmlos und bleibt deterministisch.
            vec[0] = 1.0
            return vec
        return [v / laenge for v in vec]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


class LexicalChatModel(BaseChatModel):
    """Beantwortet die Frage aus dem Kontextblock mit der groessten Wortdeckung.

    Das Double ahmt nicht die Sprachqualitaet eines LLM nach, sondern sein
    *Verhalten an der Schnittstelle*: Es bekommt nummerierte Kontextblocke und
    gibt einen Satz mit einer Belegziffer zurueck. Damit laeuft im Test
    derselbe Pfad wie im Betrieb - Prompt-Aufbau, Zitat-Parsing, Pruefung der
    Ziffern gegen die tatsaechlich uebergebenen Chunks.

    Findet es keine Ueberschneidung, antwortet es ohne Beleg. Dann muss die
    Anwendung den Weg 'kein gueltiger Beleg' gehen, und auch der wird geprueft.
    """

    @property
    def _llm_type(self) -> str:
        return "lexical-fake"

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        letzte = ""
        for msg in reversed(messages):
            if msg.type == "human":
                letzte = str(msg.content)
                break

        if "</gespraech>" in letzte:
            # Umformulieren kann das Double nicht. Unveraendert zurueckgeben darf es
            # die Frage nicht, das hiesse: Sie ist fuer sich verstaendlich.
            text = ""
        else:
            text = _antwort(_frage(letzte), _kontextbloecke(letzte))
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=text))])


TEXTSTELLEN = re.compile(r"<textstellen>(.*?)</textstellen>", re.DOTALL)
FRAGE = re.compile(r"^Frage:\s*(.+)$", re.MULTILINE)
# Die Quellenzeile hinter der Ziffer ist Herkunft, kein Inhalt.
BLOCK = re.compile(
    r"^\[(\d+)\]\s*(?:\(Quelle: [^\n]*, Seite \d+\)\n)?(.*?)(?=^\[\d+\]|\Z)",
    re.MULTILINE | re.DOTALL,
)


def _frage(nachricht: str) -> str:
    """Holt die eigentliche Frage aus der Nachricht.

    Das muss sein, weil die Nachricht ausser der Frage auch alle Textstellen
    enthaelt. Wer hier die ganze Nachricht als Frage nimmt, bekommt eine
    Wortdeckung mit *jedem* Satz des Dokuments - und das Double antwortet
    dann mit dem laengsten Satz statt mit dem passenden. Genau dieser Fehler
    ist schon einmal passiert (F-09).
    """
    treffer = FRAGE.search(nachricht)
    return treffer.group(1).strip() if treffer else nachricht


def _kontextbloecke(nachricht: str) -> list[tuple[int, str]]:
    """Liest die nummerierten Kontextblocke zurueck - nur aus dem Quellenblock.

    Die Begrenzung auf <textstellen> verhindert, dass Belegziffern aus der
    Systemnachricht oder aus dem Gespraechsverlauf als Textstelle gelten.
    """
    bereich = TEXTSTELLEN.search(nachricht)
    if bereich is None:
        return []
    return [(int(m.group(1)), m.group(2)) for m in BLOCK.finditer(bereich.group(1).strip())]


def _antwort(frage: str, bloecke: list[tuple[int, str]]) -> str:
    frage_tokens = set(_tokens(frage))
    # Wortarten ohne Aussagekraft wuerden jeden Block gleich gut treffen.
    frage_tokens -= {"wie", "was", "wer", "wo", "wann", "warum", "welche", "welcher",
                     "ist", "sind", "der", "die", "das", "den", "dem", "des", "und",
                     "lang", "lange", "viel", "es", "ein", "eine", "im", "in"}

    bester: tuple[int, int, str] | None = None
    for nummer, inhalt in bloecke:
        deckung = len(frage_tokens & set(_tokens(inhalt)))
        if deckung and (bester is None or deckung > bester[0]):
            bester = (deckung, nummer, inhalt)

    if bester is None:
        return "Dazu steht nichts in den Quellen."

    _, nummer, inhalt = bester
    satz = _bester_satz(frage_tokens, inhalt)
    return f"{satz} [{nummer}]"


def _bester_satz(frage_tokens: set[str], inhalt: str) -> str:
    saetze = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n", inhalt) if s.strip()]
    if not saetze:
        return inhalt.strip()
    return max(saetze, key=lambda s: len(frage_tokens & set(_tokens(s))))
