"""Das Fragenkontingent und die Pruefung der Frage selbst.

Die Grenze stand lange nur in der ``.env.example`` und war damit Deko. Eine
Obergrenze, die niemand durchsetzt, ist keine Obergrenze - und die Kosten
dieser Anwendung entstehen genau hier: je Frage ein Embedding und ein
Modellaufruf.

Entscheidend ist deshalb nicht nur die Statusantwort, sondern *dass kein
Aufruf mehr hinausgeht*. Ein 429, das erst nach dem Embedding kommt, kostet
weiterhin Geld. Die Tests ersetzen die Modellzugaenge darum durch Doubles, die
beim Aufruf scheitern.
"""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from postgrest.exceptions import APIError

from .conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"
FRAGE = "Wie lang ist die Kuendigungsfrist?"


@pytest.fixture
def grenze(settings):
    """Setzt das Kontingent fuer einen Test herab.

    Ueber ``dependency_overrides`` statt ueber Umgebungsvariablen: Die
    Einstellungen sind zwischengespeichert, ein spaeter gesetzter Wert
    erreichte den Handler nicht mehr.
    """
    from app.config import get_settings
    from app.main import app

    def setzen(anzahl: int | None = None, *, uploads: int | None = None) -> None:
        neu = {"max_questions_per_day": anzahl, "max_uploads_per_day": uploads}
        app.dependency_overrides[get_settings] = lambda: settings.model_copy(
            update={name: wert for name, wert in neu.items() if wert is not None}
        )

    yield setzen
    app.dependency_overrides.pop(get_settings, None)


@pytest.fixture
def modellzugang_sprengen(monkeypatch):
    """Macht jeden Modellzugang unbenutzbar - auf Zuruf.

    Damit wird aus "die Antwort ist ein 429" die staerkere Aussage "es ging
    kein bezahlter Aufruf hinaus". Ohne das waere der Test auch gruen, wenn die
    Grenze erst nach dem Embedding greift.

    Bewusst erst auf Zuruf statt beim Aufbau: Die noch erlaubten Fragen davor
    brauchen die Doubles ja. Beim ersten Anlauf sprengte die Fixture auch sie -
    dann gab es keine gezaehlte Frage und die Grenze griff aus dem falschen
    Grund nicht.
    """
    aufrufe: list[str] = []

    def sprengen() -> list[str]:
        def embeddings(_settings):
            aufrufe.append("embeddings")
            raise AssertionError("Trotz erschoepftem Kontingent wurde eingebettet")

        def chat(_settings):
            aufrufe.append("chat")
            raise AssertionError("Trotz erschoepftem Kontingent wurde gefragt")

        monkeypatch.setattr("app.api.chat.get_embeddings", embeddings)
        monkeypatch.setattr("app.api.chat.get_chat_model", chat)
        return aufrufe

    return sprengen


@pytest.fixture
def doris_notizbuch(api, doris) -> str:
    antwort = api.post("/api/notebooks", json={"title": "Kontingent"}, headers=auth(doris))
    assert antwort.status_code == 201, antwort.text
    return antwort.json()["id"]


@pytest.fixture
def doris_quelle(api, doris, doris_notizbuch) -> dict:
    with (FIXTURES / "rag.pdf").open("rb") as handle:
        antwort = api.post(
            f"/api/notebooks/{doris_notizbuch}/sources",
            files={"file": ("handbuch.pdf", handle, "application/pdf")},
            headers=auth(doris),
        )
    assert antwort.status_code == 201, antwort.text
    quelle = antwort.json()

    # Die Antwort auf den Upload traegt noch "pending": Das Einlesen laeuft als
    # Hintergrundaufgabe und ist erst nach dem Ruecklauf fertig.
    stand = api.get(f"/api/sources/{quelle['id']}", headers=auth(doris))
    assert stand.status_code == 200, stand.text
    assert stand.json()["status"] == "ready", stand.text
    return stand.json()


@pytest.fixture
def mallory_notizbuch(api, mallory) -> str:
    antwort = api.post("/api/notebooks", json={"title": "Daneben"}, headers=auth(mallory))
    assert antwort.status_code == 201, antwort.text
    return antwort.json()["id"]


@pytest.fixture
def mallory_quelle(api, mallory, mallory_notizbuch) -> dict:
    with (FIXTURES / "rag.pdf").open("rb") as handle:
        antwort = api.post(
            f"/api/notebooks/{mallory_notizbuch}/sources",
            files={"file": ("handbuch.pdf", handle, "application/pdf")},
            headers=auth(mallory),
        )
    assert antwort.status_code == 201, antwort.text
    stand = api.get(f"/api/sources/{antwort.json()['id']}", headers=auth(mallory))
    assert stand.json()["status"] == "ready", stand.text
    return stand.json()


