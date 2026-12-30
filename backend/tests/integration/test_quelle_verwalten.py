"""Eine Quelle entfernen und umbenennen.

Beides sind neue Schreibwege auf ``sources``, und auf der Tabelle gibt es nur
eine Lese-Policy: Geschrieben wird mit dem Service-Client, nachdem die
Zugehoerigkeit ueber den Nutzer-Client feststeht (ADR 0002). Dass ein fremdes
Konto hier nicht durchkommt, steht deshalb bei jedem der beiden Wege und nicht
nur einmal am Rand.

Der Kern des Entfernens ist aber nicht der Statuscode, sondern was dabei
mitgeht und was bleibt: Die Textstellen verschwinden, der bisherige Verlauf
bleibt lesbar. Genau das sagt der Bestaetigungsdialog zu ("Antworten nutzen
dieses PDF danach nicht mehr. Der bisherige Chat bleibt."), und genau das
entscheidet das Schema -- ``chunks`` haengt an ``on delete cascade``,
``citations`` an ``on delete set null``. Zugesichert wird es hier.
"""

from __future__ import annotations

import pytest

from tests.fixtures.make_fixtures import RAG_FACT_PAGE, RAG_QUESTION
from tests.integration.conftest import auth

pytestmark = pytest.mark.integration


def _storage_kennt(service, settings, pfad: str) -> bool:
    """Liegt unter diesem Pfad noch ein Objekt?

    Ueber den Service-Client und nicht ueber eine Signed URL: Eine Signed URL
    laesst sich auch fuer einen Pfad erzeugen, unter dem nichts liegt -- sie
    wuerde erst beim Abruf 404 liefern. Gefragt wird deshalb der Storage
    selbst.
    """
    ordner, _, name = pfad.rpartition("/")
    eintraege = service.storage.from_(settings.supabase_storage_bucket).list(ordner)
    return any(eintrag["name"] == name for eintrag in eintraege)


