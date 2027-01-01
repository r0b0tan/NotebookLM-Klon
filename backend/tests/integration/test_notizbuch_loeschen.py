"""Ein Notizbuch loeschen -- und zwar samt der PDFs.

Der Dialog sagt zu: "Die 3 PDFs und der gesamte Chat werden geloescht." Um
Chat, Quellen und Textstellen kuemmert sich das Schema (``on delete cascade``),
um die Dateien im Storage nicht. Bis zum 2027-01-01 blieben sie liegen.

Gefragt wird deshalb der Storage selbst und nicht die API: Die meldete auch
damals 204.
"""

from __future__ import annotations

import pytest

from app.api import notebooks
from tests.integration.conftest import FIXTURE_PDF, auth

pytestmark = pytest.mark.integration


@pytest.fixture
def dateien(service, settings, alice):
    """Die Namen der Dateien, die im Storage unter einem Notizbuch von A liegen."""

    def _dateien(notebook_id: str) -> list[str]:
        eintraege = service.storage.from_(settings.supabase_storage_bucket).list(
            f"{alice.id}/{notebook_id}"
        )
        return sorted(eintrag["name"] for eintrag in eintraege)

    return _dateien


@pytest.fixture
def zwei_quellen(alice_notebook, alice_source, alice_bauteile_source, dateien) -> str:
    """Ein Notizbuch mit zwei PDFs. Dass sie im Storage liegen, steht hier fest."""
    erwartet = sorted(f"{q['id']}.pdf" for q in (alice_source, alice_bauteile_source))
    assert dateien(alice_notebook) == erwartet, "Vorbedingung verletzt: PDFs fehlen"
    return alice_notebook


def test_die_pdfs_gehen_mit(api, alice, zwei_quellen, dateien):
    antwort = api.delete(f"/api/notebooks/{zwei_quellen}", headers=auth(alice))

    assert antwort.status_code == 204, antwort.text
    assert dateien(zwei_quellen) == []


def test_auch_mehr_pdfs_als_auf_eine_seite_passen(
    api, alice, zwei_quellen, dateien, monkeypatch
):
    """Der Storage listet seitenweise. Nur die erste Seite zu entfernen saehe
    bei kleinen Notizbuechern richtig aus und liesse bei grossen den Rest liegen."""
    monkeypatch.setattr(notebooks, "DATEIEN_JE_ABRUF", 1)

    antwort = api.delete(f"/api/notebooks/{zwei_quellen}", headers=auth(alice))

    assert antwort.status_code == 204, antwort.text
    assert dateien(zwei_quellen) == []


def test_ein_anderes_notizbuch_behaelt_seine_pdfs(api, alice, zwei_quellen, dateien):
    """Abgrenzung nach oben: Alles zu loeschen bestuende die Tests darueber auch."""
    anderes = api.post(
        "/api/notebooks", json={"title": "Bleibt"}, headers=auth(alice)
    ).json()["id"]
    with FIXTURE_PDF.open("rb") as handle:
        quelle = api.post(
            f"/api/notebooks/{anderes}/sources",
            files={"file": ("bleibt.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    assert quelle.status_code == 201, quelle.text

    api.delete(f"/api/notebooks/{zwei_quellen}", headers=auth(alice))

    assert dateien(anderes) == [f"{quelle.json()['id']}.pdf"]


def test_ein_fremdes_konto_loescht_keine_pdfs(api, mallory, zwei_quellen, dateien):
    vorher = dateien(zwei_quellen)

    antwort = api.delete(f"/api/notebooks/{zwei_quellen}", headers=auth(mallory))

    assert antwort.status_code == 404
    assert dateien(zwei_quellen) == vorher


class _StorageKaputt:
    """Ein Service-Client, dessen Storage nichts entfernt."""

    def __init__(self, antwort):
        self._antwort = antwort

    @property
    def storage(self):
        return self

    def from_(self, _bucket):
        return self

    def remove(self, _pfade):
        if isinstance(self._antwort, Exception):
            raise self._antwort
        return self._antwort


@pytest.mark.parametrize(
    "antwort", [RuntimeError("Storage nicht erreichbar"), []], ids=["wirft", "entfernt nichts"]
)
def test_scheitert_der_storage_bleibt_das_notizbuch(
    api, alice, zwei_quellen, dateien, monkeypatch, antwort
):
    """Sonst waere das Notizbuch weg, die PDFs laegen noch da, und niemand
    koennte das Loeschen wiederholen."""
    with monkeypatch.context() as gestoert:
        gestoert.setattr(
            notebooks, "service_client", lambda _settings: _StorageKaputt(antwort), raising=False
        )
        gescheitert = api.delete(f"/api/notebooks/{zwei_quellen}", headers=auth(alice))

    assert gescheitert.status_code == 502, gescheitert.text
    assert gescheitert.json()["detail"]["code"] == "notebook_delete_failed"
    assert api.get(f"/api/notebooks/{zwei_quellen}", headers=auth(alice)).status_code == 200

    # Und der zweite Versuch gelingt.
    assert api.delete(f"/api/notebooks/{zwei_quellen}", headers=auth(alice)).status_code == 204
    assert dateien(zwei_quellen) == []