def _fragen(api, konto, notizbuch: str, text: str = FRAGE):
    return api.post(
        f"/api/notebooks/{notizbuch}/messages",
        json={"content": text},
        headers=auth(konto),
    )


def _hochladen(api, konto, notizbuch: str, name: str = "rag.pdf"):
    return api.post(
        f"/api/notebooks/{notizbuch}/sources",
        files={"file": (name, (FIXTURES / name).read_bytes(), "application/pdf")},
        headers=auth(konto),
    )


def _gebucht(service, konto) -> list[str]:
    zeilen = service.table("verbrauch").select("art").eq("user_id", konto.id).execute().data
    return [zeile["art"] for zeile in zeilen]


class TestKontingent:
    def test_unter_der_grenze_wird_geantwortet(
        self, api, doris, doris_notizbuch, doris_quelle, grenze
    ):
        grenze(5)
        antwort = _fragen(api, doris, doris_notizbuch)
        assert antwort.status_code == 201, antwort.text

    def test_ueber_der_grenze_wird_abgewiesen(
        self, api, doris, doris_notizbuch, doris_quelle, grenze
    ):
        """Zwei Fragen sind erlaubt, die dritte nicht mehr."""
        grenze(2)
        assert _fragen(api, doris, doris_notizbuch).status_code == 201
        assert _fragen(api, doris, doris_notizbuch).status_code == 201

        dritte = _fragen(api, doris, doris_notizbuch)
        assert dritte.status_code == 429, dritte.text
        detail = dritte.json()["detail"]
        assert detail["code"] == "question_limit_reached"
        assert detail["limit"] == 2

    def test_nach_der_grenze_geht_kein_modellaufruf_mehr_hinaus(
        self, api, doris, doris_notizbuch, doris_quelle, grenze, modellzugang_sprengen
    ):
        """Der eigentliche Zweck der Grenze: keine Kosten mehr.

        Ein 429, das erst nach dem Einbetten kommt, kostet weiterhin Geld. Hier
        wird deshalb nicht nur der Status geprueft, sondern dass die
        Modellzugaenge gar nicht erst angefasst werden.
        """
        grenze(1)
        erlaubt = _fragen(api, doris, doris_notizbuch)
        assert erlaubt.status_code == 201, erlaubt.text

        aufrufe = modellzugang_sprengen()
        abgewiesen = _fragen(api, doris, doris_notizbuch)

        assert abgewiesen.status_code == 429, abgewiesen.text
        assert aufrufe == []

    def test_die_antwort_sagt_wann_es_weitergeht(
        self, api, doris, doris_notizbuch, doris_quelle, grenze
    ):
        grenze(1)
        _fragen(api, doris, doris_notizbuch)
        abgewiesen = _fragen(api, doris, doris_notizbuch)

        assert abgewiesen.status_code == 429
        wartezeit = int(abgewiesen.headers["Retry-After"])
        # Gleitendes Fenster von 24 Stunden: Die aelteste Frage faellt
        # fruehestens in knapp 24 Stunden heraus, spaetestens in genau 24.
        assert 0 < wartezeit <= 24 * 3600

    def test_abgewiesene_fragen_landen_nicht_im_verlauf(
        self, api, doris, doris_notizbuch, doris_quelle, grenze
    ):
        """Sonst fuellte eine abgewiesene Frage das Kontingent weiter auf."""
        grenze(1)
        _fragen(api, doris, doris_notizbuch)
        vorher = api.get(f"/api/notebooks/{doris_notizbuch}/messages", headers=auth(doris)).json()

        assert _fragen(api, doris, doris_notizbuch).status_code == 429

        nachher = api.get(f"/api/notebooks/{doris_notizbuch}/messages", headers=auth(doris)).json()
        assert len(nachher) == len(vorher)

    def test_das_kontingent_gilt_je_nutzer(
        self,
        api,
        doris,
        doris_notizbuch,
        doris_quelle,
        mallory,
        mallory_notizbuch,
        mallory_quelle,
        grenze,
    ):
        """Abgrenzung nach oben: Ein erschoepftes Kontingent sperrt nur einen.

        Traefe die Grenze alle zusammen, koennte ein einzelner Nutzer den Dienst
        fuer alle abschalten.

        Das Gegenkonto ist bewusst nicht Alice: Ihren Verlauf fuellen andere
        Tests, der Test waere je nach Reihenfolge gruen oder rot.
        """
        grenze(1)
        _fragen(api, doris, doris_notizbuch)
        assert _fragen(api, doris, doris_notizbuch).status_code == 429

        andere = _fragen(api, mallory, mallory_notizbuch)
        assert andere.status_code == 201, andere.text


    def test_ein_geloeschtes_notizbuch_gibt_nichts_zurueck(
        self, api, doris, doris_notizbuch, doris_quelle, grenze
    ):
        """Der Zaehler las frueher den Verlauf, und der verschwindet mit dem
        Notizbuch. Wer loeschte und neu anlegte, fragte ohne Ende (F-64)."""
        grenze(1)
        assert _fragen(api, doris, doris_notizbuch).status_code == 201
        geloescht = api.delete(f"/api/notebooks/{doris_notizbuch}", headers=auth(doris))
        assert geloescht.status_code == 204, geloescht.text

        neues = api.post("/api/notebooks", json={"title": "Neu"}, headers=auth(doris)).json()["id"]
        assert _hochladen(api, doris, neues).status_code == 201
        assert _fragen(api, doris, neues).status_code == 429

    def test_gleichzeitige_fragen_kommen_nicht_an_der_grenze_vorbei(
        self, api, doris, doris_notizbuch, doris_quelle, grenze, monkeypatch
    ):
        """Gezaehlt wurde frueher vor dem Modell und gespeichert danach. Was
        dazwischen ankam, sah den alten Stand (F-64)."""
        from app.api import chat

        echt = chat.get_chat_model

        def langsam(settings):
            time.sleep(1)
            return echt(settings)

        monkeypatch.setattr(chat, "get_chat_model", langsam)
        grenze(3)
        with ThreadPoolExecutor(max_workers=10) as gleichzeitig:
            antworten = list(
                gleichzeitig.map(lambda _: _fragen(api, doris, doris_notizbuch), range(10))
            )
        assert sorted(a.status_code for a in antworten) == [201] * 3 + [429] * 7

    def test_eine_gescheiterte_frage_zaehlt_mit(
        self, api, doris, doris_notizbuch, doris_quelle, grenze, monkeypatch
    ):
        """Bezahlt ist sie womoeglich trotzdem, etwa wenn erst der zweite Aufruf
        scheitert."""

        def kaputt(_settings):
            raise RuntimeError("Anbieter nicht erreichbar")

        grenze(1)
        with monkeypatch.context() as m:
            m.setattr("app.api.chat.get_chat_model", kaputt)
            assert _fragen(api, doris, doris_notizbuch).status_code == 502
        assert _fragen(api, doris, doris_notizbuch).status_code == 429

    def test_eine_frage_ohne_quelle_zaehlt_nicht(
        self, api, doris, doris_notizbuch, grenze, service
    ):
        """Sie erreicht kein Modell."""
        grenze(1)
        assert _fragen(api, doris, doris_notizbuch).status_code == 409
        assert _gebucht(service, doris) == []

    def test_nach_einem_tag_wird_wieder_eine_frei(
        self, api, doris, doris_notizbuch, doris_quelle, grenze, service
    ):
        grenze(1)
        assert _fragen(api, doris, doris_notizbuch).status_code == 201
        assert _fragen(api, doris, doris_notizbuch).status_code == 429

        gestern = (datetime.now(UTC) - timedelta(days=1, minutes=1)).isoformat()
        service.table("verbrauch").update({"am": gestern}).eq("user_id", doris.id).eq(
            "art", "frage"
        ).execute()
        assert _fragen(api, doris, doris_notizbuch).status_code == 201


