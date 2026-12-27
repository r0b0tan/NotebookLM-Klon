"""Tests fuer `/api/config`.

Zwei Zusagen haengen an diesem Endpunkt:

1. Er nennt den **tatsaechlichen** Modellanbieter. Darauf verlaesst sich
   `e2e/global-setup.ts`, bevor es einen Browserlauf gegen eine schon laufende
   Instanz startet: Meldet eine Instanz mit `openai` faelschlich `fake`, faellt
   die Sperre gegen kostenpflichtige Testlaeufe lautlos weg (F-24).
2. Er gibt **nur** die oeffentlichen Werte heraus. Der Endpunkt ist
   unauthentifiziert; was hier steht, steht im Netz.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app

SERVICE_KEY = "dieser-schluessel-darf-nicht-nach-aussen"


@pytest.fixture
def klient(monkeypatch):
    """Ein Klient mit frei waehlbarem Anbieter.

    `get_settings` ist `lru_cache`-gepuffert; der Wert wird deshalb ueber das
    Dependency-Override gesetzt und nicht ueber die Umgebung.
    """

    def _klient(anbieter: str) -> TestClient:
        for name, wert in {
            "SUPABASE_URL": "http://127.0.0.1:54321",
            "SUPABASE_ANON_KEY": "anon-ist-oeffentlich",
            "SUPABASE_SERVICE_ROLE_KEY": SERVICE_KEY,
            "LLM_PROVIDER": anbieter,
        }.items():
            monkeypatch.setenv(name, wert)
        einstellungen = Settings()  # type: ignore[call-arg]
        app.dependency_overrides[get_settings] = lambda: einstellungen
        return TestClient(app)

    yield _klient
    app.dependency_overrides.clear()


@pytest.mark.parametrize(
    ("eingestellt", "gemeldet"),
    [
        ("openai", "openai"),
        ("fake", "fake"),
        # Gross- und Kleinschreibung sowie Leerzeichen entscheiden ueber die
        # Doubles (`use_fake_models`) - also muessen sie auch hier entscheiden.
        # Meldete die Instanz " Fake " woertlich, verweigerte global-setup.ts
        # den Lauf gegen eine Instanz, die gar nichts kostet.
        (" Fake ", "fake"),
    ],
)
def test_der_gemeldete_anbieter_ist_der_wirksame(klient, eingestellt, gemeldet):
    antwort = klient(eingestellt).get("/api/config")
    assert antwort.status_code == 200
    assert antwort.json()["llm_provider"] == gemeldet


def test_der_endpunkt_gibt_nur_oeffentliche_werte_heraus(klient):
    """Nach oben abgegrenzt: Was nicht in der Antwort steht, kann nicht lecken."""
    antwort = klient("openai").get("/api/config")

    daten = antwort.json()
    assert set(daten) == {"supabase_url", "supabase_anon_key", "llm_provider"}
    # Die Gegenprobe auf den Rohtext, nicht nur auf die Schluessel: Ein
    # zusaetzliches Feld faellt oben auf, ein falsch belegtes hier.
    assert SERVICE_KEY not in antwort.text
