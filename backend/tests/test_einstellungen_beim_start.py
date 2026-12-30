"""Eine falsche Einstellung verhindert den Start, statt spaeter aufzufallen.

Ohne diese Zusage laeuft die Anwendung an, ``/api/health`` meldet 200, und erst
die erste Anfrage eines Nutzers scheitert -- dieselbe Richtung wie in F-25: nach
aussen gesund, innen kaputt. Bei ``LLM_PROVIDER`` war es noch stiller: Jeder
Wert ausser ``fake`` fuehrte ohne Meldung zum kostenpflichtigen Modell.

Geprueft wird am Start der Anwendung und nicht an ``Settings()``. Dass die
Klasse einen Wert ablehnt, sagt nichts darueber, *wann* sie gefragt wird.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import get_settings
from app.main import app

SERVICE_KEY = "service-schluessel-darf-nicht-ins-log"
OPENAI_KEY = "openai-schluessel-darf-nicht-ins-log"


@pytest.fixture
def umgebung(monkeypatch):
    """Eine vollstaendige, gueltige Umgebung. Die Tests verstellen je einen Wert."""
    for name, wert in {
        "SUPABASE_URL": "http://127.0.0.1:54321",
        "SUPABASE_ANON_KEY": "anon",
        "SUPABASE_SERVICE_ROLE_KEY": SERVICE_KEY,
        "OPENAI_API_KEY": OPENAI_KEY,
        "OPENAI_REASONING_EFFORT": "low",
        "LLM_PROVIDER": "fake",
    }.items():
        monkeypatch.setenv(name, wert)
    # Gepuffert waere sonst der Stand eines frueheren Tests, und danach unserer.
    get_settings.cache_clear()
    yield monkeypatch
    get_settings.cache_clear()


def _nur_starten() -> None:
    """Start ohne jede Anfrage.

    Eine Anfrage hier wuerde den Test entwerten: Sie scheitert an derselben
    falschen Einstellung, und der Test waere auch ohne Pruefung beim Start gruen.
    Erst der Kontextmanager loest den Start aus, ``TestClient(app)`` allein nicht.
    """
    with TestClient(app):
        pass


def _starten_und_anbieter_erfragen() -> str:
    with TestClient(app) as klient:
        return klient.get("/api/config").json()["llm_provider"]


@pytest.mark.parametrize("wert", ["fak", "groq", "openai,fake", "", "   "])
def test_ein_unbekannter_anbieter_verhindert_den_start(umgebung, wert):
    umgebung.setenv("LLM_PROVIDER", wert)

    with pytest.raises(ValidationError, match="LLM_PROVIDER"):
        _nur_starten()


@pytest.mark.parametrize(
    ("wert", "wirksam"),
    [
        ("openai", "openai"),
        ("OpenAI", "openai"),
        ("fake", "fake"),
        (" Fake ", "fake"),
    ],
)
def test_bekannte_anbieter_starten_in_jeder_schreibweise(umgebung, wert, wirksam):
    """Die Gegenrichtung: Eine Sperre, die alles ablehnt, waere oben auch gruen."""
    umgebung.setenv("LLM_PROVIDER", wert)

    assert _starten_und_anbieter_erfragen() == wirksam


def test_ohne_angabe_gilt_openai(umgebung):
    """Nicht gesetzt ist etwas anderes als leer gesetzt (F-25)."""
    umgebung.delenv("LLM_PROVIDER")

    assert _starten_und_anbieter_erfragen() == "openai"


def test_auch_ein_falscher_denkaufwand_verhindert_den_start(umgebung):
    umgebung.setenv("OPENAI_REASONING_EFFORT", "hihg")

    with pytest.raises(ValidationError, match="OPENAI_REASONING_EFFORT"):
        _nur_starten()


def test_ein_fehlender_openai_schluessel_verhindert_den_start_nicht(umgebung):
    """QA-47: Ohne Schluessel bleibt die Anwendung benutzbar, nur Fragen
    scheitern -- mit einer verstaendlichen Meldung."""
    umgebung.setenv("LLM_PROVIDER", "openai")
    umgebung.delenv("OPENAI_API_KEY")

    assert _starten_und_anbieter_erfragen() == "openai"


def test_die_fehlermeldung_nennt_das_feld_aber_keine_schluessel(umgebung):
    """Der Startfehler landet im Containerprotokoll, bei jedem Neustart erneut."""
    umgebung.delenv("SUPABASE_URL")
    # Stehen bleibt das Ende des zuletzt gesetzten Werts. Ohne diese Zeile waere
    # das der Denkaufwand, und der Test saehe den Schluessel nie.
    umgebung.delenv("OPENAI_REASONING_EFFORT")

    with pytest.raises(ValidationError) as fehler:
        _nur_starten()

    meldung = str(fehler.value)
    assert "SUPABASE_URL" in meldung
    # Pydantic kuerzt lange Eingaben in der Mitte. Gesucht wird deshalb das Ende
    # der Schluessel, das dabei stehen bleibt, und nicht der ganze Wert.
    assert "darf-nicht-ins-log" not in meldung
    assert "input_value" not in meldung
