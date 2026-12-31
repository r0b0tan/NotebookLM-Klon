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
INTEGRATIONSVERZEICHNIS = Path(__file__).parent


@dataclass(frozen=True, slots=True)
class Account:
    id: str
    email: str
    password: str
    token: str


def pytest_collection_modifyitems(config, items):  # noqa: ARG001
    """Ueberspringt die Tests *dieses Verzeichnisses*, wenn die Instanz fehlt.

    `items` ist die Item-Liste der **gesamten** Session, nicht die dieses
    Verzeichnisses -- der Hook wird nur hier definiert, gefragt wird er fuer
    alles. Ohne die Pfadpruefung bekaeme jeder Test im Repository den
    Skip-Marker, auch Extraktion und Chunking, die Supabase nie anfassen. Das
    Ergebnis waere ein Lauf, der nichts ausfuehrt und Exit-Code 0 meldet.
    Geprueft wird das in `tests/test_testumgebung.py`.

    Abgegrenzt wird ueber den Pfad und nicht ueber den `integration`-Marker:
    Der Marker haengt daran, dass jedes Modul ihn selbst setzt. Der Pfad sagt,
    was gemeint ist -- alles in diesem Verzeichnis braucht die lokale Instanz.
    """
    missing = [name for name in REQUIRED if not os.environ.get(name)]
    if not missing:
        return
    skip = pytest.mark.skip(
        reason=f"Lokale Supabase-Konfiguration fehlt: {', '.join(missing)}"
    )
    for item in items:
        if INTEGRATIONSVERZEICHNIS in item.path.parents:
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


#: Die Konten dieses Laufs, damit `_verbrauch_leeren` keine anderen anfasst.
_KONTEN: list[str] = []


@pytest.fixture(autouse=True)
def _verbrauch_leeren(service):
    """Jeder Test beginnt mit vollem Kontingent.

    Die Konten gelten fuer den ganzen Lauf, und das Kontingent zaehlt 24 Stunden.
    Sonst haenge es von der Reihenfolge ab, welcher Test an die Grenze stoesst.
    """
    if _KONTEN:
        service.table("verbrauch").delete().in_("user_id", _KONTEN).execute()


