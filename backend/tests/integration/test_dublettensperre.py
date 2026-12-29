"""Dieselbe Datei soll nicht zweimal im selben Notizbuch landen.

Vor dieser Sperre war jeder Upload zwangslaeufig neu: `storage_path` traegt
eine frische UUID und ist damit zwar `unique`, aber auf einem Wert, der nie
kollidieren kann. Zweimal dasselbe PDF bedeutete doppelte Chunks, doppelte
Treffer und eine Antwort, die dieselbe Textstelle aus zwei scheinbar
verschiedenen Quellen belegt.

Zwei Dinge werden hier getrennt geprueft, weil sie verschiedene Zusagen sind:

* Die **Datenbank** setzt die Sperre durch -- ein Unique-Index auf
  ``(notebook_id, content_hash)``.
* Die **Vorabpruefung** im Handler spart den Upload und macht die Meldung
  freundlich. Sie ist kein Schutz: Bei einem Doppelklick laufen beide
  Anfragen durch sie hindurch, bevor eine von ihnen geschrieben hat (F-33).

Nur den ersten Punkt zu pruefen genuegt nicht -- der Index allein liesse jeden
Test gruen, auch wenn jedes grosse PDF sinnlos durch den Storage wandert.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from .conftest import auth

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"


def _hochladen(api, account, notebook_id: str, datei: Path, name: str):
    with datei.open("rb") as handle:
        return api.post(
            f"/api/notebooks/{notebook_id}/sources",
            files={"file": (name, handle, "application/pdf")},
            headers=auth(account),
        )


def _quellen(api, account, notebook_id: str) -> list[dict]:
    antwort = api.get(f"/api/notebooks/{notebook_id}/sources", headers=auth(account))
    assert antwort.status_code == 200, antwort.text
    return antwort.json()


def _storage_objekte(service, settings, account, notebook_id: str) -> list[str]:
    """Die Dateien, die im Storage unter diesem Notizbuch liegen."""
    eintraege = service.storage.from_(settings.supabase_storage_bucket).list(
        f"{account.id}/{notebook_id}"
    )
    return [eintrag["name"] for eintrag in eintraege]


class TestDieselbeDateiZweimal:
    def test_der_zweite_upload_wird_abgewiesen(self, api, alice, alice_notebook):
        erster = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert erster.status_code == 201, erster.text

        zweiter = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert zweiter.status_code == 409, zweiter.text
        assert zweiter.json()["detail"]["code"] == "duplicate_source"

    def test_und_es_bleibt_bei_einer_quelle(self, api, alice, alice_notebook):
        """Die eigentliche Zusage.

        Der Statuscode allein genuegt nicht: Ein 409 waere auch dann zu sehen,
        wenn die Zeile trotzdem geschrieben wuerde. Gezaehlt wird deshalb, was
        am Ende im Notizbuch steht.
        """
        _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag-kopie.pdf")

        quellen = _quellen(api, alice, alice_notebook)
        assert len(quellen) == 1, [q["filename"] for q in quellen]
        assert quellen[0]["filename"] == "vertrag.pdf"

    def test_ein_anderer_dateiname_hilft_nicht(self, api, alice, alice_notebook):
        """Erkannt werden die Bytes, nicht der Name.

        `bericht.pdf` und `bericht (1).pdf` sind derselbe Download. Haenge die
        Sperre am Namen, waere sie mit einem Klick auf "Umbenennen" ausgehebelt.
        """
        _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "bericht.pdf")
        zweiter = _hochladen(
            api, alice, alice_notebook, FIXTURES / "simple.pdf", "bericht (1).pdf"
        )
        assert zweiter.status_code == 409, zweiter.text

    def test_die_meldung_nennt_die_vorhandene_quelle(self, api, alice, alice_notebook):
        """Ohne den Namen sucht der Nutzer eine zweite Zeile, die es nicht gibt."""
        _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "jahresbericht.pdf")
        zweiter = _hochladen(
            api, alice, alice_notebook, FIXTURES / "simple.pdf", "jahresbericht.pdf"
        )

        detail = zweiter.json()["detail"]
        assert "jahresbericht.pdf" in detail["message"], detail["message"]
        assert detail["existing_source_id"] == _quellen(api, alice, alice_notebook)[0]["id"]


class TestWasErlaubtBleibt:
    def test_dieselbe_datei_in_einem_anderen_notizbuch(self, api, alice, alice_notebook):
        """Die Grenze ist das Notizbuch, nicht das Konto.

        Dasselbe PDF in zwei Recherchen ist gewollt. Waere die Sperre
        kontoweit, naehme sie dem Nutzer diese Moeglichkeit -- und wuerfe die
        Frage auf, was beim Loeschen des einen Notizbuchs mit der geteilten
        Datei geschieht.
        """
        erster = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert erster.status_code == 201, erster.text

        zweites = api.post(
            "/api/notebooks", json={"title": "Zweite Recherche"}, headers=auth(alice)
        )
        assert zweites.status_code == 201, zweites.text

        wieder = _hochladen(
            api, alice, zweites.json()["id"], FIXTURES / "simple.pdf", "vertrag.pdf"
        )
        assert wieder.status_code == 201, wieder.text

    def test_zwei_verschiedene_dateien_mit_demselben_namen(self, api, alice, alice_notebook):
        """Die Umkehrung der Namensprobe, und genauso noetig.

        Zwei ganz verschiedene Dokumente heissen beide `Jahresbericht.pdf`.
        Eine Sperre, die den Namen prueft, wuerde das zweite abweisen -- und
        der Nutzer koennte es nur hochladen, indem er die Datei umbenennt.
        """
        erster = _hochladen(
            api, alice, alice_notebook, FIXTURES / "simple.pdf", "jahresbericht.pdf"
        )
        assert erster.status_code == 201, erster.text

        zweiter = _hochladen(
            api, alice, alice_notebook, FIXTURES / "rag.pdf", "jahresbericht.pdf"
        )
        assert zweiter.status_code == 201, zweiter.text
        assert len(_quellen(api, alice, alice_notebook)) == 2


class TestWasDieVorabpruefungSpart:
    """Dass die Dublette gar nicht erst hochgeladen wird.

    Ein Test, der nur zaehlt, was am Ende im Storage liegt, taugt dafuer
    **nicht**: Der Handler raeumt die Datei des Verlierers ohnehin wieder weg.
    Er bliebe also auch dann gruen, wenn das Zehn-Megabyte-PDF erst
    vollstaendig durch die Leitung ginge und danach geloescht wuerde -- genau
    die Verschwendung, die die Vorabpruefung verhindern soll. Gezaehlt wird
    deshalb der Aufruf selbst.
    """

    @pytest.fixture
    def upload_zaehler(self, monkeypatch) -> list[str]:
        """Zaehlt jeden Storage-Upload, ohne ihn zu verhindern."""
        from storage3._sync.file_api import SyncBucketActionsMixin

        aufrufe: list[str] = []
        echt = SyncBucketActionsMixin.upload

        def _zaehlend(self, path, *args, **kwargs):
            aufrufe.append(str(path))
            return echt(self, path, *args, **kwargs)

        monkeypatch.setattr(SyncBucketActionsMixin, "upload", _zaehlend)
        return aufrufe

    def test_die_dublette_wird_gar_nicht_erst_hochgeladen(
        self, api, alice, alice_notebook, upload_zaehler
    ):
        erster = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert erster.status_code == 201, erster.text
        assert len(upload_zaehler) == 1, upload_zaehler

        zweiter = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert zweiter.status_code == 409, zweiter.text
        assert len(upload_zaehler) == 1, (
            "Die Dublette wurde trotzdem in den Storage geschoben: "
            f"{upload_zaehler}"
        )

    def test_und_es_liegt_auch_nichts_herum(
        self, api, alice, alice_notebook, service, settings
    ):
        """Die Abgrenzung nach unten: Es bleibt auch kein Objekt zurueck."""
        _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        vorher = _storage_objekte(service, settings, alice, alice_notebook)
        assert len(vorher) == 1, vorher

        zweiter = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert zweiter.status_code == 409, zweiter.text
        assert _storage_objekte(service, settings, alice, alice_notebook) == vorher


class TestWennDieVorabpruefungVersagt:
    """Der Doppelklick, nachgestellt.

    Zwei gleichzeitige Anfragen laufen beide durch die Vorabpruefung, bevor
    eine von ihnen geschrieben hat. Statt echter Nebenlaeufigkeit -- die im
    Test nur Flattern erzeugte -- wird die Vorabpruefung blind gemacht. Die
    Zusage ist dieselbe und der Lauf deterministisch: Findet die Anwendung die
    Dublette nicht, haelt die Datenbank sie trotzdem auf.
    """

    @pytest.fixture
    def blinde_vorabpruefung(self, monkeypatch):
        from app.api import sources

        monkeypatch.setattr(
            sources, "_vorhandene_dublette", lambda *args, **kwargs: None
        )

    def test_die_datenbank_haelt_sie_trotzdem_auf(
        self, api, alice, alice_notebook, blinde_vorabpruefung
    ):
        erster = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert erster.status_code == 201, erster.text

        zweiter = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert zweiter.status_code == 409, zweiter.text
        assert zweiter.json()["detail"]["code"] == "duplicate_source"
        assert len(_quellen(api, alice, alice_notebook)) == 1

    def test_der_verlierer_hinterlaesst_keine_datei(
        self, api, alice, alice_notebook, service, settings, blinde_vorabpruefung
    ):
        """Hochgeladen hat er bereits -- liegen bleiben darf nichts.

        Auf diesem Weg ist die Datei schon im Storage, wenn der Index
        anschlaegt. Bliebe sie dort, saemmelten sich mit jedem Doppelklick
        Objekte an, zu denen es keine Quelle gibt und die niemand mehr findet.
        """
        _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        vorher = _storage_objekte(service, settings, alice, alice_notebook)

        zweiter = _hochladen(api, alice, alice_notebook, FIXTURES / "simple.pdf", "vertrag.pdf")
        assert zweiter.status_code == 409, zweiter.text
        assert _storage_objekte(service, settings, alice, alice_notebook) == vorher
