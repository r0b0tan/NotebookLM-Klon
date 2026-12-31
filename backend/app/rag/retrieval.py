"""Aehnlichkeitssuche ueber die Chunks eines Notebooks.

Die Suche laeuft ueber die Datenbankfunktion ``match_chunks`` und **mit dem
Nutzer-Client**. Damit entscheidet Row Level Security, welche Chunks sichtbar
sind - nicht der uebergebene Parameter. Waere hier der Service-Client im
Einsatz, waere ``p_notebook_id`` die einzige Zugriffspruefung, und ein
vertippter oder manipulierter Wert holte fremde Textstellen in die Antwort.

Dazu liegt hier die Mechanik aus E-21: Eine Frage mit Vorgeschichte loest
**zwei** Suchen aus -- eine mit der ausformulierten Frage (``suchfrage.py``),
eine mit der um den Verlauf angereicherten Anfrage -- und ``fuse_rrf`` fuehrt
beide Trefferlisten ueber ihre Raenge zusammen. Ist die Frage fuer sich
verstaendlich, bleibt es bei einer. ``search_chunks`` selbst weiss davon nichts
und bleibt eine einzelne Suche; zusammengesetzt wird in ``api/chat.py``.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from supabase import Client

from app.config import Settings
from app.rag.llm import embedding_kennung

logger = logging.getLogger(__name__)

# Die Konstante aus der urspruenglichen RRF-Veroeffentlichung. Sie bestimmt, wie
# stark Rangunterschiede *innerhalb* einer Liste durchschlagen: Mit k=60 liegen
# Rang 1 und Rang 2 nur 1,6 % auseinander, Rang 1 und Rang 10 rund 13 %. Je
# flacher diese Abstufung, desto mehr zaehlt, dass ein Chunk in **beiden**
# Listen vorkommt -- und genau darum geht es hier.
#
# Nachgerechnet am Grenzfall (Rang 4 in beiden Listen gegen Rang 1 in nur
# einer): mit k=60 gewinnt die Einigkeit (2/64 gegen 1/61), mit k=1 der erste
# Rang (2/5 gegen 1/2). Ein kleines k machte den Spitzenplatz einer Teilsuche
# also schwer angreifbar und naehme der Zusammenfuehrung ihren Zweck. Geprueft
# in `tests/test_rrf.py`.
#
# Bewusst keine Einstellung: Ein Schalter, den niemand dreht, ist eine
# Konfigurationsmoeglichkeit mit Wartungskosten und ohne Nutzen. Wer ihn
# aendern will, aendert diese Zeile und misst nach (E-21).
RRF_K = 60

# Wie viele Gespraechsrunden in die angereicherte Suchanfrage wandern. Eine
# Runde reicht fuer den Rueckbezug "und was kostet das?"; mehr verwaessert die
# Anfrage, weil jeder zusaetzliche Satz das Embedding weiter vom eigentlichen
# Gegenstand wegzieht. Gemessen: Ein Bezug ueber drei Runden hinweg wird auch
# so nicht getroffen (Fall F05 in E-21) -- dagegen hilft nicht mehr Verlauf.
ANREICHERUNG_RUNDEN = 1


@dataclass(frozen=True, slots=True)
class RetrievedChunk:
    """Ein Suchtreffer samt allem, was Antwort und Sprung ins PDF brauchen."""

    id: str
    source_id: str
    filename: str
    page_number: int
    chunk_index: int
    content: str
    char_start: int
    char_end: int
    # Normalisierte Rechtecke, direkt wie im Viewer verwendet.
    rects: tuple[dict[str, float], ...]
    similarity: float


def search_chunks(
    *,
    client: Client,
    settings: Settings,
    notebook_id: str,
    query_embedding: list[float],
    top_k: int | None = None,
    min_similarity: float | None = None,
) -> tuple[RetrievedChunk, ...]:
    result = client.rpc(
        "match_chunks",
        {
            "p_notebook_id": notebook_id,
            "p_query_embedding": query_embedding,
            # Begrenzt die Suche auf Chunks aus demselben Vektorraum. Die
            # Datenbankfunktion verlangt den Wert ohne Default -- vergessen
            # kann man ihn also nicht.
            "p_embedding_model": embedding_kennung(settings),
            "p_match_count": top_k if top_k is not None else settings.retrieval_top_k,
            "p_min_similarity": (
                min_similarity
                if min_similarity is not None
                else settings.retrieval_min_similarity
            ),
        },
    ).execute()

    return tuple(_to_chunk(row) for row in (result.data or []))


def angereicherte_anfrage(
    frage: str,
    verlauf: Sequence[tuple[str, str]],
    runden: int = ANREICHERUNG_RUNDEN,
) -> str:
    """Vorgeschichte und Frage zu einer zweiten Suchanfrage verbinden.

    Der Zweck steht in E-21: „Und was kostet der Austausch?" enthaelt das
    Bauteil nicht, nach dem gefragt ist. Die Suche mit dem blossen Wortlaut
    findet deshalb entweder nichts oder das falsche Bauteil -- und eine falsche,
    aber lueckenlos belegte Antwort ist der unangenehmste Fehler, den diese
    Anwendung machen kann.

    Die Vorgeschichte steht **vor** der Frage. Fuers Einbetten ist die
    Reihenfolge gleichgueltig, aber so bleibt die Frage am Ende lesbar, wenn man
    sich eine Anfrage im Protokoll ansieht.

    Gezaehlt wird in Wortmeldungen, nicht in Runden: Eine Runde sind hier zwei
    Eintraege im Verlauf, Frage und Antwort.
    """
    if runden <= 0 or not verlauf:
        return frage
    vorher = [inhalt for _, inhalt in verlauf][-(runden * 2) :]
    return "\n".join([*vorher, frage])


def fuse_rrf(
    listen: Sequence[Sequence[RetrievedChunk]],
    budget: int,
    k: int = RRF_K,
) -> tuple[RetrievedChunk, ...]:
    """Reciprocal Rank Fusion: Summe von ``1/(k+Rang)`` ueber alle Listen.

    Zusammengefuehrt wird ueber **Raenge, nicht ueber Aehnlichkeiten**. Das ist
    der eigentliche Grund fuer dieses Verfahren: Die beiden Teilsuchen stellen
    verschiedene Fragen, und ihre Aehnlichkeitswerte sind deshalb nicht streng
    vergleichbar -- schon die Laenge einer Anfrage verschiebt sie. Wer die
    Listen ueber den hoeheren Wert mischt, laesst diese Verschiebung mitwirken.
    Raenge haben das Problem nicht.

    Der Preis dafuer ist bekannt und gemessen: RRF wirft weg, *wie gut* ein
    Treffer war. Ein in beiden Listen mittelmaessiger Chunk kann einen sehr
    guten aus nur einer Liste verdraengen. In der Evaluation zu E-21 trat das
    nicht auf; ausgeschlossen ist es nicht.

    Bei Punktgleichstand entscheidet die hoehere Aehnlichkeit. Ohne dieses
    zweite Kriterium haenge die Reihenfolge an der Einfuegereihenfolge des
    Woerterbuchs -- also am Zufall, und die Antwort waere nicht reproduzierbar.
    """
    if budget <= 0:
        return ()

    punkte: dict[str, float] = {}
    beste: dict[str, RetrievedChunk] = {}
    for liste in listen:
        for rang, treffer in enumerate(liste, start=1):
            punkte[treffer.id] = punkte.get(treffer.id, 0.0) + 1.0 / (k + rang)
            # Derselbe Chunk kann aus beiden Suchen kommen, mit verschiedenen
            # Aehnlichkeiten. Behalten wird der hoehere Wert -- er ist der, den
            # die Oberflaeche spaeter zeigt.
            vorhanden = beste.get(treffer.id)
            if vorhanden is None or treffer.similarity > vorhanden.similarity:
                beste[treffer.id] = treffer

    geordnet = sorted(
        beste.values(),
        key=lambda t: (punkte[t.id], t.similarity),
        reverse=True,
    )
    return tuple(geordnet[:budget])


def auswaehlen(
    listen: Sequence[Sequence[RetrievedChunk]],
    *,
    budget: int,
    min_similarity: float,
) -> tuple[RetrievedChunk, ...]:
    """Welche Textstellen das Modell zu sehen bekommt.

    ``min_similarity`` entscheidet, **ob** geantwortet wird, nicht wie viel das
    Modell zu lesen bekommt: Liegt in keiner Liste ein Treffer darueber, ist das
    Ergebnis leer und es wird kein Modell gefragt. Sonst werden die freien Plaetze
    mit den naechstbesten Stellen gefuellt.

    Als Filter hat die Schwelle Antworten verdorben: Von einem Lebenslauf mit acht
    Textstellen kamen drei an, zwei Jahre Festanstellung lagen mit 0,238 knapp
    darunter (F-55). Das Modell kann eine ueberfluessige Stelle uebergehen, eine
    fehlende kann es nicht vermissen.

    Was ueber der Schwelle liegt, steht vorn, in derselben Reihenfolge wie ohne das
    Auffuellen. Zusammengefuehrt wird deshalb zweimal: Ueber alle Treffer auf einmal
    verdraengte eine Stelle, die in beiden Listen schwach ist, eine gute aus nur
    einer Liste.
    """
    sichere = fuse_rrf(
        [[t for t in liste if t.similarity >= min_similarity] for liste in listen], budget
    )
    if not sichere:
        return ()
    vorhanden = {t.id for t in sichere}
    weitere = [
        t for t in fuse_rrf(listen, sum(len(li) for li in listen)) if t.id not in vorhanden
    ]
    return (*sichere, *weitere)[:budget]


def _to_chunk(row: dict[str, Any]) -> RetrievedChunk:
    rects = row.get("rects") or []
    return RetrievedChunk(
        id=str(row["id"]),
        source_id=str(row["source_id"]),
        filename=str(row["filename"]),
        page_number=int(row["page_number"]),
        chunk_index=int(row["chunk_index"]),
        content=str(row["content"]),
        char_start=int(row["char_start"]),
        char_end=int(row["char_end"]),
        rects=tuple(
            {
                "x": float(r["x"]),
                "y": float(r["y"]),
                "w": float(r["w"]),
                "h": float(r["h"]),
            }
            for r in rects
        ),
        similarity=float(row["similarity"]),
    )
