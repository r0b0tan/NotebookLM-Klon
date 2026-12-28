"""Was mit einer Quelle passiert, wenn nicht alles glatt laeuft.

Das Einlesen laeuft als Hintergrundaufgabe im selben Prozess. Stirbt der
Prozess mittendrin - Neustart, Deployment, OOM -, bleibt die Quelle in
``processing`` stehen. Niemand setzt ihren Status mehr: Die Aufgabe, die das
tun wuerde, ist gerade gestorben.

Ohne Gegenmassnahme zeigte die Oberflaeche dann endlos "wird verarbeitet", und
die Quelle war weder benutzbar noch wiederholbar - ein Zustand, aus dem nur ein
Datenbankeingriff herausfuehrt.
"""

from __future__ import annotations

import time
from pathlib import Path

import pytest

from .conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"


@pytest.fixture
def frist(settings):
    """Setzt die Frist herab, nach der ein Einlesen als abgebrochen gilt."""
    from app.config import get_settings
    from app.main import app

    def setzen(sekunden: int) -> None:
        app.dependency_overrides[get_settings] = lambda: settings.model_copy(
            update={"ingestion_timeout_seconds": sekunden}
        )

    yield setzen
    app.dependency_overrides.pop(get_settings, None)


def _in_arbeit_setzen(service, source_id: str) -> None:
    """Versetzt eine Quelle zurueck in den Zustand "wird verarbeitet".

    Ueber den Service-Client, weil ein Nutzer den Status nicht selbst setzen
    darf - genau das sichert ``test_auth_rls`` ab. Der Trigger setzt
    ``updated_at`` dabei auf jetzt; deshalb arbeiten die Tests mit einer sehr
    kurzen Frist statt mit einem von Hand gesetzten Zeitstempel.
    """
    service.table("sources").update({"status": "processing", "error_code": None}).eq(
        "id", source_id
    ).execute()


def _quelle(api, konto, source_id: str) -> dict:
    antwort = api.get(f"/api/sources/{source_id}", headers=auth(konto))
    assert antwort.status_code == 200, antwort.text
    return antwort.json()


def _aus_liste(api, konto, notebook_id: str, source_id: str) -> dict:
    antwort = api.get(f"/api/notebooks/{notebook_id}/sources", headers=auth(konto))
    assert antwort.status_code == 200, antwort.text
    return {q["id"]: q for q in antwort.json()}[source_id]


def _nach_der_frist(hole, grenze_s: float = 5.0) -> dict:
    """Fragt ab, bis die Freigabe gegriffen hat - statt einmal nach festem Schlaf.

    ``updated_at`` setzt ein Trigger, also die Uhr der Datenbank. Die Frist
    vergleicht gegen ``datetime.now(UTC)``, also die Uhr des Prozesses.
    Zwischen beiden liegen im Container leicht einige hundert Millisekunden.
    Ein fester Schlaf von 1,2 Sekunden gegen eine Frist von einer Sekunde war
    damit ein Muenzwurf: im Einzellauf gruen, unter Last rot - und zwar mit
    ``processing`` statt ``failed``, was wie ein Fehler in der Freigabe aussah
    und keiner war.

    Dass hier gewartet werden darf, ohne die Aussage zu verwaessern, sichert
    ``test_ein_laufendes_einlesen_wird_nicht_abgeraeumt`` ab: Mit einer Frist
    von einer Stunde wird nicht freigegeben, wie lange man auch abfragt.
    """
    ende = time.monotonic() + grenze_s
    while True:
        zeile = hole()
        if zeile["status"] not in ("pending", "processing"):
            return zeile
        if time.monotonic() >= ende:
            raise AssertionError(
                f"nach {grenze_s} s noch immer {zeile['status']}: Die Freigabe greift nicht"
            )
        time.sleep(0.2)


class TestAbgebrochenesEinlesen:
    def test_haengende_quelle_wird_nach_der_frist_freigegeben(
        self, api, alice, service, alice_rag_source, frist
    ):
        _in_arbeit_setzen(service, alice_rag_source["id"])
        frist(1)

        quelle = _nach_der_frist(lambda: _quelle(api, alice, alice_rag_source["id"]))
        assert quelle["status"] == "failed"
        assert quelle["error_code"] == "ingestion_interrupted"

    def test_ein_laufendes_einlesen_wird_nicht_abgeraeumt(
        self, api, alice, service, alice_rag_source, frist
    ):
        """Abgrenzung nach oben - und der wichtigere der beiden Tests.

        Eine Freigabe, die zu frueh greift, bricht jedes Einlesen ab, das
        laenger dauert als die Frist. Bei einem Dokument mit 200 Seiten ist das
        der Normalfall, nicht die Ausnahme.
        """
        _in_arbeit_setzen(service, alice_rag_source["id"])
        frist(3600)

        antwort = api.get(f"/api/sources/{alice_rag_source['id']}", headers=auth(alice))
        assert antwort.json()["status"] == "processing"

    def test_auch_die_liste_gibt_frei(
        self, api, alice, service, alice_notebook, alice_rag_source, frist
    ):
        """Nach einem Neuladen fragt die Oberflaeche zuerst die Liste ab."""
        _in_arbeit_setzen(service, alice_rag_source["id"])
        frist(1)

        quelle = _nach_der_frist(
            lambda: _aus_liste(api, alice, alice_notebook, alice_rag_source["id"])
        )
        assert quelle["status"] == "failed"

    def test_eine_fertige_quelle_bleibt_fertig(self, api, alice, alice_rag_source, frist):
        """Abgrenzung nach oben: Nur pending und processing sind betroffen."""
        frist(1)
        time.sleep(1.2)
        antwort = api.get(f"/api/sources/{alice_rag_source['id']}", headers=auth(alice))
        assert antwort.json()["status"] == "ready"


