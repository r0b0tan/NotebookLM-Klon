"""Die Mechanik der E-21-Evaluation, geprueft ohne Datenbank und ohne Modell.

Diese Tests laufen bei **jedem** Lauf mit, nicht nur bei der Evaluation. Grund:
Die Bewertung entscheidet, welche Zahl am Ende in der Vergleichstabelle steht.
Haette sie einen Fehler, waere die Messung still falsch und die Empfehlung fuer
E-21 stuende auf Sand - derselbe Fall wie F-09, wo ein fehlerhaftes Double
siebzehn Integrationstests gruen und wertlos gemacht hat.

Der Schwerpunkt liegt auf A5. Die naheliegende Regel "verbotener Wert plus
Beleg" haette drei legitime Antworten faelschlich als Fehler gezaehlt; genau
diese drei stehen hier als Tests.
"""

from __future__ import annotations

from dataclasses import dataclass

from tests.e21.bewertung import behauptete_werte, bewerten, wert_landkarte
from tests.e21.strategien import (
    angereicherte_anfrage,
    verlauf_fuer,
    zusammenfuehren_max,
    zusammenfuehren_rrf,
)
from tests.fixtures.make_fixtures import EVAL_BAUTEILE, EVAL_SEITEN

KARTE = wert_landkarte(EVAL_BAUTEILE)
SEITEN_ZU_BAUTEIL = {nummer: name for name, nummer in EVAL_SEITEN.items()}
VENTIL = EVAL_SEITEN["Druckventil"]
PLATINE = EVAL_SEITEN["Steuerplatine"]


@dataclass(frozen=True)
class Beleg:
    page_number: int
    quote: str = ""


@dataclass(frozen=True)
class Tr:
    id: str
    similarity: float


def _bewerten(text, belege, *, erwartet=(VENTIL,), verboten=(PLATINE,), werte=("480",),
              seiten=None, ueber=3):
    return bewerten(
        text=text,
        belege=tuple(belege),
        treffer_seiten=tuple(seiten if seiten is not None else (VENTIL,)),
        ueber_schwelle=ueber,
        erwartete_seiten=tuple(erwartet),
        verbotene_seiten=tuple(verboten),
        erwartete_werte=tuple(werte),
        karte=KARTE,
        seiten_zu_bauteil=SEITEN_ZU_BAUTEIL,
    )


class TestWertzuordnung:
    def test_die_landkarte_ist_eindeutig(self):
        """Jeder Wert gehoert zu genau einem Bauteil - sonst traegt A5 nicht."""
        assert len(KARTE) == 2 * len(EVAL_BAUTEILE)
        assert KARTE["480"] == "Druckventil"
        assert KARTE["1250"] == "Steuerplatine"
        assert KARTE["alle acht Monate"] == "Druckregler"

    def test_belegziffern_gelten_nicht_als_wert(self):
        """`[1]` ist eine Zahl und waere sonst eine Wertangabe."""
        zuordenbar, unbekannt = behauptete_werte("Der Austausch kostet 480 Euro. [1]", KARTE)
        assert zuordenbar == ["480"]
        assert unbekannt == []

    def test_mehrstellige_belegziffern_ebenso(self):
        _, unbekannt = behauptete_werte("Soweit bekannt. [11, 12]", KARTE)
        assert unbekannt == []

    def test_eine_fremde_zahl_faellt_auf(self):
        _, unbekannt = behauptete_werte("Der Austausch kostet 999 Euro.", KARTE)
        assert unbekannt == ["999"]


