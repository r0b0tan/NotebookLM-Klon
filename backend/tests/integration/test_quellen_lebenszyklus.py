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


def _in_arbeit_setzen(service, source_id: str, *, mit_fortschritt: bool = False) -> None:
    """Versetzt eine Quelle zurueck in den Zustand "wird verarbeitet".

    Ueber den Service-Client, weil ein Nutzer den Status nicht selbst setzen
    darf - genau das sichert ``test_auth_rls`` ab. Der Trigger setzt
    ``updated_at`` dabei auf jetzt; deshalb arbeiten die Tests mit einer sehr
    kurzen Frist statt mit einem von Hand gesetzten Zeitstempel.

    ``mit_fortschritt`` stellt den Zustand nach einem **harten** Abbruch nach:
    Dann stehen in der Zeile noch Phase und Zaehler, weil kein ``except``
    mehr gelaufen ist.
    """
    felder: dict[str, object] = {"status": "processing", "error_code": None}
    if mit_fortschritt:
        felder |= {"phase": "lesen", "phase_fertig": 240, "phase_gesamt": 400}
    service.table("sources").update(felder).eq("id", source_id).execute()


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


class TestHarterAbbruchMittenImEinlesen:
    """Der Serverprozess wird waehrend des Einlesens erschlagen.

    Der Anlass ist nicht hypothetisch: Seit `compose.yaml` ein `mem_limit`
    setzt, ist genau das der vorgesehene Ausgang, wenn ein Dokument mehr
    Speicher braucht als erlaubt -- der Kernel beendet den Prozess, der
    Container startet neu (`restart: unless-stopped`). Dasselbe gilt fuer
    jeden Neustart zur Unzeit: Deploy, Stromausfall, `docker compose down`.

    Der Unterschied zum geordneten Fehlschlag ist, dass **kein `except`
    laeuft**. Niemand setzt den Status, niemand raeumt den Fortschritt weg.
    Die Zeile bleibt genau so stehen, wie der letzte Schreibvorgang sie
    hinterlassen hat -- `processing`, mit Phase und Zaehlern.

    Zugesichert wird hier beides: dass die Quelle nicht dauerhaft haengt, und
    dass sie danach nichts aus dem abgebrochenen Lauf mit sich herumtraegt.
    """

    def test_die_quelle_haengt_nicht_dauerhaft(
        self, api, alice, service, alice_rag_source, frist
    ):
        _in_arbeit_setzen(service, alice_rag_source["id"], mit_fortschritt=True)
        frist(1)

        quelle = _nach_der_frist(lambda: _quelle(api, alice, alice_rag_source["id"]))
        assert quelle["status"] == "failed"
        assert quelle["error_code"] == "ingestion_interrupted"

    def test_der_fortschritt_des_abgebrochenen_laufs_wird_weggeraeumt(
        self, api, alice, service, alice_rag_source, frist
    ):
        """Sonst traegt eine gescheiterte Quelle fuer immer einen Balken bei 60 Prozent.

        Hier gefunden, nicht ausgedacht: Die Oberflaeche entschied anfangs am
        Vorhandensein von `phase`, ob sie einen Balken zeigt -- und das
        Aufraeumen gab es nur im geordneten Fall.
        """
        _in_arbeit_setzen(service, alice_rag_source["id"], mit_fortschritt=True)
        frist(1)

        quelle = _nach_der_frist(lambda: _quelle(api, alice, alice_rag_source["id"]))
        assert quelle["phase"] is None, "Die Phase des abgebrochenen Laufs steht noch da"
        assert quelle["phase_fertig"] is None
        assert quelle["phase_gesamt"] is None

        # Der **zweite** Abruf ist der eigentliche Test.
        #
        # Die Freigabe setzt die Werte auch in der schon geladenen Zeile, damit
        # die erste Antwort stimmt. Wuerde nur das geschehen und nicht in die
        # Datenbank geschrieben, waere die Zusicherung oben trotzdem gruen --
        # eine Mutationsprobe hat das gezeigt. Beim naechsten Abruf steht die
        # Quelle auf `failed`, die Freigabe greift also nicht mehr, und was
        # dann zurueckkommt, kommt unveraendert aus der Datenbank.
        nochmal = _quelle(api, alice, alice_rag_source["id"])
        assert nochmal["status"] == "failed"
        assert nochmal["phase"] is None, (
            "Der Fortschritt wurde nur in der Antwort geleert, nicht in der Datenbank"
        )
        assert nochmal["phase_fertig"] is None
        assert nochmal["phase_gesamt"] is None

    def test_auch_die_liste_raeumt_den_fortschritt_weg(
        self, api, alice, service, alice_notebook, alice_rag_source, frist
    ):
        """Nach einem Neustart fragt die Oberflaeche zuerst die Liste ab."""
        _in_arbeit_setzen(service, alice_rag_source["id"], mit_fortschritt=True)
        frist(1)

        quelle = _nach_der_frist(
            lambda: _aus_liste(api, alice, alice_notebook, alice_rag_source["id"])
        )
        assert quelle["status"] == "failed"
        assert quelle["phase"] is None

        nochmal = _aus_liste(api, alice, alice_notebook, alice_rag_source["id"])
        assert nochmal["phase"] is None, (
            "Der Fortschritt wurde nur in der Antwort geleert, nicht in der Datenbank"
        )

    def test_danach_laesst_sie_sich_erneut_verarbeiten(
        self, api, alice, service, alice_rag_source, frist
    ):
        """Ohne das waere der Abbruch eine Sackgasse.

        `ingestion_interrupted` muss ein *voruebergehender* Fehler sein: Beim
        naechsten Versuch kann es gutgehen, etwa weil gerade kein zweites
        Dokument gleichzeitig eingelesen wird.
        """
        _in_arbeit_setzen(service, alice_rag_source["id"], mit_fortschritt=True)
        frist(1)
        _nach_der_frist(lambda: _quelle(api, alice, alice_rag_source["id"]))

        antwort = api.post(
            f"/api/sources/{alice_rag_source['id']}/reingest", headers=auth(alice)
        )
        assert antwort.status_code == 200, antwort.text

    def test_der_fortschritt_bleibt_stehen_solange_die_frist_laeuft(
        self, api, alice, service, alice_rag_source, frist
    ):
        """Abgrenzung nach unten: Ein laufender Lauf behaelt seinen Balken.

        Ohne diese Zusicherung waere das Wegraeumen auch dann gruen, wenn es
        jede Quelle bei jedem Abruf leerte -- und der Balken waere nie zu
        sehen.
        """
        _in_arbeit_setzen(service, alice_rag_source["id"], mit_fortschritt=True)
        frist(3600)

        quelle = _quelle(api, alice, alice_rag_source["id"])
        assert quelle["status"] == "processing"
        assert quelle["phase"] == "lesen"
        assert quelle["phase_fertig"] == 240
        assert quelle["phase_gesamt"] == 400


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