class TestErneutVerarbeiten:
    def test_eine_abgebrochene_quelle_laesst_sich_erneut_verarbeiten(
        self, api, alice, service, alice_rag_source, frist
    ):
        """Der Weg zurueck in einen benutzbaren Zustand - ohne neuen Upload."""
        _in_arbeit_setzen(service, alice_rag_source["id"])
        frist(1)
        assert _nach_der_frist(lambda: _quelle(api, alice, alice_rag_source["id"]))["status"] == (
            "failed"
        )

        erneut = api.post(f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice))
        assert erneut.status_code == 200, erneut.text

        stand = api.get(f"/api/sources/{alice_rag_source['id']}", headers=auth(alice)).json()
        assert stand["status"] == "ready", stand
        assert stand["error_code"] is None
        assert stand["page_count"] == 3

    def test_erneutes_verarbeiten_hinterlaesst_keine_dubletten(
        self, api, alice, service, alice_rag_source, frist
    ):
        vorher = (
            service.table("chunks")
            .select("id", count="exact")
            .eq("source_id", alice_rag_source["id"])
            .execute()
            .count
        )
        _in_arbeit_setzen(service, alice_rag_source["id"])
        frist(1)
        _nach_der_frist(lambda: _quelle(api, alice, alice_rag_source["id"]))
        api.post(f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice))

        nachher = (
            service.table("chunks")
            .select("id", count="exact")
            .eq("source_id", alice_rag_source["id"])
            .execute()
            .count
        )
        assert nachher == vorher

    def test_eine_fertige_quelle_wird_nicht_erneut_verarbeitet(self, api, alice, alice_rag_source):
        """Sonst liefen zwei Einlesevorgaenge auf derselben Quelle."""
        antwort = api.post(f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice))
        assert antwort.status_code == 409, antwort.text
        assert antwort.json()["detail"]["code"] == "not_retryable"

    def test_ein_dauerhafter_fehler_wird_nicht_wiederholt(
        self, api, alice, service, alice_rag_source
    ):
        """Gescheitert ist nicht gleich wiederholbar.

        Ein Dokument mit zu vielen Seiten hat beim zweiten Versuch immer noch
        zu viele. Frueher lief der Versuch trotzdem los und endete nach
        derselben Arbeit mit demselben Code -- bei einem Geschaeftsbericht
        waren das rund 70 Sekunden und 3 GB Arbeitsspeicher je Klick.
        """
        service.table("sources").update(
            {"status": "failed", "error_code": "too_many_pages"}
        ).eq("id", alice_rag_source["id"]).execute()

        antwort = api.post(f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice))

        assert antwort.status_code == 409, antwort.text
        assert antwort.json()["detail"]["code"] == "retry_pointless"

        # Und der Zustand bleibt, wie er war - kein halb zurueckgesetzter Lauf.
        stand = api.get(f"/api/sources/{alice_rag_source['id']}", headers=auth(alice)).json()
        assert stand["status"] == "failed"
        assert stand["error_code"] == "too_many_pages"

    def test_ein_voruebergehender_fehler_wird_sehr_wohl_wiederholt(
        self, api, alice, service, alice_rag_source
    ):
        """Gegenprobe nach oben: Die Sperre darf nicht alles abweisen."""
        service.table("sources").update(
            {"status": "failed", "error_code": "ingestion_interrupted"}
        ).eq("id", alice_rag_source["id"]).execute()

        antwort = api.post(f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice))

        assert antwort.status_code == 200, antwort.text

    def test_fremde_quelle_laesst_sich_nicht_erneut_verarbeiten(
        self, api, mallory, alice_rag_source
    ):
        """Nicht 403, sondern 404: Die Existenz fremder Quellen ist nichts,
        was ein anderes Konto erfahren muss."""
        antwort = api.post(f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(mallory))
        assert antwort.status_code == 404, antwort.text

    def test_ohne_anmeldung_gar_nicht(self, api, alice_rag_source):
        antwort = api.post(f"/api/sources/{alice_rag_source['id']}/reingest")
        assert antwort.status_code == 401, antwort.text