class TestUploads:
    def test_ueber_der_grenze_wird_nichts_mehr_angenommen(
        self, api, doris, doris_notizbuch, grenze, service
    ):
        grenze(uploads=2)
        for name in ("rag.pdf", "simple.pdf"):
            assert _hochladen(api, doris, doris_notizbuch, name).status_code == 201

        dritter = _hochladen(api, doris, doris_notizbuch, "multipage.pdf")
        assert dritter.status_code == 429, dritter.text
        assert dritter.json()["detail"]["code"] == "upload_limit_reached"
        assert dritter.json()["detail"]["limit"] == 2
        assert 0 < int(dritter.headers["Retry-After"]) <= 24 * 3600

        quellen = api.get(f"/api/notebooks/{doris_notizbuch}/sources", headers=auth(doris)).json()
        assert len(quellen) == 2
        dateien = service.storage.from_("sources").list(f"{doris.id}/{doris_notizbuch}")
        assert len(dateien) == 2, "Der abgewiesene Upload liegt trotzdem im Storage"

    def test_loeschen_gibt_nichts_zurueck(self, api, doris, doris_notizbuch, grenze):
        grenze(uploads=1)
        quelle = _hochladen(api, doris, doris_notizbuch).json()["id"]
        assert api.delete(f"/api/sources/{quelle}", headers=auth(doris)).status_code == 204
        assert _hochladen(api, doris, doris_notizbuch).status_code == 429

    def test_was_nicht_angenommen_wird_zaehlt_nicht(
        self, api, doris, doris_notizbuch, grenze, service
    ):
        grenze(uploads=5)
        assert _hochladen(api, doris, doris_notizbuch).status_code == 201
        assert _hochladen(api, doris, doris_notizbuch).status_code == 409  # Dublette
        kein_pdf = api.post(
            f"/api/notebooks/{doris_notizbuch}/sources",
            files={"file": ("bild.pdf", b"kein PDF", "application/pdf")},
            headers=auth(doris),
        )
        assert kein_pdf.status_code == 415
        assert _gebucht(service, doris) == ["upload"]

    def test_erneutes_verarbeiten_zaehlt_wie_ein_upload(
        self, api, doris, doris_notizbuch, grenze, service
    ):
        """Es bettet dasselbe Dokument noch einmal ein und kostet dasselbe."""
        grenze(uploads=2)
        quelle = _hochladen(api, doris, doris_notizbuch).json()["id"]

        def scheitern_lassen():
            service.table("sources").update(
                {"status": "failed", "error_code": "embedding_failed"}
            ).eq("id", quelle).execute()

        scheitern_lassen()
        erneut = api.post(f"/api/sources/{quelle}/reingest", headers=auth(doris))
        assert erneut.status_code < 300, erneut.text

        scheitern_lassen()
        assert api.post(f"/api/sources/{quelle}/reingest", headers=auth(doris)).status_code == 429
        stand = api.get(f"/api/sources/{quelle}", headers=auth(doris)).json()
        assert stand["status"] == "failed", "Die Quelle haengt jetzt in der Warteschlange"

    def test_fragen_und_uploads_zaehlen_getrennt(
        self, api, doris, doris_notizbuch, doris_quelle, grenze
    ):
        grenze(1, uploads=1)
        assert _hochladen(api, doris, doris_notizbuch, "simple.pdf").status_code == 429
        assert _fragen(api, doris, doris_notizbuch).status_code == 201


