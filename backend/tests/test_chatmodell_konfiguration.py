"""Welche Parameter das Chatmodell tatsaechlich an OpenAI uebergibt.

**Warum diese Datei noetig ist.** Jeder automatisierte Test dieser Suite laeuft
ueber ``LLM_PROVIDER=fake`` und damit ueber ``LexicalChatModel``. Der
Modellname kommt darin nicht vor, die Parameter auch nicht. Ein vollstaendig
gruener Lauf sagt deshalb **nichts** darueber, ob die Konfiguration fuer das
echte Modell zusammenpasst -- dieselbe Falle wie F-32, nur eine Ebene hoeher.

**Warum am SDK-Aufruf und nicht an den Konstruktorargumenten.** Dass
``ChatOpenAI`` ein Feld entgegennimmt, heisst nicht, dass es im Request landet,
und dass es im Request fehlt, heisst nicht, dass LangChain nicht doch einen
Vorgabewert nachlegt. Geprueft wird deshalb die Stelle, an der die Parameter
das Programm verlassen: der Aufruf von ``Completions.create`` im OpenAI-SDK.
Der Spion ersetzt diese Methode und bricht ab, bevor eine Verbindung entsteht
-- **kein Test hier kostet Geld** (AGENTS.md, Abschnitt *Tests*).

**Was fachlich dahintersteht.** Die Deployment-Checkliste von OpenAI sagt zu
den GPT-6-Modellen woertlich: „When reasoning effort is not ``none``, remove
``temperature``, ``top_p``, and ``top_logprobs``; also remove ``logprobs`` from
Chat Completions requests." Diese Datei haelt genau das fest, damit ein
spaeteres ``temperature=0.0`` -- gut gemeint, denn es stand jahrelang dort --
nicht lautlos jede Frage im Betrieb zerlegt.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from app.config import Settings
from app.rag.llm import get_chat_model

#: Die Felder, die bei ``reasoning_effort`` ungleich ``none`` nicht mitgehen
#: duerfen. Quelle: Deployment-Checkliste von OpenAI.
VERBOTEN_BEI_REASONING = ("temperature", "top_p", "top_logprobs", "logprobs")


class _Abbruch(RuntimeError):
    """Wird vom Spion geworfen, damit nie eine Verbindung entsteht."""


def _settings(**ueberschreibungen) -> Settings:
    werte = {
        "SUPABASE_URL": "http://127.0.0.1:54321",
        "SUPABASE_ANON_KEY": "anon",
        "SUPABASE_SERVICE_ROLE_KEY": "service",
        "SUPABASE_JWT_SECRET": "geheim",
        "LLM_PROVIDER": "openai",
        # Bewusst kein echter Schluessel: Der Spion greift vor der Verbindung.
        "OPENAI_API_KEY": "sk-kein-echter-schluessel",
    }
    werte.update(ueberschreibungen)
    return Settings(**werte)  # type: ignore[arg-type]


def _uebergebene_parameter(settings: Settings) -> dict[str, object]:
    """Fragt das Modell einmal und gibt zurueck, was im SDK ankam.

    Liefert nur zurueck, wenn der Spion auch wirklich gerufen wurde. Ohne diese
    Bedingung waere jede Zusicherung weiter unten gegen ein leeres Diktionaer
    erfuellt -- ein Test, der nichts prueft und gruen meldet.
    """
    from langchain_core.messages import HumanMessage

    gesehen: dict[str, object] = {}

    def spion(self, **kwargs):  # noqa: ANN001, ANN003
        gesehen.update(kwargs)
        raise _Abbruch

    modell = get_chat_model(settings)
    with patch("openai.resources.chat.completions.Completions.create", spion):
        with pytest.raises(_Abbruch):
            modell.invoke([HumanMessage("Eine Frage, die nie gestellt wird.")])

    assert gesehen, (
        "Der Spion wurde nicht gerufen. Entweder ruft langchain-openai eine "
        "andere Methode als Completions.create, oder das Modell ist gar kein "
        "ChatOpenAI. In beiden Faellen prueft diese Datei nichts mehr."
    )
    return gesehen


def test_das_konfigurierte_modell_wird_auch_aufgerufen():
    """Abgrenzung nach unten: Der Name aus der Konfiguration geht wirklich raus.

    Geprueft wird mit einem erfundenen Namen, nicht mit dem echten: Sonst waere
    der Test auch dann gruen, wenn irgendwo ein Vorgabewert eingesetzt wird,
    der zufaellig genauso heisst.
    """
    gesehen = _uebergebene_parameter(_settings(OPENAI_CHAT_MODEL="erfundenes-modell-x"))
    assert gesehen["model"] == "erfundenes-modell-x"


def test_der_vorgabewert_ist_gpt_6_luna():
    """Ohne gesetzte Variable laeuft der Betrieb auf gpt-6-luna.

    Der Vorgabewert traegt die Umstellung: In ``compose.yaml`` steht kein
    Modellname, das Image bekommt ihn also von hier.
    """
    assert _settings().openai_chat_model == "gpt-6-luna"


def test_die_antwortlaenge_ist_begrenzt():
    assert _uebergebene_parameter(_settings())["max_completion_tokens"] == 4000
    gesehen = _uebergebene_parameter(_settings(MAX_ANSWER_TOKENS="123"))
    assert gesehen["max_completion_tokens"] == 123
    assert "max_tokens" not in gesehen, "Reasoning-Modelle lehnen das alte Feld ab"


def test_keine_stichprobenparameter_bei_reasoning():
    """Der Kern dieser Datei: Was die Checkliste verbietet, geht nicht raus.

    Wird ``temperature=0.0`` je wieder eingesetzt -- und die alte Begruendung
    dafuer war nachvollziehbar --, faellt genau dieser Test.
    """
    gesehen = _uebergebene_parameter(_settings(OPENAI_REASONING_EFFORT="low"))

    mitgeschickt = [feld for feld in VERBOTEN_BEI_REASONING if feld in gesehen]
    assert not mitgeschickt, (
        f"Bei reasoning_effort={gesehen.get('reasoning_effort')!r} duerfen diese "
        f"Felder nicht mitgehen, gesendet wurden aber: {mitgeschickt}. "
        "Siehe die Deployment-Checkliste von OpenAI."
    )


def test_der_denkaufwand_geht_als_reasoning_effort_mit():
    """Abgrenzung nach oben: Der Parameter fehlt nicht nur nicht, er stimmt auch.

    ``low`` ist Christophs Entscheidung zum Modellwechsel. Der Test haengt am
    uebergebenen Wert, damit ein stillschweigender Wechsel auf den Vorgabewert
    des Anbieters (``medium``) auffaellt -- der kostet Reasoning-Token.
    """
    gesehen = _uebergebene_parameter(_settings(OPENAI_REASONING_EFFORT="low"))
    assert gesehen.get("reasoning_effort") == "low"


def test_leerer_denkaufwand_sendet_den_parameter_gar_nicht():
    """Der Rueckweg auf ein Modell ohne Reasoning.

    Ein Modell wie gpt-4o-mini lehnt ``reasoning_effort`` ab. Liesse sich der
    Parameter nicht abschalten, waere eine Rueckstellung des Modellnamens
    allein wirkungslos -- und genau das waere der Griff, zu dem jemand unter
    Zeitdruck greift.
    """
    gesehen = _uebergebene_parameter(
        _settings(OPENAI_CHAT_MODEL="gpt-4o-mini", OPENAI_REASONING_EFFORT="")
    )
    assert "reasoning_effort" not in gesehen, (
        "Der leere Wert muss den Parameter entfernen, nicht als leere "
        f"Zeichenkette senden. Gesendet wurde: {gesehen.get('reasoning_effort')!r}"
    )
    assert gesehen["model"] == "gpt-4o-mini"


@pytest.mark.parametrize("unsinn", ["niedrig", "LOW", "minimal", "0.2", "lowest"])
def test_ein_unbekannter_denkaufwand_faellt_beim_start_auf(unsinn: str):
    """Ein Tippfehler darf nicht bis zur ersten Nutzerfrage warten.

    ``minimal`` ist dabei kein ausgedachter Fall: Es war der Wert frueherer
    Modelle und steht in aelteren Anleitungen -- die Checkliste nennt
    ausdruecklich den Wechsel „from ``minimal``".
    """
    with pytest.raises(ValueError):
        _settings(OPENAI_REASONING_EFFORT=unsinn)


def test_die_doubles_rufen_kein_openai_sdk():
    """Die Kostensperre, von der anderen Seite her geprueft.

    Haengt nicht am Typnamen des Doubles, sondern daran, dass der Spion stumm
    bleibt: Genau das ist die Zusicherung, auf der jeder andere Test der Suite
    ruht (F-24, F-34).
    """
    from langchain_core.messages import HumanMessage

    gerufen: list[dict[str, object]] = []

    def spion(self, **kwargs):  # noqa: ANN001, ANN003
        gerufen.append(kwargs)
        raise _Abbruch

    modell = get_chat_model(_settings(LLM_PROVIDER="fake"))
    with patch("openai.resources.chat.completions.Completions.create", spion):
        antwort = modell.invoke([HumanMessage("[1] Eine Textstelle.")])

    assert not gerufen, f"Das Double hat OpenAI gerufen: {gerufen}"
    assert antwort.content, "Das Double hat gar nicht geantwortet."
