"""Die Suche findet nur Quellen, die fertig eingelesen sind.

Seit die Textstellen in Paketen gespeichert werden (F-62), liegt waehrend des
Speicherns ein Teil des Dokuments schon in der Datenbank. Stirbt der Prozess
dabei, bleibt dieser Teil liegen. Eine Antwort daraus saehe aus wie jede andere,
stuetzte sich aber auf ein halbes Dokument -- und niemand koennte es ihr ansehen.

Im Notizbuch liegt immer eine zweite, fertige Quelle. Ohne sie wiese der Chat die
Frage schon vorher ab, und die Suche kaeme gar nicht dran.
"""

from __future__ import annotations

import pytest

from tests.fixtures.make_fixtures import RAG_QUESTION
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration


def _belegte_quellen(api, alice, notebook_id: str) -> set[str]:
    antwort = api.post(
        f"/api/notebooks/{notebook_id}/messages",
        json={"content": RAG_QUESTION},
        headers=auth(alice),
    )
    assert antwort.status_code == 201, antwort.text
    return {beleg["filename"] for beleg in antwort.json()["citations"]}


def _status_setzen(service, source_id: str, status: str) -> None:
    geaendert = (
        service.table("sources").update({"status": status}).eq("id", source_id).execute()
    )
    assert len(geaendert.data) == 1, "Vorbedingung: Es muss die Quelle geben"


@pytest.mark.parametrize("status", ["pending", "processing", "failed"])
def test_eine_unfertige_quelle_liefert_keinen_beleg(
    api, alice, alice_notebook, alice_rag_source, alice_bauteile_source, service, status
):
    """Beide Richtungen in einem Zug: dieselben Chunks, nur der Status wechselt."""
    assert "handbuch.pdf" in _belegte_quellen(api, alice, alice_notebook)

    _status_setzen(service, alice_rag_source["id"], status)
    assert "handbuch.pdf" not in _belegte_quellen(api, alice, alice_notebook)

    _status_setzen(service, alice_rag_source["id"], "ready")
    assert "handbuch.pdf" in _belegte_quellen(api, alice, alice_notebook)
