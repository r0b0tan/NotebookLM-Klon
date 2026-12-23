"""Fixtures fuer die Integrationstests gegen eine lokale Supabase-Instanz.

Die Tests laufen mit **zwei echten Konten**, nicht mit nachgebauten Token.
Nur so wird geprueft, was tatsaechlich passiert: Supabase stellt die Token aus,
die Datenbank wendet ihre Policies an, der Storage seine eigenen.

Starten: `supabase start && supabase db reset`, dann
`set -a; source .env; set +a; cd backend && pytest -m integration`
"""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from pathlib import Path

import pytest

REQUIRED = ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY")
FIXTURE_PDF = Path(__file__).parents[1] / "fixtures" / "simple.pdf"

pytestmark = pytest.mark.integration


@dataclass(frozen=True, slots=True)
class Account:
    id: str
    email: str
    password: str
    token: str


def pytest_collection_modifyitems(config, items):  # noqa: ARG001
    missing = [name for name in REQUIRED if not os.environ.get(name)]
    if not missing:
        return
    skip = pytest.mark.skip(
        reason=f"Lokale Supabase-Konfiguration fehlt: {', '.join(missing)}"
    )
    for item in items:
        item.add_marker(skip)


@pytest.fixture(scope="session", autouse=True)
def _keine_bezahlten_aufrufe():
    """Erzwingt die deterministischen Modell-Doubles.

    Kein Test darf eine kostenpflichtige API aufrufen - weder absichtlich noch
    weil jemand einen Schluessel in der .env stehen hat. Die Umgebung wird
    deshalb hier gesetzt, bevor die Einstellungen das erste Mal gelesen werden.
    """
    import os

    from app.config import get_settings

    os.environ["LLM_PROVIDER"] = "fake"
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture(scope="session")
def settings(_keine_bezahlten_aufrufe):
    from app.config import Settings

    return Settings()  # type: ignore[call-arg]


@pytest.fixture(scope="session")
def service(settings):
    from app.db import service_client

    return service_client(settings)


def _make_account(settings, service) -> Account:
    from supabase import ClientOptions, create_client

    email = f"test-{uuid.uuid4().hex[:12]}@example.test"
    password = f"Pw-{uuid.uuid4().hex}"

    created = service.auth.admin.create_user(
        {"email": email, "password": password, "email_confirm": True}
    )
    anon = create_client(
        settings.supabase_url,
        settings.supabase_anon_key,
        options=ClientOptions(auto_refresh_token=False, persist_session=False),
    )
    session = anon.auth.sign_in_with_password({"email": email, "password": password})
    assert session.session is not None, "Anmeldung fehlgeschlagen"

    return Account(
        id=created.user.id,
        email=email,
        password=password,
        token=session.session.access_token,
    )


@pytest.fixture(scope="session")
def alice(settings, service) -> Account:
    """Kontoinhaber A - legt Notebook und Quelle an."""
    return _make_account(settings, service)


@pytest.fixture(scope="session")
def mallory(settings, service) -> Account:
    """Konto B - versucht, an die Daten von A zu kommen."""
    return _make_account(settings, service)


@pytest.fixture(scope="session")
def api():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as client:
        yield client


def auth(account: Account) -> dict[str, str]:
    return {"Authorization": f"Bearer {account.token}"}


@pytest.fixture
def alice_notebook(api, alice) -> str:
    response = api.post(
        "/api/notebooks", json={"title": "Vertraege 2026"}, headers=auth(alice)
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.fixture
def alice_source(api, alice, alice_notebook) -> dict:
    with FIXTURE_PDF.open("rb") as handle:
        response = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": ("vertrag.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def alice_rag_source(api, alice, alice_notebook) -> dict:
    """Eine frisch hochgeladene, dreiseitige Quelle - fuer den Durchlauf.

    Bewusst nicht wiederverwendet: Der Test soll den Weg einer *neuen* Datei
    gehen, vom Upload bis zur Markierung im Viewer.
    """
    pdf = Path(__file__).parents[1] / "fixtures" / "rag.pdf"
    with pdf.open("rb") as handle:
        response = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": ("handbuch.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    assert response.status_code == 201, response.text
    return response.json()