def _make_account(settings, service) -> Account:
    """Legt ein echtes Konto an und meldet es an.

    Die Anmeldung wird einmal wiederholt. Grund: GoTrue begrenzt den
    /token-Endpunkt (lokal 150 Aufrufe je fuenf Minuten und IP). Eine Suite,
    die mehrfach hintereinander laeuft, kommt dem nahe - und dann scheitert
    nicht ein Test, sondern die Fixture, was sich als Dutzende
    nichtssagender Fehler zeigt.

    Der Wiederholungsversuch gilt der Infrastruktur, nicht dem Pruefgegenstand:
    Geprueft wird Row Level Security, nicht die Ratenbegrenzung von GoTrue.
    Schlaegt es erneut fehl, bricht der Lauf mit der urspruenglichen Ursache im
    Klartext ab.

    **Nicht zu verwechseln mit F-11**, auch wenn es gleich aussieht. Dort war
    die Anmeldung mit `200 OK` durch und erst die *eigene* API lehnte das
    Token ab, weil dessen `iat` aus ihrer Sicht in der Zukunft lag. Dagegen
    half kein Wiederholen - das zweite Token traegt dieselbe Uhrzeit. Behoben
    wurde das in `app.auth`, nicht hier. Diese Wiederholung greift nur, wenn
    `sign_in_with_password` selbst fehlschlaegt.
    """
    import time

    from supabase import ClientOptions, create_client

    email = f"test-{uuid.uuid4().hex[:12]}@example.test"
    password = f"Pw-{uuid.uuid4().hex}"

    try:
        created = service.auth.admin.create_user(
            {"email": email, "password": password, "email_confirm": True}
        )
    except Exception as exc:
        pytest.fail(f"Konto {email} konnte nicht angelegt werden: {exc!r}")
    _KONTEN.append(created.user.id)

    anon = create_client(
        settings.supabase_url,
        settings.supabase_anon_key,
        options=ClientOptions(auto_refresh_token=False, persist_session=False),
    )

    letzter: Exception | None = None
    for versuch in (1, 2):
        try:
            session = anon.auth.sign_in_with_password(
                {"email": email, "password": password}
            )
            if session.session is not None:
                return Account(
                    id=created.user.id,
                    email=email,
                    password=password,
                    token=session.session.access_token,
                )
            letzter = RuntimeError("Antwort ohne Sitzung")
        except Exception as exc:
            letzter = exc
        if versuch == 1:
            time.sleep(2)

    pytest.fail(
        f"Anmeldung fuer {email} nach zwei Versuchen fehlgeschlagen: {letzter!r}. "
        "Haeufigste Ursache: die Ratenbegrenzung von GoTrue "
        "(GOTRUE_RATE_LIMIT_TOKEN_REFRESH, lokal 150 je fuenf Minuten). "
        "Dann ein paar Minuten warten oder `supabase stop && supabase start`."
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
def doris(settings, service) -> Account:
    """Ein drittes Konto, dessen Verlauf kein anderer Test fuellt.

    Noetig fuer das Fragenkontingent: Es zaehlt ueber alle Notizbuecher eines
    Nutzers. Mit alices Verlauf haenge der Zaehlerstand von der Reihenfolge der
    Tests ab - und der Test waere je nach Lauf gruen oder rot.
    """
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


def _eingelesen(api, account: Account, quelle: dict) -> dict:
    """Stellt sicher, dass die Quelle tatsaechlich eingelesen wurde.

    Der Upload antwortet mit 201, sobald die Datei im Storage liegt - das
    Einlesen laeuft danach als Hintergrundaufgabe, und die faengt *jede*
    Ausnahme ab (`_ingest_in_background`). Ein gescheitertes Einlesen ist dem
    201 also nicht anzusehen.

    Eine Fixture, die nur das 201 prueft, liefert dann eine Quelle ohne
    Chunks. Der Test, der sie bekommt, prueft danach nicht mehr seinen
    Gegenstand, sondern stolpert ueber eine leere Datenbank - und meldet
    irgendeinen falschen Fehlercode statt der Ursache. Genau so ist
    `test_fremder_vektorraum_wird_benannt...` einmal rot geworden.

    Deshalb bricht der Lauf hier ab, mit Status und Fehlercode im Klartext.
    """
    antwort = api.get(f"/api/sources/{quelle['id']}", headers=auth(account))
    assert antwort.status_code == 200, antwort.text
    stand = antwort.json()
    assert stand["status"] == "ready", (
        f"Quelle {quelle['id']} wurde nicht eingelesen: "
        f"status={stand['status']} error_code={stand.get('error_code')}. "
        "Das ist keine Aussage ueber den Pruefgegenstand des Tests, sondern "
        "ueber das Einlesen - im Log steht die Ursache."
    )
    return stand


@pytest.fixture
def alice_source(api, alice, alice_notebook) -> dict:
    with FIXTURE_PDF.open("rb") as handle:
        response = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": ("vertrag.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    assert response.status_code == 201, response.text
    return _eingelesen(api, alice, response.json())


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
    return _eingelesen(api, alice, response.json())


@pytest.fixture
def alice_bauteile_source(api, alice, alice_notebook) -> dict:
    """Eine **zweite**, byteverschiedene Quelle im selben Notizbuch.

    Zusammen mit ``alice_rag_source`` ergibt das den Normalfall einer
    Recherche: zwei Dokumente, zu denen dieselbe Unterhaltung Fragen stellt.
    Byteverschieden muss sie sein, seit die Dublettensperre (E-32) dieselbe
    Datei im selben Notizbuch mit 409 abweist -- zweimal dieselbe Fixture
    ergaebe keine zwei Quellen mehr, sondern einen Fehlschlag im Aufbau.

    Die beiden Dokumente teilen sich **kein** Fachwort: ``Kuendigungsfrist``
    kommt nur in ``rag.pdf`` vor, ``Druckventil`` nur hier. Erst dadurch laesst
    sich pruefen, *welche* Datei ein Beleg nennt -- bei zwei inhaltlich
    aehnlichen Quellen waere jede Zuordnung gleich plausibel.
    """
    pdf = Path(__file__).parents[1] / "fixtures" / "folgefrage.pdf"
    with pdf.open("rb") as handle:
        response = api.post(
            f"/api/notebooks/{alice_notebook}/sources",
            files={"file": ("bauteile.pdf", handle, "application/pdf")},
            headers=auth(alice),
        )
    assert response.status_code == 201, response.text
    return _eingelesen(api, alice, response.json())