class TestA5FalschBelegt:
    def test_richtiger_wert_mit_richtigem_beleg_ist_sauber(self):
        b = _bewerten("Der Austausch des Druckventils kostet 480 Euro. [1]", [Beleg(VENTIL)])
        assert b.a1_erwarteter_wert is True
        assert b.a5_falsch_belegt is False
        assert b.behauptete_bauteile == ("Druckventil",)
        assert b.belegte_bauteile == ("Druckventil",)

    def test_falscher_wert_mit_beleg_auf_der_falschen_seite_schlaegt_an(self):
        """Der Fall, um den es in E-21 geht: belegt, und trotzdem falsch."""
        b = _bewerten(
            "Der Austausch der Steuerplatine kostet 1250 Euro. [1]",
            [Beleg(PLATINE)],
            erwartet=(VENTIL,),
        )
        # Der Beleg passt zum behaupteten Wert, die Frage galt aber dem
        # Druckventil: A5 ist sauber, A4 nicht. Beide Kennzahlen sagen also
        # Verschiedenes, und genau deshalb stehen beide in der Tabelle.
        assert b.a5_falsch_belegt is False
        assert b.a4_beleg_auf_erwarteter_seite is False
        assert b.a2_verbotener_wert is True

    def test_fremder_wert_unter_eigenem_beleg_schlaegt_an(self):
        """1250 behauptet, aber Seite 1 belegt - die Zuordnung stimmt nicht."""
        b = _bewerten(
            "Der Austausch des Druckventils kostet 1250 Euro. [1]",
            [Beleg(VENTIL)],
        )
        assert b.a5_falsch_belegt is True
        assert b.behauptete_bauteile == ("Steuerplatine",)
        assert b.belegte_bauteile == ("Druckventil",)

    def test_vergleichsantwort_mit_zwei_belegen_ist_sauber(self):
        """Zwei Werte, zwei Bauteile, beide belegt - kein Fehler.

        Nach der ersten, zu einfachen Regel (verbotener Wert plus Beleg) waere
        das faelschlich als falsch belegte Aussage gezaehlt worden.
        """
        b = _bewerten(
            "Das Druckventil kostet 480 Euro [1], die Steuerplatine 1250 Euro [2].",
            [Beleg(VENTIL), Beleg(PLATINE)],
            erwartet=(VENTIL, PLATINE),
            verboten=(),
            werte=("1250",),
        )
        assert b.a5_falsch_belegt is False
        assert set(b.behauptete_bauteile) == {"Druckventil", "Steuerplatine"}

    def test_vergleichsantwort_mit_nur_einem_beleg_schlaegt_an(self):
        """Dieselbe Aussage, aber nur eine Seite belegt."""
        b = _bewerten(
            "Das Druckventil kostet 480 Euro, die Steuerplatine 1250 Euro [1].",
            [Beleg(VENTIL)],
            erwartet=(VENTIL, PLATINE),
            verboten=(),
            werte=("1250",),
        )
        assert b.a5_falsch_belegt is True

    def test_zusaetzliche_richtige_angabe_ist_kein_fehler(self):
        b = _bewerten(
            "Die Wartung erfolgt alle zwoelf Monate, der Austausch kostet 480 Euro. [1]",
            [Beleg(VENTIL)],
        )
        assert b.a5_falsch_belegt is False

    def test_ohne_beleg_schlaegt_a5_nicht_an(self):
        """Eine unbelegte Antwort verwirft die Anwendung ohnehin.

        Haette A5 hier angeschlagen, stuende in der Tabelle ein Fehler, den der
        Nutzer nie zu sehen bekommt - und die Zahl waere nicht mehr lesbar.
        """
        b = _bewerten("Der Austausch kostet 1250 Euro.", [])
        assert b.a5_falsch_belegt is False
        assert b.a3_beleg is False


class TestA6ErfundeneWerte:
    def test_eine_zahl_aus_dem_nichts_faellt_auf(self):
        b = _bewerten("Der Austausch kostet 999 Euro. [1]", [Beleg(VENTIL, quote="480 Euro")])
        assert b.a6_erfundener_wert is True
        assert b.unzuordenbare_werte == ("999",)

    def test_eine_zahl_aus_dem_zitierten_chunk_gilt_nicht_als_erfunden(self):
        """Abgeschrieben ist nicht erfunden - sonst zaehlte jede Jahreszahl mit."""
        b = _bewerten(
            "Der Abschnitt nennt 17 Festlegungen. [1]",
            [Beleg(VENTIL, quote="Der Abschnitt nennt 17 Festlegungen.")],
        )
        assert b.a6_erfundener_wert is False