class TestVerbrauchstabelle:
    """Wer seinen Zaehler selbst aendern kann, hat keine Grenze."""

    def test_nutzer_kommen_nicht_an_ihren_verbrauch(self, settings, doris, service):
        from app.db import user_client

        service.table("verbrauch").insert({"user_id": doris.id, "art": "frage"}).execute()
        client = user_client(settings, doris.token)
        for zugriff in (
            client.table("verbrauch").select("id"),
            client.table("verbrauch").delete().eq("user_id", doris.id),
            client.table("verbrauch").insert({"user_id": doris.id, "art": "frage"}),
            client.rpc(
                "verbrauch_buchen", {"p_user_id": doris.id, "p_art": "frage", "p_grenze": 1}
            ),
        ):
            with pytest.raises(APIError) as abgewiesen:
                zugriff.execute()
            assert abgewiesen.value.code == "42501", abgewiesen.value
        assert _gebucht(service, doris) == ["frage"]


class TestFragePruefen:
    def test_nur_leerzeichen_ist_eine_leere_frage(self, api, doris, doris_notizbuch, doris_quelle):
        """Der Fall, der vorher "Die Frage ist zu lang" meldete."""
        antwort = _fragen(api, doris, doris_notizbuch, "   ")
        assert antwort.status_code == 422, antwort.text
        detail = antwort.json()["detail"]
        assert detail["code"] == "question_empty"
        assert "lang" not in detail["message"]

    @pytest.mark.parametrize("eingabe", ["\t\t", "\n", " \u00a0 ", ""])
    def test_weitere_leere_eingaben(self, api, doris, doris_notizbuch, doris_quelle, eingabe):
        antwort = _fragen(api, doris, doris_notizbuch, eingabe)
        assert antwort.status_code == 422, f"{eingabe!r}: {antwort.text}"

    def test_zu_lange_frage_sagt_das_auch(self, api, doris, doris_notizbuch, doris_quelle):
        from app.rag.answer import MAX_QUESTION_CHARS

        antwort = _fragen(api, doris, doris_notizbuch, "a" * (MAX_QUESTION_CHARS + 1))
        assert antwort.status_code == 422, antwort.text
        detail = antwort.json()["detail"]
        assert detail["code"] == "question_too_long"
        assert detail["limit"] == MAX_QUESTION_CHARS

    def test_eine_frage_an_der_grenze_geht_durch(self, api, doris, doris_notizbuch, doris_quelle):
        """Abgrenzung nach unten: Die Grenze selbst ist noch erlaubt."""
        from app.rag.answer import MAX_QUESTION_CHARS

        antwort = _fragen(api, doris, doris_notizbuch, "a" * MAX_QUESTION_CHARS)
        assert antwort.status_code == 201, antwort.text
