"""Tests fuer das Ausformulieren einer Folgefrage (E-21)."""

from __future__ import annotations

import pytest
from langchain_core.messages import AIMessage

from app.api import chat
from app.rag.answer import MAX_QUESTION_CHARS
from app.rag.retrieval import angereicherte_anfrage
from app.rag.suchfrage import suchfrage_formulieren

VERLAUF = (
    ("user", "Welche Berichte nennen das Projekt?"),
    ("assistant", "Die Berichte 2023 [1] und 2024 [2, 3]."),
)
FRAGE = "Und in den jeweiligen Jahren?"


class Modell:
    """Antwortet mit einem festen Inhalt und merkt sich, was es bekommen hat."""

    def __init__(self, inhalt) -> None:
        self.inhalt = inhalt
        self.nachrichten: list = []

    def invoke(self, nachrichten):
        self.nachrichten.append(nachrichten)
        if isinstance(self.inhalt, Exception):
            raise self.inhalt
        return AIMessage(content=self.inhalt)


def test_das_modell_bekommt_gespraech_und_frage_ohne_belegziffern():
    modell = Modell("Was steht zum Projekt in den Jahren 2023 und 2024?")

    ergebnis = suchfrage_formulieren(modell, FRAGE, VERLAUF)

    assert ergebnis == "Was steht zum Projekt in den Jahren 2023 und 2024?"
    auftrag = modell.nachrichten[0][-1].content
    assert "Nutzer: Welche Berichte nennen das Projekt?" in auftrag
    assert "Antwort: Die Berichte 2023 und 2024." in auftrag
    assert auftrag.strip().endswith(f"Letzte Frage: {FRAGE}")


def test_zeilenumbrueche_werden_zu_leerzeichen():
    assert suchfrage_formulieren(Modell("  Was gilt\n2024?\n"), FRAGE, VERLAUF) == "Was gilt 2024?"


@pytest.mark.parametrize(
    ("laenge", "erwartet"), [(MAX_QUESTION_CHARS, MAX_QUESTION_CHARS), (MAX_QUESTION_CHARS + 1, 0)]
)
def test_was_laenger_ist_als_eine_frage_sein_darf_wird_verworfen(laenge, erwartet):
    assert len(suchfrage_formulieren(Modell("x" * laenge), FRAGE, VERLAUF)) == erwartet


@pytest.fixture
def anfragen(monkeypatch):
    def _mit(inhalt, frage=FRAGE, verlauf=VERLAUF) -> tuple[list[str], Modell]:
        modell = Modell(inhalt)
        monkeypatch.setattr(chat, "get_chat_model", lambda _settings: modell)
        return chat._suchanfragen(None, frage, verlauf), modell

    return _mit


def test_eine_folgefrage_sucht_ausformuliert_und_mit_verlauf(anfragen):
    assert anfragen("Was gilt 2024?")[0] == [
        "Was gilt 2024?",
        angereicherte_anfrage(FRAGE, VERLAUF),
    ]


@pytest.mark.parametrize("frage", ["Wer leitet das Unternehmen?", "Wer leitet\n das Unternehmen?"])
def test_eine_eigenstaendige_frage_sucht_nur_mit_sich_selbst(anfragen, frage):
    """Sonst sucht die zweite Anfrage nach dem alten Thema weiter."""
    assert anfragen("Wer leitet das Unternehmen?", frage=frage)[0] == [frage]


def test_ohne_verlauf_wird_kein_modell_gefragt(anfragen):
    gesucht, modell = anfragen("etwas anderes", verlauf=())
    assert gesucht == [FRAGE]
    assert modell.nachrichten == []


@pytest.mark.parametrize("inhalt", ["", "  \n", [], "x" * 5000, RuntimeError("nicht erreichbar")])
def test_ohne_brauchbares_ergebnis_suchen_wortlaut_und_verlauf(anfragen, inhalt):
    assert anfragen(inhalt)[0] == [FRAGE, angereicherte_anfrage(FRAGE, VERLAUF)]