class TestQuelleEntfernen:
    def test_die_quelle_ist_danach_weg(self, api, alice, alice_notebook, alice_source):
        antwort = api.delete(f"/api/sources/{alice_source['id']}", headers=auth(alice))
        assert antwort.status_code == 204, antwort.text

        einzeln = api.get(f"/api/sources/{alice_source['id']}", headers=auth(alice))
        assert einzeln.status_code == 404

        liste = api.get(
            f"/api/notebooks/{alice_notebook}/sources", headers=auth(alice)
        )
        assert liste.status_code == 200, liste.text
        assert [q["id"] for q in liste.json()] == []

    def test_die_datei_im_storage_geht_mit(
        self, api, alice, alice_source, service, settings
    ):
        """Sonst bliebe eine geloeschte Datei liegen, an die niemand mehr
        herankommt, um das Loeschen nachzuholen."""
        pfad = (
            service.table("sources")
            .select("storage_path")
            .eq("id", alice_source["id"])
            .execute()
            .data[0]["storage_path"]
        )
        assert _storage_kennt(service, settings, pfad), (
            "Vorbedingung verletzt: Die Datei lag vor dem Loeschen gar nicht im "
            "Storage. Der Test wuerde danach etwas Gruenes ueber nichts sagen."
        )

        api.delete(f"/api/sources/{alice_source['id']}", headers=auth(alice))

        assert not _storage_kennt(service, settings, pfad)

    def test_die_textstellen_gehen_mit(self, api, alice, alice_source, service):
        """Ohne das flosse die Quelle weiter in Antworten ein, obwohl sie aus
        der Oberflaeche verschwunden ist."""
        vorher = (
            service.table("chunks")
            .select("id", count="exact")
            .eq("source_id", alice_source["id"])
            .execute()
        )
        assert vorher.count, "Vorbedingung verletzt: Quelle ohne Textstellen"

        api.delete(f"/api/sources/{alice_source['id']}", headers=auth(alice))

        nachher = (
            service.table("chunks")
            .select("id", count="exact")
            .eq("source_id", alice_source["id"])
            .execute()
        )
        assert nachher.count == 0

    def test_der_bisherige_verlauf_bleibt_lesbar(
        self, api, alice, alice_notebook, alice_rag_source
    ):
        """Der Fall, den der Dialog zusichert.

        Das Zitat verliert seinen Zeiger auf die Quelle -- behalten muss es
        Dateiname, Seite und Rechtecke, sonst liefe der Sprung ins PDF danach
        stillschweigend ins Leere und die Antwort stuende ohne Beleg da.
        """
        gefragt = api.post(
            f"/api/notebooks/{alice_notebook}/messages",
            json={"content": RAG_QUESTION},
            headers=auth(alice),
        )
        assert gefragt.status_code == 201, gefragt.text
        assert gefragt.json()["citations"], "Vorbedingung verletzt: Antwort ohne Beleg"

        api.delete(f"/api/sources/{alice_rag_source['id']}", headers=auth(alice))

        verlauf = api.get(
            f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice)
        )
        assert verlauf.status_code == 200, verlauf.text
        nachrichten = verlauf.json()
        assert [n["role"] for n in nachrichten] == ["user", "assistant"]
        assert nachrichten[0]["content"] == RAG_QUESTION
        assert nachrichten[1]["content"].strip()

        belege = nachrichten[1]["citations"]
        assert belege, "Beleg beim Entfernen der Quelle verloren"
        assert belege[0]["filename"] == "handbuch.pdf"
        assert belege[0]["page_number"] == RAG_FACT_PAGE
        assert belege[0]["rects"]

    def test_eine_fremde_quelle_bleibt_unberuehrt(
        self, api, alice, mallory, alice_source
    ):
        antwort = api.delete(f"/api/sources/{alice_source['id']}", headers=auth(mallory))
        assert antwort.status_code == 404

        weiterhin = api.get(f"/api/sources/{alice_source['id']}", headers=auth(alice))
        assert weiterhin.status_code == 200, weiterhin.text

    def test_zweimal_entfernen_meldet_nicht_gefunden(self, api, alice, alice_source):
        """Der Doppelklick. Ein zweites 204 wuerde behaupten, gerade sei etwas
        entfernt worden, was es nicht mehr gab."""
        erst = api.delete(f"/api/sources/{alice_source['id']}", headers=auth(alice))
        assert erst.status_code == 204, erst.text

        zweit = api.delete(f"/api/sources/{alice_source['id']}", headers=auth(alice))
        assert zweit.status_code == 404


