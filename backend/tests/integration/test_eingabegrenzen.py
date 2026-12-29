"""Was an den Raendern der Eingabefelder passiert.

Anlass war ein gemessener 500: Ein Titel aus fuenf Leerzeichen bestand die
Pruefung der API (``min_length=1`` auf der Rohlaenge) und fiel durch die
Pruefung der Tabelle (``length(btrim(title))``). Der Nutzer las "Unerwarteter
Fehler" statt "Bitte einen Titel eingeben". Siehe F-38.

Der Fehler selbst ist klein. Die Klasse ist es nicht: Ueberall, wo die API
eine andere Groesse prueft als die Datenbank, lehnt die Datenbank ab, was die
API durchgewunken hat -- und das ist immer ein 500, nie eine Meldung. Diese
Datei geht deshalb jedes Feld durch, das in die Datenbank geht, und sichert
zuerst das Gemeinsame zu: **kein Statuscode 500, bei keiner Eingabe.**

Die Frage (`content`) fehlt hier mit Absicht -- sie ist in
`test_kontingent.py::TestFragePruefen` bereits abgedeckt, einschliesslich des
geschuetzten Leerzeichens.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from .conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"

#: Eingaben, die eine gueltige Zeichenkette sind und nach dem Trimmen leer.
#: ``\u00a0`` ist ein geschuetztes Leerzeichen: Python zaehlt es zu den
#: Leerzeichen, viele Tastaturlayouts erzeugen es beim Einfuegen aus Office.
LEER_NACH_TRIM = ["   ", "\t\t", "\n", " \u00a0 "]


def _anlegen(api, account, titel: str):
    return api.post("/api/notebooks", json={"title": titel}, headers=auth(account))


def _umbenennen(api, account, notebook_id: str, titel: str):
    return api.patch(
        f"/api/notebooks/{notebook_id}", json={"title": titel}, headers=auth(account)
    )


class TestTitelBeimAnlegen:
    @pytest.mark.parametrize("eingabe", LEER_NACH_TRIM)
    def test_leerraum_ist_ein_leerer_titel(self, api, alice, eingabe):
        """Der Fall, der vorher einen 500 erzeugte."""
        antwort = _anlegen(api, alice, eingabe)
        assert antwort.status_code == 422, f"{eingabe!r}: {antwort.text}"
        detail = antwort.json()["detail"]
        assert detail["code"] == "title_empty"
        # Nach oben abgegrenzt: nicht irgendeine Absage, sondern die richtige.
        # "Der Titel ist zu lang" waere hier eine bemerkenswerte Diagnose.
        assert "lang" not in detail["message"]

    def test_der_voellig_leere_titel_auch(self, api, alice):
        """Anderer Weg, gleiche Erwartung.

        Den leeren String faengt Pydantic selbst ab (``min_length=1``), mit
        seinem eigenen Fehlerformat. Zugesichert wird hier nur, was zaehlt:
        Es ist eine Absage und kein Serverfehler.
        """
        antwort = _anlegen(api, alice, "")
        assert antwort.status_code == 422, antwort.text

    def test_zu_langer_titel_sagt_das_auch(self, api, alice):
        from app.api.notebooks import MAX_TITLE_CHARS

        antwort = _anlegen(api, alice, "a" * (MAX_TITLE_CHARS + 1))
        assert antwort.status_code == 422, antwort.text
        detail = antwort.json()["detail"]
        assert detail["code"] == "title_too_long"
        assert detail["limit"] == MAX_TITLE_CHARS

    def test_ein_titel_an_der_grenze_geht_durch(self, api, alice):
        """Abgrenzung nach unten: Die Grenze selbst ist noch erlaubt.

        Ohne diesen Fall waere die Sperre auch dann zugesichert, wenn sie
        jeden Titel ablehnte.
        """
        from app.api.notebooks import MAX_TITLE_CHARS

        antwort = _anlegen(api, alice, "a" * MAX_TITLE_CHARS)
        assert antwort.status_code == 201, antwort.text
        assert len(antwort.json()["title"]) == MAX_TITLE_CHARS

    def test_leerraum_aussen_herum_wird_entfernt(self, api, alice):
        antwort = _anlegen(api, alice, "   Vertraege 2026   ")
        assert antwort.status_code == 201, antwort.text
        assert antwort.json()["title"] == "Vertraege 2026"

    def test_die_grenze_gilt_nach_dem_trimmen(self, api, alice):
        """200 Zeichen mit Leerraum drumherum sind 200 Zeichen, nicht 206.

        Sonst haengt die Obergrenze davon ab, wie viele Leerzeichen jemand
        beim Einfuegen mitgenommen hat.
        """
        from app.api.notebooks import MAX_TITLE_CHARS

        antwort = _anlegen(api, alice, "   " + "a" * MAX_TITLE_CHARS + "   ")
        assert antwort.status_code == 201, antwort.text
        assert len(antwort.json()["title"]) == MAX_TITLE_CHARS


class TestTitelBeimUmbenennen:
    """Dieselben Grenzen, zweiter Weg.

    `PATCH` schrieb den Titel frueher mit einem eigenen `.strip()` -- also
    getrimmt, aber ungeprueft. Ein Titel aus Leerzeichen wurde damit zum
    leeren String und lief in denselben Verstoss gegen die Tabellenpruefung.
    """

    @pytest.mark.parametrize("eingabe", LEER_NACH_TRIM)
    def test_leerraum_wird_abgewiesen(self, api, alice, alice_notebook, eingabe):
        antwort = _umbenennen(api, alice, alice_notebook, eingabe)
        assert antwort.status_code == 422, f"{eingabe!r}: {antwort.text}"
        assert antwort.json()["detail"]["code"] == "title_empty"

    def test_und_der_alte_titel_steht_noch(self, api, alice, alice_notebook):
        """Eine abgewiesene Umbenennung darf nichts veraendert haben."""
        vorher = api.get(f"/api/notebooks/{alice_notebook}", headers=auth(alice)).json()
        _umbenennen(api, alice, alice_notebook, "   ")
        nachher = api.get(f"/api/notebooks/{alice_notebook}", headers=auth(alice)).json()
        assert nachher["title"] == vorher["title"]

    def test_zu_langer_titel_wird_abgewiesen(self, api, alice, alice_notebook):
        from app.api.notebooks import MAX_TITLE_CHARS

        antwort = _umbenennen(api, alice, alice_notebook, "a" * (MAX_TITLE_CHARS + 1))
        assert antwort.status_code == 422, antwort.text
        assert antwort.json()["detail"]["code"] == "title_too_long"

    def test_ein_gueltiger_neuer_titel_geht_durch(self, api, alice, alice_notebook):
        antwort = _umbenennen(api, alice, alice_notebook, "  Neuer Titel  ")
        assert antwort.status_code == 200, antwort.text
        assert antwort.json()["title"] == "Neuer Titel"


class TestDateiname:
    """Der Dateiname geht ebenfalls in die Tabelle, mit eigener Pruefung dort.

    ``check (length(btrim(filename)) between 1 and 300)``. Der Handler kuerzt
    auf 300 Zeichen, bevor er schreibt -- deshalb kann die Pruefung hier gar
    nicht erst anschlagen. Zugesichert wird genau das, denn ohne die Kuerzung
    waere es derselbe 500 wie beim Titel.
    """

    def test_ein_sehr_langer_name_wird_gekuerzt_statt_abgelehnt(
        self, api, alice, alice_notebook
    ):
        with (FIXTURES / "simple.pdf").open("rb") as handle:
            antwort = api.post(
                f"/api/notebooks/{alice_notebook}/sources",
                files={"file": ("x" * 400 + ".pdf", handle, "application/pdf")},
                headers=auth(alice),
            )
        assert antwort.status_code == 201, antwort.text
        assert len(antwort.json()["filename"]) <= 300
