"""Ein Beleg auf Seite 180 eines 200-seitigen Dokuments (E-18).

Die Seitenzahl ist nicht gegriffen: Der Auftraggeber hat genau diesen Fall
beschrieben - "ich klicke auf ein Zitat auf Seite 180 und will diese Seite mit
Markierung sehen".

Hier wird die Serverseite davon geprueft: dass die Kette aus Einlesen, Suche
und Beleg bei 200 Seiten dieselbe Stelle findet wie bei dreien, und dass der
Beleg die Seite korrekt benennt. Dass der Betrachter dann *nur* diese eine
Seite rendert, prueft der Browsertest.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from .conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"
sys.path.insert(0, str(FIXTURES))
from make_fixtures import GROSS_FACT, GROSS_FACT_PAGE, GROSS_QUESTION, GROSS_SEITEN  # noqa: E402


@pytest.fixture(scope="module")
def grosse_quelle(api, alice) -> tuple[str, dict]:
    """Haengt an einem eigenen Notizbuch und wird einmal je Modul eingelesen.

    200 Seiten einzulesen dauert; fuer jeden Test neu waere es Verschwendung.
    """
    notizbuch = api.post("/api/notebooks", json={"title": "Betriebsanleitung"}, headers=auth(alice))
    assert notizbuch.status_code == 201, notizbuch.text
    notebook_id = notizbuch.json()["id"]

    with (FIXTURES / "gross.pdf").open("rb") as handle:
        hochgeladen = api.post(
            f"/api/notebooks/{notebook_id}/sources",
            files={"file": ("betriebsanleitung.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    assert hochgeladen.status_code == 201, hochgeladen.text

    stand = api.get(f"/api/sources/{hochgeladen.json()['id']}", headers=auth(alice))
    assert stand.json()["status"] == "ready", stand.text
    return notebook_id, stand.json()


def test_alle_seiten_werden_eingelesen(grosse_quelle):
    _, quelle = grosse_quelle
    assert quelle["page_count"] == GROSS_SEITEN


def test_chunks_verteilen_sich_ueber_alle_seiten(service, grosse_quelle):
    _, quelle = grosse_quelle
    zeilen = (
        service.table("chunks").select("page_number").eq("source_id", quelle["id"]).execute().data
    )
    seiten = {zeile["page_number"] for zeile in zeilen}
    assert seiten == set(range(1, GROSS_SEITEN + 1)), (
        f"{GROSS_SEITEN - len(seiten)} Seiten ohne Chunk"
    )


def test_der_beleg_zeigt_auf_seite_180(api, alice, grosse_quelle):
    """Der Kern von E-18: Die Fundstelle liegt tief im Dokument."""
    notebook_id, _ = grosse_quelle
    antwort = api.post(
        f"/api/notebooks/{notebook_id}/messages",
        json={"content": GROSS_QUESTION},
        headers=auth(alice),
    )
    assert antwort.status_code == 201, antwort.text

    daten = antwort.json()
    assert daten["code"] is None, daten
    assert daten["citations"], daten["text"]

    beleg = daten["citations"][0]
    assert beleg["page_number"] == GROSS_FACT_PAGE, (
        f"Beleg auf Seite {beleg['page_number']} statt {GROSS_FACT_PAGE}"
    )
    assert GROSS_FACT in beleg["quote"]


def test_die_markierung_deckt_nicht_die_ganze_seite(api, alice, grosse_quelle):
    """Abgrenzung nach oben.

    Ein Beleg, der die ganze Seite einfaerbt, ist formal richtig und praktisch
    wertlos - auf einer Seite mit 17 Zeilen muesste man dann wieder selbst
    suchen. Siehe F-09.
    """
    notebook_id, _ = grosse_quelle
    antwort = api.post(
        f"/api/notebooks/{notebook_id}/messages",
        json={"content": GROSS_QUESTION},
        headers=auth(alice),
    )
    beleg = antwort.json()["citations"][0]

    hoehe = sum(rechteck["h"] for rechteck in beleg["rects"])
    assert 0 < hoehe < 0.5, f"Markierung deckt {hoehe:.0%} der Seitenhoehe"
    assert all(0 <= r["y"] <= 1 for r in beleg["rects"]), beleg["rects"]