class TestQuelleUmbenennen:
    def test_der_neue_name_steht_in_der_liste(
        self, api, alice, alice_notebook, alice_source
    ):
        antwort = api.patch(
            f"/api/sources/{alice_source['id']}",
            json={"filename": "Vertrag 2026 (unterschrieben).pdf"},
            headers=auth(alice),
        )
        assert antwort.status_code == 200, antwort.text
        assert antwort.json()["filename"] == "Vertrag 2026 (unterschrieben).pdf"

        liste = api.get(
            f"/api/notebooks/{alice_notebook}/sources", headers=auth(alice)
        )
        assert [q["filename"] for q in liste.json()] == [
            "Vertrag 2026 (unterschrieben).pdf"
        ]

    def test_umbenennen_laesst_den_rest_der_quelle_in_ruhe(
        self, api, alice, alice_source
    ):
        """Status, Seitenzahl und Groesse gehen den Namen nichts an."""
        antwort = api.patch(
            f"/api/sources/{alice_source['id']}",
            json={"filename": "neu.pdf"},
            headers=auth(alice),
        )
        neu = antwort.json()
        assert neu["status"] == alice_source["status"]
        assert neu["page_count"] == alice_source["page_count"]
        assert neu["byte_size"] == alice_source["byte_size"]

    def test_die_datei_bleibt_abrufbar(self, api, alice, alice_source):
        """Der Pfad im Storage enthaelt den Namen nicht -- es darf also nichts
        verschoben werden und nichts ins Leere zeigen."""
        api.patch(
            f"/api/sources/{alice_source['id']}",
            json={"filename": "ganz-anders.pdf"},
            headers=auth(alice),
        )

        datei = api.get(f"/api/sources/{alice_source['id']}/file", headers=auth(alice))
        assert datei.status_code == 200, datei.text
        assert datei.json()["url"]

    def test_ein_name_aus_leerzeichen_wird_sauber_abgewiesen(
        self, api, alice, alice_source
    ):
        """Nicht mit 500.

        Die Tabelle prueft ``length(btrim(filename))``; wer hier nur die
        Rohlaenge prueft, laesst drei Leerzeichen durch und bekommt die
        Ausnahme von unten. Genau das ist bei den Notizbuchtiteln passiert
        (F-38).
        """
        antwort = api.patch(
            f"/api/sources/{alice_source['id']}",
            json={"filename": "   "},
            headers=auth(alice),
        )
        assert antwort.status_code == 422, antwort.text
        assert antwort.json()["detail"]["code"] == "filename_empty"

    def test_ein_zu_langer_name_wird_sauber_abgewiesen(self, api, alice, alice_source):
        antwort = api.patch(
            f"/api/sources/{alice_source['id']}",
            json={"filename": "x" * 301},
            headers=auth(alice),
        )
        assert antwort.status_code == 422, antwort.text
        assert antwort.json()["detail"]["code"] == "filename_too_long"
        assert antwort.json()["detail"]["limit"] == 300

    def test_der_name_wird_getrimmt_gespeichert(self, api, alice, alice_source):
        antwort = api.patch(
            f"/api/sources/{alice_source['id']}",
            json={"filename": "  Bericht.pdf  "},
            headers=auth(alice),
        )
        assert antwort.status_code == 200, antwort.text
        assert antwort.json()["filename"] == "Bericht.pdf"

    def test_eine_fremde_quelle_bleibt_unberuehrt(
        self, api, alice, mallory, alice_source
    ):
        antwort = api.patch(
            f"/api/sources/{alice_source['id']}",
            json={"filename": "uebernommen.pdf"},
            headers=auth(mallory),
        )
        assert antwort.status_code == 404

        weiterhin = api.get(f"/api/sources/{alice_source['id']}", headers=auth(alice))
        assert weiterhin.json()["filename"] == alice_source["filename"]

    def test_ein_alter_beleg_nennt_den_alten_namen(
        self, api, alice, alice_notebook, alice_rag_source
    ):
        """Bewusst so, siehe die Migration zum Zitat-Schnappschuss: Ein Zitat
        ist ein historischer Beleg und kein Zeiger auf den jeweils aktuellen
        Stand. Die Antwort nennt die Quelle weiter so, wie sie hiess, als sie
        zitiert wurde."""
        api.post(
            f"/api/notebooks/{alice_notebook}/messages",
            json={"content": RAG_QUESTION},
            headers=auth(alice),
        )

        api.patch(
            f"/api/sources/{alice_rag_source['id']}",
            json={"filename": "umbenannt.pdf"},
            headers=auth(alice),
        )

        verlauf = api.get(
            f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice)
        )
        belege = verlauf.json()[1]["citations"]
        assert belege, "Vorbedingung verletzt: Antwort ohne Beleg"
        assert belege[0]["filename"] == "handbuch.pdf"


class TestHerunterladen:
    def test_mit_download_traegt_die_url_den_dateinamen(self, api, alice, alice_source):
        """Ohne ``Content-Disposition`` zeigt der Browser die Datei an, statt
        sie herunterzuladen: Das ``download``-Attribut eines Links gilt bei
        fremder Herkunft nicht, und die Signed URL zeigt auf Supabase."""
        antwort = api.get(
            f"/api/sources/{alice_source['id']}/file?download=1", headers=auth(alice)
        )
        assert antwort.status_code == 200, antwort.text
        assert "download=" in antwort.json()["url"]

    def test_ohne_download_bleibt_es_beim_anzeigen(self, api, alice, alice_source):
        """Dieselbe URL benutzt der Betrachter. Haenge hier ein
        ``Content-Disposition`` dran, laedt das Oeffnen einer Quelle im
        Betrachter stattdessen eine Datei herunter."""
        antwort = api.get(
            f"/api/sources/{alice_source['id']}/file", headers=auth(alice)
        )
        assert antwort.status_code == 200, antwort.text
        assert "download=" not in antwort.json()["url"]