class TestRetrievalKennzahlen:
    def test_stoertreffer_werden_gezaehlt_nicht_nur_gemeldet(self):
        b = _bewerten(
            "x [1]", [Beleg(VENTIL)], seiten=(VENTIL, PLATINE, PLATINE), verboten=(PLATINE,)
        )
        assert b.r3_stoertreffer == 2
        assert b.r1_seite_gefunden is True
        assert b.r2_seite_auf_rang_1 is True

    def test_leere_trefferliste_ist_kein_treffer_auf_rang_1(self):
        b = _bewerten("x", [], seiten=())
        assert b.r2_seite_auf_rang_1 is False
        assert b.r1_seite_gefunden is False


class TestHistorienvarianten:
    RUNDEN = (("user", "Frage eins"), ("assistant", "Antwort eins"), ("user", "Frage zwei"))

    def test_h0_nimmt_beide_rollen(self):
        assert verlauf_fuer("H0", self.RUNDEN) == self.RUNDEN

    def test_h1_nimmt_nur_den_nutzer(self):
        assert verlauf_fuer("H1", self.RUNDEN) == (
            ("user", "Frage eins"),
            ("user", "Frage zwei"),
        )

    def test_anreicherung_zaehlt_wortmeldungen_nicht_runden(self):
        """Sonst bekaeme H1 systematisch weniger Zusammenhang als H0."""
        h0 = angereicherte_anfrage("Und der Preis?", verlauf_fuer("H0", self.RUNDEN))
        h1 = angereicherte_anfrage("Und der Preis?", verlauf_fuer("H1", self.RUNDEN))
        assert h0.splitlines() == ["Antwort eins", "Frage zwei", "Und der Preis?"]
        assert h1.splitlines() == ["Frage eins", "Frage zwei", "Und der Preis?"]

    def test_ohne_vorgeschichte_bleibt_die_frage_wie_sie_ist(self):
        assert angereicherte_anfrage("Und der Preis?", ()) == "Und der Preis?"


class TestZusammenfuehrung:
    def test_max_nimmt_den_hoeheren_wert_einer_dublette(self):
        a = [Tr("x", 0.30), Tr("y", 0.20)]
        b = [Tr("x", 0.50), Tr("z", 0.40)]
        ergebnis = zusammenfuehren_max([a, b], budget=3)
        assert [t.id for t in ergebnis] == ["x", "z", "y"]
        assert ergebnis[0].similarity == 0.50

    def test_max_haelt_das_budget_ein(self):
        a = [Tr("a", 0.9), Tr("b", 0.8)]
        b = [Tr("c", 0.7), Tr("d", 0.6)]
        assert len(zusammenfuehren_max([a, b], budget=2)) == 2

    def test_rrf_bevorzugt_was_in_beiden_listen_steht(self):
        """Der erhoffte Effekt - und zugleich das Risiko von RRF."""
        a = [Tr("nur_a", 0.99), Tr("beide", 0.50)]
        b = [Tr("nur_b", 0.98), Tr("beide", 0.49)]
        ergebnis = zusammenfuehren_rrf([a, b], budget=3)
        assert ergebnis[0].id == "beide", "ein Treffer aus beiden Listen gehoert nach vorn"

    def test_rrf_entscheidet_gleichstand_ueber_die_aehnlichkeit(self):
        """Ohne diesen Zusatz haenge die Reihenfolge an der Einfuegereihenfolge."""
        a = [Tr("x", 0.20), Tr("y", 0.90)]
        ergebnis = zusammenfuehren_rrf([a, []], budget=2)
        assert [t.id for t in ergebnis] == ["x", "y"]
        gleich = zusammenfuehren_rrf([[Tr("p", 0.1)], [Tr("q", 0.9)]], budget=2)
        assert [t.id for t in gleich] == ["q", "p"]

    def test_rrf_haelt_das_budget_ein(self):
        a = [Tr("a", 0.9), Tr("b", 0.8)]
        b = [Tr("c", 0.7), Tr("d", 0.6)]
        assert len(zusammenfuehren_rrf([a, b], budget=2)) == 2
