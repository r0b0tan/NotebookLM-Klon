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
    assert set(daten) == {
        "supabase_url",
        "supabase_anon_key",
        "llm_provider",
        "max_upload_bytes",
        "max_pages_per_pdf",
    }
    # Die Gegenprobe auf den Rohtext, nicht nur auf die Schluessel: Ein
    # zusaetzliches Feld faellt oben auf, ein falsch belegtes hier.
    assert SERVICE_KEY not in antwort.text


class TestGenannteGrenzen:
    """Die Oberflaeche soll eine zu grosse Datei nennen koennen, bevor sie sie
    hochlaedt. Dafuer muss sie die Grenze erfahren -- und zwar die, die
    tatsaechlich gilt.

    Stuende die Zahl stattdessen im Frontend, waeren es zwei Wahrheiten, von
    denen eine veraltet, ohne dass es auffaellt: genau der Fall aus F-38.
    Deshalb wird hier nicht gegen 26214400 geprueft, sondern dagegen, dass der
    Endpunkt den *eingestellten* Wert durchreicht.
    """

    def test_die_gemeldeten_grenzen_sind_die_eingestellten(self, klient, monkeypatch):
        monkeypatch.setenv("MAX_UPLOAD_BYTES", "12345678")
        monkeypatch.setenv("MAX_PAGES_PER_PDF", "123")

        daten = klient("fake").get("/api/config").json()

        assert daten["max_upload_bytes"] == 12345678
        assert daten["max_pages_per_pdf"] == 123

    def test_ohne_eigene_einstellung_gilt_der_vorgabewert(self, klient):
        """Damit ein fehlender Umgebungswert nicht als 0 durchgereicht wird --
        die Oberflaeche wuerde dann jede Datei als zu gross abweisen."""
        daten = klient("fake").get("/api/config").json()

        assert daten["max_upload_bytes"] == Settings.model_fields["max_upload_bytes"].default
        assert (
            daten["max_pages_per_pdf"] == Settings.model_fields["max_pages_per_pdf"].default
        )
