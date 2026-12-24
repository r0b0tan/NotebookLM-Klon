"""Der Versuch zu E-21: Was passiert mit einer Folgefrage ohne eigenes Subjekt?

Aufbau: Ein Handbuch mit drei Bauteilen. Jedes hat ein Wartungsintervall und
einen Preis, und die Preissaetze sind bis auf den Bauteilnamen gleich
formuliert. Gefragt wird erst nach einem bestimmten Bauteil, dann nur noch
"Und was kostet der Austausch?".

Was dabei herauskam (gemessen am 2026-12-23, mit dem lexikalischen Double):

* Die **erste** Frage trifft das richtige Bauteil. Der Test dazu laeuft gruen
  und zeigt, dass Fixture und Kette in Ordnung sind.
* Die **Folgefrage** findet mit der eingestellten Mindestaehnlichkeit gar
  nichts: Die Anwendung sagt "keine passende Stelle". Aergerlich, aber ehrlich.
* Senkt man die Schwelle, wird es schlimmer statt besser. Der beste Treffer
  ist dann die **Steuerplatine** - das falsche Bauteil. Die Anwendung
  antwortet dann "Der Austausch der Steuerplatine kostet 1250 Euro", mit einem
  echten Beleg auf eine echte Stelle.

Der letzte Punkt ist der eigentliche Grund fuer E-21. Der Zitatvertrag schuetzt
davor, dass sich das Modell eine Quelle ausdenkt. Er schuetzt nicht davor, dass
die Suche die **falsche** Stelle liefert - dann ist die Antwort falsch und
trotzdem lueckenlos belegt. Das ist die unangenehmste Sorte Fehler, die dieses
System machen kann.

Die beiden Tests unten sind mit ``xfail(strict=True)`` markiert. Sie
beschreiben, was gelten *soll*. Solange E-21 offen ist, scheitern sie wie
erwartet. Sobald die Folgefrage fuer die Suche umformuliert wird, schlagen sie
ins Gegenteil um und melden sich - dann gehoert die Markierung entfernt.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.fixtures.make_fixtures import (
    FOLGEFRAGE_ERSTE,
    FOLGEFRAGE_PREIS,
    FOLGEFRAGE_ZWEITE,
)
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"
DRUCKVENTIL_SEITE = 1


@pytest.fixture
def handbuch(api, alice, alice_notebook) -> str:
    """Ein Handbuch mit drei Bauteilen, frisch hochgeladen."""
    with (FIXTURES / "folgefrage.pdf").open("rb") as datei:
        antwort = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": ("wartung.pdf", datei, "application/pdf")},
            headers=auth(alice),
        )
    assert antwort.status_code == 201, antwort.text
    assert antwort.json()["status"] in {"pending", "processing", "ready"}
    return alice_notebook


def _fragen(api, alice, notebook_id: str, frage: str) -> dict:
    antwort = api.post(
        f"/api/notebooks/{notebook_id}/messages",
        json={"content": frage},
        headers=auth(alice),
    )
    assert antwort.status_code == 201, antwort.text
    return antwort.json()


def test_die_erste_frage_trifft_das_richtige_bauteil(api, alice, handbuch):
    """Gegenprobe: Mit dem Bauteilnamen in der Frage funktioniert alles.

    Ohne diesen Test waere nicht zu unterscheiden, ob die Folgefrage scheitert
    oder das Fixture untauglich ist.
    """
    antwort = _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)
    assert antwort["citations"], f"kein Beleg, Code {antwort['code']}"
    assert antwort["citations"][0]["page_number"] == DRUCKVENTIL_SEITE


@pytest.mark.xfail(
    strict=True,
    reason=(
        "E-21: Die Suche laeuft nur mit dem Wortlaut der Folgefrage. Ohne das "
        "Bauteil im Satz findet sie nichts oberhalb der Mindestaehnlichkeit."
    ),
)
def test_folgefrage_sollte_beim_bauteil_bleiben(api, alice, handbuch):
    """Die Folgefrage muesste den Preis des zuvor besprochenen Bauteils nennen."""
    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)
    antwort = _fragen(api, alice, handbuch, FOLGEFRAGE_ZWEITE)

    assert antwort["citations"], f"kein Beleg, Code {antwort['code']}"
    assert antwort["citations"][0]["page_number"] == DRUCKVENTIL_SEITE
    assert FOLGEFRAGE_PREIS in antwort["text"]


@pytest.mark.xfail(
    strict=True,
    reason=(
        "E-21: Ohne Schwelle liefert die Suche fuer die Folgefrage das falsche "
        "Bauteil - eine belegte, aber falsche Antwort."
    ),
)
def test_folgefrage_ohne_schwelle_findet_sonst_das_falsche_bauteil(
    settings, alice, handbuch, api
):
    """Der gefaehrliche Fall, eine Ebene tiefer gemessen.

    Hier wird nicht die Antwort geprueft, sondern die Suche selbst - ohne
    Mindestaehnlichkeit. Gaebe es die Schwelle nicht, waere das hier die
    Grundlage der Antwort.
    """
    from app.db import user_client
    from app.rag.llm import get_embeddings
    from app.rag.retrieval import search_chunks

    # Erste Frage stellen, damit der Zusammenhang ueberhaupt existiert.
    _fragen(api, alice, handbuch, FOLGEFRAGE_ERSTE)

    vektor = get_embeddings(settings).embed_query(FOLGEFRAGE_ZWEITE)
    treffer = search_chunks(
        client=user_client(settings, alice.token),
        settings=settings,
        notebook_id=handbuch,
        query_embedding=vektor,
        top_k=5,
        min_similarity=0.0,
    )
    assert treffer, "die Suche lieferte ueberhaupt nichts"
    assert treffer[0].page_number == DRUCKVENTIL_SEITE, (
        f"bester Treffer liegt auf Seite {treffer[0].page_number}, "
        f"erwartet waere Seite {DRUCKVENTIL_SEITE} (Druckventil)"
    )
