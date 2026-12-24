"""Die Schranken des Pruefkonten-Skripts.

Das Skript schreibt mit dem Service-Role-Key in die Nutzerverwaltung und laeuft
automatisch vor jedem Browsertestlauf. Ein Testlauf mit der falschen ``.env``
wuerde damit Passwoerter echter Konten zuruecksetzen. Die Schranken sind
deshalb kein Beiwerk, sondern der Grund, warum das Skript ueberhaupt
unbeaufsichtigt laufen darf - und werden hier einzeln geprueft.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _modul():
    """Laedt das Skript, ohne es auszufuehren.

    Es liegt unter ``scripts/`` und ist kein Paket; ein normaler Import findet
    es nicht.
    """
    pfad = ROOT / "backend" / "scripts" / "pruefkonten.py"
    spezifikation = importlib.util.spec_from_file_location("pruefkonten", pfad)
    assert spezifikation and spezifikation.loader
    modul = importlib.util.module_from_spec(spezifikation)
    sys.modules["pruefkonten"] = modul
    spezifikation.loader.exec_module(modul)
    return modul


pruefkonten = _modul()
LOKAL = "http://127.0.0.1:54321"


class TestZielInstanz:
    def test_ohne_benannte_instanz_passiert_nichts(self):
        with pytest.raises(pruefkonten.Abbruch) as fehler:
            pruefkonten.ziel_pruefen({}, LOKAL)
        # Die Meldung muss sagen, was zu tun ist - sie erscheint sonst mitten
        # in einem Testlauf ohne Zusammenhang.
        assert "PRUEFKONTEN_ZIEL" in str(fehler.value)
        assert LOKAL in str(fehler.value)

    def test_leerer_wert_zaehlt_nicht_als_freigabe(self):
        with pytest.raises(pruefkonten.Abbruch):
            pruefkonten.ziel_pruefen({"PRUEFKONTEN_ZIEL": "   "}, LOKAL)

    def test_benannte_instanz_laesst_durch(self):
        pruefkonten.ziel_pruefen({"PRUEFKONTEN_ZIEL": LOKAL}, LOKAL)

    def test_abschliessender_schraegstrich_ist_dieselbe_instanz(self):
        pruefkonten.ziel_pruefen({"PRUEFKONTEN_ZIEL": LOKAL + "/"}, LOKAL)

    def test_eine_andere_instanz_wird_abgewiesen(self):
        """Der eigentliche Zweck der Schranke.

        Die Freigabe aus einer frueheren Shell darf nicht fuer eine Instanz
        gelten, die jemand inzwischen umgestellt hat.
        """
        with pytest.raises(pruefkonten.Abbruch) as fehler:
            pruefkonten.ziel_pruefen({"PRUEFKONTEN_ZIEL": LOKAL}, "https://echt.supabase.co")
        meldung = str(fehler.value)
        assert "echt.supabase.co" in meldung
        assert LOKAL in meldung

    def test_aehnliche_adresse_reicht_nicht(self):
        with pytest.raises(pruefkonten.Abbruch):
            pruefkonten.ziel_pruefen(
                {"PRUEFKONTEN_ZIEL": "https://staging.supabase.co"},
                "https://staging.supabase.co.angreifer.test",
            )


class TestPasswoerter:
    def test_ohne_umgebung_kein_ausweichwert(self):
        with pytest.raises(pruefkonten.Abbruch) as fehler:
            pruefkonten.passwoerter_lesen({})
        meldung = str(fehler.value)
        assert "PRUEFER1_PASSWORT" in meldung
        assert "PRUEFER2_PASSWORT" in meldung

    def test_ein_fehlendes_passwort_bricht_den_ganzen_lauf_ab(self):
        """Nicht "das eine Konto ueberspringen": Dann meldet sich der
        Browsertest spaeter mit "Anmeldung fehlgeschlagen" statt hier."""
        with pytest.raises(pruefkonten.Abbruch) as fehler:
            pruefkonten.passwoerter_lesen({"PRUEFER1_PASSWORT": "ausreichend-lang"})
        assert "PRUEFER2_PASSWORT" in str(fehler.value)
        assert "PRUEFER1_PASSWORT" not in str(fehler.value)

    def test_zu_kurzes_passwort_zaehlt_als_fehlend(self):
        with pytest.raises(pruefkonten.Abbruch):
            pruefkonten.passwoerter_lesen(
                {"PRUEFER1_PASSWORT": "kurz", "PRUEFER2_PASSWORT": "ausreichend-lang"}
            )

    def test_gesetzte_passwoerter_werden_den_adressen_zugeordnet(self):
        paare = pruefkonten.passwoerter_lesen(
            {
                "PRUEFER1_PASSWORT": "erstes-passwort-lang",
                "PRUEFER2_PASSWORT": "zweites-passwort-lang",
            }
        )
        assert paare == [
            ("pruefer1@example.test", "erstes-passwort-lang"),
            ("pruefer2@example.test", "zweites-passwort-lang"),
        ]

    def test_keine_passwoerter_im_quelltext(self):
        """Die Schranke, die am leichtesten wieder aufweicht.

        Ein fest eingebautes Passwort steht im Repository und damit spaeter auf
        einer oeffentlich erreichbaren Instanz.
        """
        quelltext = (ROOT / "backend" / "scripts" / "pruefkonten.py").read_text()
        assert "Pruefung-2026" not in quelltext
        for email, variable in pruefkonten.KONTEN:
            assert email in quelltext
            assert variable in quelltext


class TestFremdeKonten:
    def test_ohne_markierung_kein_pruefkonto(self):
        assert pruefkonten.ist_pruefkonto(None) is False
        assert pruefkonten.ist_pruefkonto({}) is False
        assert pruefkonten.ist_pruefkonto({"name": "Echte Nutzerin"}) is False

    def test_markiertes_konto_wird_erkannt(self):
        assert pruefkonten.ist_pruefkonto({pruefkonten.MARKIERUNG: True}) is True

    def test_abgeschaltete_markierung_zaehlt_nicht(self):
        assert pruefkonten.ist_pruefkonto({pruefkonten.MARKIERUNG: False}) is False


class TestKontenDurchblaettern:
    """``list_users()`` liefert nur eine Seite und sieht aus wie alles.

    Das ist nicht theoretisch: In der lokalen Instanz standen nach genuegend
    Integrationstestlaeufen 84 Wegwerfkonten, und die Pruefkonten rutschten auf
    Seite 2. Das Skript hielt sie fuer neu und brach beim Anlegen ab.
    """

    class FakeAdmin:
        def __init__(self, konten: list[str], seitengroesse: int) -> None:
            self.konten = konten
            self.seitengroesse = seitengroesse
            self.abgerufene_seiten: list[int] = []

        def list_users(self, page=None, per_page=None):
            self.abgerufene_seiten.append(page or 1)
            groesse = per_page or self.seitengroesse
            start = ((page or 1) - 1) * groesse
            return [
                type("User", (), {"email": mail, "user_metadata": {}})()
                for mail in self.konten[start : start + groesse]
            ]

    def _service(self, konten: list[str]):
        admin = self.FakeAdmin(konten, pruefkonten.SEITENGROESSE)
        return type("Service", (), {"auth": type("Auth", (), {"admin": admin})()})(), admin

    def test_ein_konto_auf_der_zweiten_seite_wird_gefunden(self):
        konten = [f"wegwerf{i}@example.test" for i in range(60)]
        konten.append("pruefer1@example.test")
        service, admin = self._service(konten)

        gefunden = pruefkonten.konten_durchblaettern(service)

        assert "pruefer1@example.test" in gefunden
        assert len(gefunden) == 61
        assert admin.abgerufene_seiten == [1, 2]

    def test_eine_genau_volle_seite_fuehrt_zu_einer_weiteren_abfrage(self):
        """Der Randfall: Bei genau 50 ist nicht erkennbar, ob mehr folgt."""
        konten = [f"k{i}@example.test" for i in range(pruefkonten.SEITENGROESSE)]
        service, admin = self._service(konten)

        gefunden = pruefkonten.konten_durchblaettern(service)

        assert len(gefunden) == pruefkonten.SEITENGROESSE
        assert admin.abgerufene_seiten == [1, 2]

    def test_weniger_als_eine_seite_braucht_nur_eine_abfrage(self):
        """Abgrenzung nach oben: kein Blaettern ohne Anlass."""
        service, admin = self._service(["eins@example.test", "zwei@example.test"])

        gefunden = pruefkonten.konten_durchblaettern(service)

        assert len(gefunden) == 2
        assert admin.abgerufene_seiten == [1]

    def test_konten_ohne_adresse_werden_uebergangen(self):
        konten = ["mit@example.test", ""]
        service, _ = self._service(konten)
        assert set(pruefkonten.konten_durchblaettern(service)) == {"mit@example.test"}
