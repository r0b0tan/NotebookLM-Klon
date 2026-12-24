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

from pathlib import Path

import pytest

from .conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"
FRAGE = "Wie lang ist die Kuendigungsfrist?"


@pytest.fixture(autouse=True)
def _verlauf_leeren(service, doris, mallory):
    """Setzt den Zaehlerstand von Doris vor jedem Test auf null.

    Das Kontingent zaehlt ueber alle Notizbuecher eines Nutzers und ueber ein
    Fenster von 24 Stunden. Das Konto ist sitzungsweit, also summierten sich
    die Fragen der Tests - und ob ein Test gruen ist, haenge davon ab, welche
    vorher liefen. Genau das soll ein Test nicht tun.
    """
    for konto in (doris, mallory):
        eigene = service.table("notebooks").select("id").eq("owner_id", konto.id).execute().data
        ids = [zeile["id"] for zeile in eigene or []]
        if ids:
            service.table("messages").delete().in_("notebook_id", ids).execute()
    return None


@pytest.fixture
def grenze(settings):
    """Setzt das Kontingent fuer einen Test herab.

    Ueber ``dependency_overrides`` statt ueber Umgebungsvariablen: Die
    Einstellungen sind zwischengespeichert, ein spaeter gesetzter Wert
    erreichte den Handler nicht mehr.
    """
    from app.config import get_settings
    from app.main import app

    def setzen(anzahl: int) -> None:
        app.dependency_overrides[get_settings] = lambda: settings.model_copy(
            update={"max_questions_per_day": anzahl}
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

        Gezaehlt wird ueber den Nutzer-Client, also ueber RLS. Zaehlte die
        Anwendung ueber den Service-Client, traefe die Grenze alle zusammen -
        ein einzelner Nutzer koennte den Dienst fuer alle abschalten.

        Das Gegenkonto ist bewusst nicht Alice: Ihren Verlauf fuellen andere
        Tests, der Test waere je nach Reihenfolge gruen oder rot.
        """
        grenze(1)
        _fragen(api, doris, doris_notizbuch)
        assert _fragen(api, doris, doris_notizbuch).status_code == 429

        andere = _fragen(api, mallory, mallory_notizbuch)
        assert andere.status_code == 201, andere.text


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
