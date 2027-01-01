"""Was beim Modell ankommt, und was aus einem "steht nicht da" wird (F-55).

Beides an der API geprueft und nicht an den Funktionen darunter: Gemeldet wurde,
was in der Oberflaeche zu sehen war. Ein Lebenslauf mit acht Textstellen, von
denen drei beim Modell ankamen, und eine Verweigerung mit anklickbarem Beleg.

Das Chatmodell ist hier vorgegeben, weil der Pruefgegenstand die Anwendung ist:
was sie dem Modell vorlegt und was sie aus seiner Antwort macht. Einlesen,
Einbettung und Suche laufen echt, mit den Doubles aus ``LLM_PROVIDER=fake``.
"""

from __future__ import annotations

import re

import pytest
from langchain_core.messages import AIMessage

from app.errors import MESSAGES, ErrorCode
from tests.fixtures.make_fixtures import RAG_QUESTION
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration


class Mitschreibend:
    """Gibt eine feste Antwort und merkt sich, was ihm vorgelegt wurde."""

    def __init__(self, antwort: str) -> None:
        self.antwort = antwort
        self.anfragen: list[str] = []

    def invoke(self, messages):
        self.anfragen.append(str(messages[-1].content))
        return AIMessage(content=self.antwort)

    def textstellen(self) -> list[str]:
        """Die nummerierten Bloecke der letzten Anfrage, ohne Ziffer und Quelle."""
        block = self.anfragen[-1].split("<textstellen>\n")[1].split("\n</textstellen>")[0]
        return [
            teil.split("\n", 1)[1].strip()
            for teil in re.split(r"(?m)^(?=\[\d+\] \(Quelle: )", block)
            if teil.strip()
        ]


@pytest.fixture
def modell(monkeypatch):
    def _setzen(antwort: str) -> Mitschreibend:
        double = Mitschreibend(antwort)
        monkeypatch.setattr("app.api.chat.get_chat_model", lambda settings: double)
        return double

    return _setzen


def _fragen(api, alice, notebook_id: str, frage: str) -> dict:
    antwort = api.post(
        f"/api/notebooks/{notebook_id}/messages",
        json={"content": frage},
        headers=auth(alice),
    )
    assert antwort.status_code == 201, antwort.text
    return antwort.json()


def _rangliste(settings, alice, notebook_id: str, frage: str) -> list:
    """Alle Textstellen des Notizbuchs nach Aehnlichkeit, ohne jede Schwelle."""
    from app.db import user_client
    from app.rag.llm import get_embeddings
    from app.rag.retrieval import search_chunks

    return list(
        search_chunks(
            client=user_client(settings, alice.token),
            settings=settings,
            notebook_id=notebook_id,
            query_embedding=get_embeddings(settings).embed_query(frage),
            top_k=50,
            min_similarity=-1.0,
        )
    )


def test_das_kontingent_wird_auch_unter_der_schwelle_ausgefuellt(
    api, alice, alice_notebook, alice_rag_source, settings, modell
):
    """Ueber der Schwelle liegt weniger als das Kontingent, zu lesen gibt es mehr.

    Genau so viele, nicht "mindestens die sicheren": Nach oben begrenzt weiterhin
    ``retrieval_top_k``.
    """
    rangliste = _rangliste(settings, alice, alice_notebook, RAG_QUESTION)
    sichere = [t for t in rangliste if t.similarity >= settings.retrieval_min_similarity]
    # Ohne diese Lage pruefte der Test nichts.
    assert 0 < len(sichere) < settings.retrieval_top_k < len(rangliste)

    double = modell("Egal [1].")
    _fragen(api, alice, alice_notebook, RAG_QUESTION)

    assert double.textstellen() == [
        t.content.strip() for t in rangliste[: settings.retrieval_top_k]
    ]


def test_ohne_treffer_ueber_der_schwelle_wird_weiterhin_kein_modell_gefragt(
    api, alice, alice_notebook, alice_rag_source, settings, modell
):
    """Abgrenzung nach oben: Aufgefuellt wird, ersetzt wird die Schwelle nicht."""
    frage = "Welche Fluggesellschaft fliegt montags nach Lissabon?"
    rangliste = _rangliste(settings, alice, alice_notebook, frage)
    assert rangliste and rangliste[0].similarity < settings.retrieval_min_similarity

    double = modell("Egal [1].")
    antwort = _fragen(api, alice, alice_notebook, frage)

    assert double.anfragen == []
    assert antwort["code"] == "no_relevant_passage"


def test_eine_verweigerung_traegt_keinen_beleg(
    api, alice, alice_notebook, alice_rag_source, modell
):
    """Auch dann nicht, wenn das Modell entgegen der Anweisung einen anhaengt.

    Geprueft wird zusaetzlich der Verlauf: Er ist das, was nach einem Reload zu
    sehen ist, und er wird getrennt von der Antwort gespeichert.
    """
    modell("KEINE_ANGABE Das geht aus der Textstelle nicht hervor. [1]")
    antwort = _fragen(api, alice, alice_notebook, RAG_QUESTION)

    assert antwort["citations"] == []
    assert antwort["code"] == "not_in_passages"
    assert antwort["text"] == MESSAGES[ErrorCode("not_in_passages")]

    verlauf = api.get(f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice)).json()
    assert [(m["role"], m["content"], m["citations"]) for m in verlauf] == [
        ("user", RAG_QUESTION, []),
        ("assistant", antwort["text"], []),
    ]


def test_eine_teilantwort_behaelt_ihren_beleg(
    api, alice, alice_notebook, alice_rag_source, modell
):
    """Abgrenzung: Wer sagt, was fehlt, aber etwas Belegtes nennt, verweigert nicht."""
    text = "Genannt ist nur die Laufzeit [1]. Eine Verlaengerung ist nicht angegeben."
    modell(text)
    antwort = _fragen(api, alice, alice_notebook, RAG_QUESTION)

    assert antwort["code"] is None
    assert antwort["text"] == text
    assert [z["marker"] for z in antwort["citations"]] == [1]
