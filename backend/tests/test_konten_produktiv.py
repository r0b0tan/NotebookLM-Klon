"""Das Skript fuer die Konten der Produktivinstanz.

Geprueft wird der ganze Ablauf ueber ``main()`` mit ersetzten Eingaben und
ersetztem Supabase. Was GoTrue tatsaechlich antwortet, prueft
``integration/test_konten_produktiv.py`` an der laufenden Instanz.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import httpx
import pytest
from supabase import AuthApiError
from supabase_auth.errors import AuthRetryableError

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


def _modul(name: str):
    spezifikation = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    assert spezifikation and spezifikation.loader
    modul = importlib.util.module_from_spec(spezifikation)
    spezifikation.loader.exec_module(modul)
    return modul


skript = _modul("konten_produktiv")

URL = "https://abcdefghijklmnopqrst.supabase.co"
SCHLUESSEL = "sb_secret_nur-fuer-den-test"
EIGENE = "ich@example.test"
ALLE = ["pruefer1@example.test", "pruefer2@example.test", EIGENE]


class FakeAdmin:
    """Kann ausschliesslich anlegen.

    Aendern und Loeschen fehlen mit Absicht: Griffe das Skript nach einem
    vorhandenen Konto, scheiterte der Test mit einem AttributeError.
    """

    def __init__(self, fehler: dict[str, Exception], verloren: dict[str, Exception]) -> None:
        self.fehler = fehler
        #: Hier entsteht das Konto, nur die Antwort kommt nicht an.
        self.verloren = verloren
        self.angelegt: list[dict] = []

    def create_user(self, angaben: dict) -> None:
        if angaben["email"] in self.fehler:
            raise self.fehler[angaben["email"]]
        self.angelegt.append(angaben)
        if angaben["email"] in self.verloren:
            raise self.verloren[angaben["email"]]


@pytest.fixture
def ablauf(monkeypatch, capsys):
    """Startet ``main()`` und liefert Rueckgabewert, angelegte Konten, Ausgabe."""

    def _starten(*, url=URL, eigene=EIGENE, einstellungen=None, fehler=None, verloren=None):
        if einstellungen is None:
            einstellungen = httpx.Response(200, json={"disable_signup": True})
        einstellungen.request = httpx.Request("GET", url)
        admin = FakeAdmin(fehler or {}, verloren or {})
        auth = type("Auth", (), {"admin": admin})()
        eingaben = iter([url, eigene])

        monkeypatch.setattr("builtins.input", lambda _: next(eingaben))
        monkeypatch.setattr(skript, "getpass", lambda _: SCHLUESSEL)
        monkeypatch.setattr(skript.httpx, "get", lambda *_, **__: einstellungen)
        monkeypatch.setattr(
            skript, "create_client", lambda *_: type("Service", (), {"auth": auth})()
        )
        code = skript.main()
        ausgabe = capsys.readouterr()
        return code, admin.angelegt, ausgabe.out + ausgabe.err

    return _starten


def _vorhanden() -> AuthApiError:
    return AuthApiError("already registered", 422, "email_exists")


class TestAnlegen:
    def test_genau_drei_konten_sofort_anmeldbar(self, ablauf):
        code, angelegt, ausgabe = ablauf()

        assert code == 0
        assert [konto["email"] for konto in angelegt] == ALLE
        assert all(konto["email_confirm"] is True for konto in angelegt)
        for konto in angelegt:
            assert konto["password"] in ausgabe
        assert "Passwortmanager" in ausgabe

    def test_jedes_konto_bekommt_ein_eigenes_langes_passwort(self, ablauf):
        _, erster_lauf, _ = ablauf()
        _, zweiter_lauf, _ = ablauf()

        passwoerter = [konto["password"] for konto in erster_lauf + zweiter_lauf]
        assert len(set(passwoerter)) == 6
        assert min(map(len, passwoerter)) >= 20

    def test_der_browsertestlauf_haelt_sie_nicht_fuer_seine_konten(self, ablauf):
        """Sonst setzte er die Passwoerter der Pruefenden zurueck (F-13)."""
        pruefkonten = _modul("pruefkonten")
        _, angelegt, _ = ablauf()

        assert len(angelegt) == 3
        for konto in angelegt:
            assert not pruefkonten.ist_pruefkonto(konto.get("user_metadata"))

    def test_der_schluessel_erscheint_nicht_in_der_ausgabe(self, ablauf):
        _, _, ausgabe = ablauf()
        assert "angelegt" in ausgabe
        assert SCHLUESSEL not in ausgabe


class TestVorhandeneKonten:
    def test_nur_das_fehlende_konto_entsteht(self, ablauf):
        code, angelegt, ausgabe = ablauf(fehler={ALLE[0]: _vorhanden(), ALLE[1]: _vorhanden()})

        assert code == 0
        assert [konto["email"] for konto in angelegt] == [EIGENE]
        # Fuer ein unveraendertes Konto darf kein Passwort dastehen: Es gaelte
        # nicht, und der Pruefer bekaeme einen Zugang, der nicht funktioniert.
        assert ausgabe.count("Passwort: ") == 1

    def test_ohne_neues_konto_keine_aufforderung_zum_speichern(self, ablauf):
        code, angelegt, ausgabe = ablauf(fehler={adresse: _vorhanden() for adresse in ALLE})

        assert (code, angelegt) == (0, [])
        assert ausgabe.count("vorhanden, unveraendert") == 3
        assert "Passwortmanager" not in ausgabe

    def test_scheitert_eines_ist_das_passwort_des_vorigen_nicht_verloren(self, ablauf):
        code, angelegt, ausgabe = ablauf(
            fehler={ALLE[1]: AuthApiError("kaputt", 500, "unexpected_failure")}
        )

        assert code == 2
        assert [konto["email"] for konto in angelegt] == [ALLE[0]]
        assert angelegt[0]["password"] in ausgabe
        assert ALLE[1] in ausgabe

    @pytest.mark.parametrize(
        "ausfall",
        [
            httpx.ReadTimeout("timed out"),
            AuthRetryableError("timed out", 0),
            AuthApiError("kaputt", 500, "unexpected_failure"),
        ],
        ids=["roher Netzfehler", "Netzfehler der Bibliothek", "Serverfehler"],
    )
    def test_geht_die_antwort_verloren_bleibt_das_passwort(self, ablauf, ausfall):
        """Der naechste Lauf meldet das Konto als vorhanden und zeigt keines mehr."""
        code, angelegt, ausgabe = ablauf(verloren={ALLE[0]: ausfall})

        assert code == 2
        assert [konto["email"] for konto in angelegt] == [ALLE[0]]
        assert angelegt[0]["password"] in ausgabe
        assert "unklar" in ausgabe

    def test_eine_klare_absage_zeigt_kein_passwort(self, ablauf):
        code, angelegt, ausgabe = ablauf(
            fehler={ALLE[0]: AuthApiError("zu viele", 429, "over_request_rate_limit")}
        )

        assert (code, angelegt) == (2, [])
        assert ALLE[0] in ausgabe
        assert "Passwort: " not in ausgabe


class TestAbbruchVorDemErstenKonto:
    @pytest.mark.parametrize(
        "einstellungen",
        [
            httpx.Response(200, json={"disable_signup": False}),
            # Fehlt die Angabe, ist nichts belegt - also nicht weitermachen.
            httpx.Response(200, json={}),
        ],
        ids=["offen", "keine Angabe"],
    )
    def test_offene_registrierung(self, ablauf, einstellungen):
        code, angelegt, ausgabe = ablauf(einstellungen=einstellungen)

        assert code == 2
        assert angelegt == []
        assert "Allow new users to sign up" in ausgabe

    @pytest.mark.parametrize(
        "einstellungen",
        [httpx.Response(401), httpx.Response(200, text="<html>")],
        ids=["abgelehnt", "kein JSON"],
    )
    def test_einstellungen_nicht_lesbar(self, ablauf, einstellungen):
        code, angelegt, ausgabe = ablauf(einstellungen=einstellungen)

        assert code == 2
        assert angelegt == []
        assert "nicht lesbar" in ausgabe

    @pytest.mark.parametrize(
        "url",
        [
            "",
            "abcdefghijklmnopqrst.supabase.co",
            "http://abcdefghijklmnopqrst.supabase.co",
            "https://supabase.com/dashboard/project/abcdefghijklmnopqrst",
            "https://[abc",
        ],
    )
    def test_falsche_url(self, ablauf, url):
        code, angelegt, _ = ablauf(url=url)
        assert (code, angelegt) == (2, [])

    @pytest.mark.parametrize("eigene", ["", "ich", "ich@", "ich@example", "i ch@example.test"])
    def test_falsche_adresse(self, ablauf, eigene):
        code, angelegt, _ = ablauf(eigene=eigene)
        assert (code, angelegt) == (2, [])


def test_abschliessender_schraegstrich_und_leerzeichen_stoeren_nicht():
    assert skript.url_pruefen(f"  {URL}/ ") == URL
