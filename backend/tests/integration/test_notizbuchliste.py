"""Was die Uebersicht aus der Liste der Notizbuecher liest.

Die Karte der Uebersicht zeigt je Notizbuch die Zahl der PDFs, die ersten
Dateinamen und wann zuletzt gefragt wurde. Nichts davon stand frueher in
``GET /api/notebooks``; die Oberflaeche haette es je Notizbuch nachladen
muessen.

Zugesichert wird hier deshalb zweierlei: dass die Angaben **stimmen**, und
dass sie **ohne N+1-Abfragen** zustande kommen. Der zweite Teil ist der
eigentliche Grund fuer diese Datei -- eine Liste, die je Zeile eine weitere
Abfrage stellt, ist nicht langsam genug, um in der Entwicklung aufzufallen,
und bei zwanzig Notizbuechern teuer genug, um im Betrieb zu stoeren.
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest

from .conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"


def _liste(api, account) -> list[dict]:
    antwort = api.get("/api/notebooks", headers=auth(account))
    assert antwort.status_code == 200, antwort.text
    return antwort.json()


def _eintrag(api, account, notebook_id: str) -> dict:
    treffer = [n for n in _liste(api, account) if n["id"] == notebook_id]
    assert treffer, f"Notizbuch {notebook_id} fehlt in der Liste"
    return treffer[0]


def _anlegen(api, account, titel: str) -> str:
    antwort = api.post("/api/notebooks", json={"title": titel}, headers=auth(account))
    assert antwort.status_code == 201, antwort.text
    return antwort.json()["id"]


def _hochladen(api, account, notebook_id: str, name: str, pdf: str) -> dict:
    """Laedt eine Fixture unter einem gewaehlten Namen hoch.

    Die Datei ist ein eigener Parameter, weil die Dublettensperre (E-32) am
    Inhalt haengt, nicht am Namen: Zweimal dieselbe PDF unter zwei Namen
    endet in einem 409, nicht in zwei Quellen.
    """
    with (FIXTURES / pdf).open("rb") as handle:
        antwort = api.post(
            f"/api/notebooks/{notebook_id}/sources",
            files={"file": (name, handle, "application/pdf")},
            headers=auth(account),
        )
    assert antwort.status_code == 201, antwort.text
    return antwort.json()


class TestAngabenDerKarte:
    def test_ein_leeres_notizbuch_meldet_null_und_nichts(
        self, api, alice, alice_notebook
    ):
        """Abgrenzung nach unten: keine Quelle, keine Frage, keine Fantasie."""
        eintrag = _eintrag(api, alice, alice_notebook)
        assert eintrag["source_count"] == 0
        assert eintrag["source_preview"] == []
        assert eintrag["last_question_at"] is None

    def test_quellen_stehen_in_der_reihenfolge_des_hochladens(
        self, api, alice, alice_notebook
    ):
        """Die Reihenfolge traegt die Quellenfarbe.

        Die Oberflaeche vergibt ``--src-1`` bis ``--src-5`` nach der Position
        in dieser Liste. Kaeme sie anders herum, truege dieselbe PDF in der
        Uebersicht eine andere Farbe als in der Notizbuch-Ansicht.
        """
        _hochladen(api, alice, alice_notebook, "zuerst.pdf", "simple.pdf")
        _hochladen(api, alice, alice_notebook, "danach.pdf", "multipage.pdf")

        eintrag = _eintrag(api, alice, alice_notebook)
        assert eintrag["source_count"] == 2
        assert [q["filename"] for q in eintrag["source_preview"]] == [
            "zuerst.pdf",
            "danach.pdf",
        ]

    def test_der_status_steht_an_der_quelle(self, api, alice, alice_notebook):
        """Ohne ihn kann die Karte keine Farbe vergeben.

        Eine Quellenfarbe bekommt eine PDF erst, wenn sie bereit ist. Fehlte
        der Status, truege eine noch laufende Verarbeitung eine Farbe und
        zaehlte zum Spektrum-Streifen.
        """
        _hochladen(api, alice, alice_notebook, "vertrag.pdf", "simple.pdf")
        eintrag = _eintrag(api, alice, alice_notebook)
        assert eintrag["source_preview"][0]["status"] in {
            "pending",
            "processing",
            "ready",
            "failed",
        }

    def test_zuletzt_gefragt_meint_die_frage_nicht_die_antwort(
        self, api, alice, alice_notebook, alice_rag_source
    ):
        """Die Antwort ist juenger als die Frage -- gezeigt wird die Frage.

        Beide liegen in derselben Tabelle und entstehen im selben Vorgang,
        die Antwort also Sekundenbruchteile spaeter. Wer nicht nach der Rolle
        filtert, beschriftet die Karte mit "Zuletzt gefragt" und zeigt den
        Zeitpunkt der Antwort.
        """
        antwort = api.post(
            f"/api/notebooks/{alice_notebook}/messages",
            json={"content": "Worum geht es in diesem Handbuch?"},
            headers=auth(alice),
        )
        assert antwort.status_code == 201, antwort.text

        verlauf = api.get(
            f"/api/notebooks/{alice_notebook}/messages", headers=auth(alice)
        ).json()
        fragen = [m for m in verlauf if m["role"] == "user"]
        antworten = [m for m in verlauf if m["role"] == "assistant"]
        assert fragen and antworten, "Der Verlauf traegt den Test nicht"

        gemeldet = _eintrag(api, alice, alice_notebook)["last_question_at"]
        assert gemeldet is not None
        # Nach unten: es ist die juengste Frage.
        assert gemeldet == max(m["created_at"] for m in fragen)
        # Nach oben: es ist *nicht* die Antwort. Ohne diese Zeile waere der
        # Test auch mit einem ungefilterten max(created_at) gruen.
        assert gemeldet not in {m["created_at"] for m in antworten}


class TestVorschauIstBegrenzt:
    """Ein Notizbuch mit vielen PDFs darf die Liste nicht aufblaehen.

    Die Quellen werden hier direkt in die Tabelle geschrieben statt
    hochgeladen: Geprueft wird das Lesen der Liste, nicht das Einlesen von
    PDFs, und zwoelf echte Uploads kosteten Minuten fuer eine Aussage ueber
    eine Obergrenze.
    """

    @pytest.fixture
    def notizbuch_mit_zwoelf_quellen(self, api, alice, service) -> tuple[str, int]:
        from app.api.notebooks import SOURCE_PREVIEW_LIMIT

        angelegt = api.post(
            "/api/notebooks", json={"title": "Viele PDFs"}, headers=auth(alice)
        )
        assert angelegt.status_code == 201, angelegt.text
        notebook_id = angelegt.json()["id"]

        anzahl = SOURCE_PREVIEW_LIMIT + 7
        service.table("sources").insert(
            [
                {
                    "notebook_id": notebook_id,
                    "filename": f"datei-{i:02d}.pdf",
                    "storage_path": f"{notebook_id}/{uuid.uuid4()}.pdf",
                    "status": "ready",
                }
                for i in range(anzahl)
            ]
        ).execute()
        return notebook_id, anzahl

    def test_die_vorschau_endet_bei_der_grenze(
        self, api, alice, notizbuch_mit_zwoelf_quellen
    ):
        from app.api.notebooks import SOURCE_PREVIEW_LIMIT

        notebook_id, _ = notizbuch_mit_zwoelf_quellen
        eintrag = _eintrag(api, alice, notebook_id)
        assert len(eintrag["source_preview"]) == SOURCE_PREVIEW_LIMIT

    def test_die_anzahl_zaehlt_trotzdem_alle(
        self, api, alice, notizbuch_mit_zwoelf_quellen
    ):
        """Der Fall, der die Karte sonst anluege.

        ``source_count`` kommt aus einer Aggregatfunktion, die Vorschau aus
        derselben eingebetteten Ressource mit einer Grenze. Teilten sich
        beide die Grenze, stuende auf der Karte "5 PDFs" statt "12 PDFs".
        """
        notebook_id, anzahl = notizbuch_mit_zwoelf_quellen
        assert _eintrag(api, alice, notebook_id)["source_count"] == anzahl


class TestKeineAbfrageJeZeile:
    """Die Zahl der Datenbankabfragen haengt nicht an der Zahl der Zeilen.

    Das ist die Zusicherung, um die es hier eigentlich geht. Sie laesst sich
    nicht an der Antwort ablesen -- eine Liste mit N+1 Abfragen liefert
    denselben JSON-Text wie eine mit einer. Gezaehlt werden deshalb die
    ausgehenden Aufrufe an PostgREST.

    Gemessen wird eine *Differenz*, nicht eine feste Zahl: Wie viele Aufrufe
    eine Liste braucht, darf sich aendern; dass drei weitere Notizbuecher
    keinen einzigen zusaetzlichen kosten, nicht.
    """

    @staticmethod
    def _zaehler(monkeypatch, basis_url: str) -> list[str]:
        import httpx

        gesehen: list[str] = []
        original = httpx.Client.send

        def mitzaehlen(self, request, **kwargs):
            if str(request.url).startswith(f"{basis_url}/rest/v1/"):
                gesehen.append(f"{request.method} {request.url}")
            return original(self, request, **kwargs)

        monkeypatch.setattr(httpx.Client, "send", mitzaehlen)
        return gesehen

    def test_drei_weitere_notizbuecher_kosten_keine_weitere_abfrage(
        self, api, alice, settings, monkeypatch
    ):
        # Erst eine Grundlinie herstellen, dann messen: Ohne ein eigenes
        # Notizbuch haengt dieser Test daran, was vorherige Tests fuer dieses
        # Konto angelegt haben -- einmal allein ausgefuehrt waere er dann aus
        # dem falschen Grund rot.
        _anlegen(api, alice, "Grundlinie")

        gesehen = self._zaehler(monkeypatch, settings.supabase_url)

        _liste(api, alice)
        vorher = len(gesehen)
        # Faellt der Zaehler aus -- etwa weil der Client seinen Transport
        # wechselt --, misst dieser Test nichts mehr und waere trotzdem
        # gruen. Deshalb zuerst: er hat ueberhaupt etwas gesehen.
        assert vorher > 0, (
            "Es wurde kein PostgREST-Aufruf mitgezaehlt. Dann prueft dieser "
            "Test nicht die Zahl der Abfragen, sondern nichts."
        )

        for i in range(3):
            _anlegen(api, alice, f"Zusatz {i}")

        gesehen.clear()
        liste = _liste(api, alice)
        nachher = len(gesehen)

        assert len(liste) >= 4, "Die Liste traegt den Test nicht"
        assert nachher == vorher, (
            f"Die Liste brauchte vorher {vorher}, bei {len(liste)} "
            f"Notizbuechern aber {nachher} Abfragen:\n"
            + "\n".join(gesehen)
        )


class TestFremdeAngabenBleibenFremd:
    """Die eingebetteten Angaben sind ein neuer Lesepfad auf fremde Tabellen.

    Vorher las die Liste nur ``notebooks``. Jetzt liest sie ueber die
    Einbettung auch ``sources`` und ``messages`` -- und damit greift fuer
    diese beiden Tabellen eine Policy, die auf diesem Weg vorher nie
    gebraucht wurde. Dass sie greift, wird nicht angenommen, sondern
    geprueft: Der Dateiname einer fremden PDF waere ein Datenleck, auch ohne
    die Datei selbst.
    """

    def test_ein_fremdes_konto_sieht_weder_notizbuch_noch_dateinamen(
        self, api, alice, mallory, alice_notebook
    ):
        _hochladen(api, alice, alice_notebook, "geheim.pdf", "simple.pdf")

        # Nach unten: Alice sieht ihre eigene Quelle.
        eigen = _eintrag(api, alice, alice_notebook)
        assert [q["filename"] for q in eigen["source_preview"]] == ["geheim.pdf"]

        # Nach oben: Mallory sieht das Notizbuch gar nicht -- und nirgends in
        # ihrer Liste den Dateinamen.
        fremd = _liste(api, mallory)
        assert all(n["id"] != alice_notebook for n in fremd)
        namen = [q["filename"] for n in fremd for q in n["source_preview"]]
        assert "geheim.pdf" not in namen
