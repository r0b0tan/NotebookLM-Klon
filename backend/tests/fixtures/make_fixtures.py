"""Erzeugt die PDF-Fixtures fuer den Zitat-Navigations-Spike.

Aufruf:  python backend/tests/fixtures/make_fixtures.py

Die Fixtures sind absichtlich generiert statt beigelegt: so ist exakt bekannt,
welcher Satz auf welcher Position steht, und die Tests koennen gegen erwartete
Koordinaten pruefen statt gegen "sieht richtig aus".
"""

from __future__ import annotations

from pathlib import Path

from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

HERE = Path(__file__).parent

A4_WIDTH, A4_HEIGHT = A4

# Der Satz, auf den die Tests zielen. Bewusst unverwechselbar.
TARGET = "Die Jahresgebuehr betraegt 420 Euro pro Nutzer."
# Derselbe Satz zweimal auf einer Seite - damit sichtbar wird, ob die
# Zuordnung ueber Offsets laeuft oder (falsch) ueber Textsuche.
DUPLICATE = "Der Vertrag verlaengert sich stillschweigend um zwoelf Monate."

FILLER = [
    "Dieser Absatz steht nur als Umgebung im Dokument.",
    "Er enthaelt keine Angaben, die fuer die Tests relevant waeren.",
    "Mehrere Zeilen sorgen dafuer, dass Zeilenumbrueche vorkommen.",
]

# Fuer den Durchlauf der gesamten Kette bis zur Antwort mit Zitat.
#
# Die Seiten sind bewusst dicht beschrieben: Bei den Standardwerten fuer das
# Chunking (1200 Zeichen) ergibt jede Seite mehrere Chunks. Nur dann kann ein
# Test ueberhaupt unterscheiden, ob die Markierung die *Stelle* trifft oder
# einfach die ganze Seite einfaerbt. Mit einer kurzen Seite war genau das nicht
# pruefbar - und ein Fehler blieb dadurch unentdeckt (F-09).
#
# "Kuendigungsfrist" kommt im gesamten Dokument genau einmal vor. Der
# Zielsatz steht in der unteren Haelfte von Seite 2, also sicher nicht im
# ersten Chunk dieser Seite.
RAG_FACT = "Die Kuendigungsfrist betraegt dreiundzwanzig Werktage zum Quartalsende."
RAG_FACT_PAGE = 2
RAG_QUESTION = "Wie lang ist die Kuendigungsfrist?"


# Fuer den Versuch zu Folgefragen (E-21).
#
# Drei Bauteile, jedes mit eigenem Wartungsintervall und eigenem Preis. Die
# Preissaetze sind absichtlich bis aufs Bauteil gleich formuliert: "Der
# Austausch ... kostet ... Euro." Damit entscheidet allein der Bauteilname,
# welcher Abschnitt gemeint ist - und genau der fehlt in einer Folgefrage wie
# "Und was kostet der Austausch?".
BAUTEILE = [
    ("Druckventil", "des Druckventils", "480", "alle zwoelf Monate"),
    ("Steuerplatine", "der Steuerplatine", "1250", "alle drei Jahre"),
    ("Filtereinsatz", "des Filtereinsatzes", "95", "alle sechs Wochen"),
]

FOLGEFRAGE_THEMA = "Druckventil"
FOLGEFRAGE_ERSTE = "Wie oft muss das Druckventil gewartet werden?"
FOLGEFRAGE_ZWEITE = "Und was kostet der Austausch?"
FOLGEFRAGE_PREIS = "480"


# --- Fixture fuer die Evaluation zu E-21 ------------------------------------
#
# Eigene Datei statt einer Erweiterung von ``folgefrage.pdf``: Die Zahlen in
# E-21 sind gegen jene Fixture gemessen und sollen reproduzierbar bleiben. Wer
# sie veraendert, entwertet die dort dokumentierte Rangfolge.
#
# Vier Bauteile statt drei, davon zwei mit gemeinsamem Wortstamm -
# ``Druckventil`` und ``Druckregler``. Der gemeinsame Stamm ist der Zweck: Eine
# Folgefrage mit Pronomen oder unklarem Rueckbezug muss sich dann zwischen zwei
# aehnlich benannten Abschnitten entscheiden. Bei drei voellig verschiedenen
# Bauteilnamen ist das zu leicht, und die Evaluation faende nichts.
EVAL_BAUTEILE = [
    ("Druckventil", "des Druckventils", "480", "alle zwoelf Monate"),
    ("Druckregler", "des Druckreglers", "730", "alle acht Monate"),
    ("Steuerplatine", "der Steuerplatine", "1250", "alle drei Jahre"),
    ("Filtereinsatz", "des Filtereinsatzes", "95", "alle sechs Wochen"),
]

# Seite je Bauteil - eine Seite, ein Bauteil, in dieser Reihenfolge.
EVAL_SEITEN = {name: nummer for nummer, (name, *_) in enumerate(EVAL_BAUTEILE, start=1)}

# Fuer den Fall "veraenderte Information nach Neuindexierung": derselbe Aufbau,
# nur kostet das Druckventil jetzt 640 statt 480 Euro.
EVAL_BAUTEILE_GEAENDERT = [
    ("Druckventil", "des Druckventils", "640", "alle zwoelf Monate"),
    *EVAL_BAUTEILE[1:],
]
EVAL_PREIS_ALT = "480"
EVAL_PREIS_NEU = "640"


def _bauteilseite(name: str, genitiv: str, preis: str, intervall: str) -> list[str]:
    return [
        f"Abschnitt {name}.",
        f"Das {name} ist ein Bestandteil der Anlage.",
        f"Die Wartung {genitiv} erfolgt {intervall}.",
        *_absatz(name, 12),
        f"Der Austausch {genitiv} kostet {preis} Euro.",
        *_absatz(name, 12, versatz=3),
    ]


def _absatz(thema: str, anzahl: int, versatz: int = 0) -> list[str]:
    """Fuellzeilen zu einem Thema - gleichmaessig lang, gut abzaehlbar."""
    muster = [
        f"Der Abschnitt {thema} regelt die Zusammenarbeit der Vertragsparteien.",
        f"Zum Bereich {thema} gehoeren die nachfolgend genannten Festlegungen.",
        f"Abweichungen im Bereich {thema} beduerfen einer gesonderten Abrede.",
        f"Die Festlegungen zu {thema} gelten fuer die gesamte Vertragsdauer.",
        f"Ergaenzende Regelungen zu {thema} stehen in der jeweiligen Anlage.",
        f"Bei Unklarheiten zu {thema} entscheidet die juengere Fassung.",
    ]
    return [muster[(i + versatz) % len(muster)] for i in range(anzahl)]


# Fuer E-18: bedarfsweises Rendern.
#
# 200 Seiten, die gesuchte Stelle auf Seite 180. Die Zahl ist nicht beliebig -
# sie ist der Fall, den der Auftraggeber beschrieben hat. Ein Betrachter, der
# alle Seiten zeichnet, muesste dafuer 179 Seiten rendern, die niemand ansieht.
#
# "Notfallkennung" kommt im gesamten Dokument genau einmal vor. Jede Seite
# traegt ihre Nummer im Fuelltext, damit die Suche Seiten nicht verwechselt.
GROSS_SEITEN = 200

#: Seitenzahl der Fixture fuer "zu viele Seiten".
#:
#: Muss ueber ``MAX_PAGES_PER_PDF`` liegen (Standard 400, siehe E-30). Wird die
#: Grenze angehoben, muss diese Zahl mitwachsen -- darauf verlaesst sich aber
#: niemand: `tests/test_seitengrenze.py` prueft den Abstand und wird rot, statt
#: dass der QA-Fall still unbrauchbar wird. Genau das war bei QA-15 passiert,
#: als E-30 die Grenze von 200 auf 400 hob (F-38).
ZU_VIELE_SEITEN = 401
GROSS_FACT = "Die Notfallkennung des Reaktorblocks lautet sieben-vier-zwei."
GROSS_FACT_PAGE = 180
GROSS_QUESTION = "Wie lautet die Notfallkennung?"


RAG_PAGES = [
    [
        "Abschnitt eins behandelt den Lieferumfang.",
        *_absatz("Lieferumfang", 16),
        "Der Lieferumfang umfasst die Software sowie die Dokumentation.",
        *_absatz("Lieferumfang", 15, versatz=3),
    ],
    [
        "Abschnitt zwei behandelt die Laufzeit.",
        *_absatz("Laufzeit", 16),
        RAG_FACT,
        *_absatz("Laufzeit", 15, versatz=3),
    ],
    [
        "Abschnitt drei behandelt die Haftung.",
        *_absatz("Haftung", 16),
        "Die Haftung ist auf den Auftragswert begrenzt.",
        *_absatz("Haftung", 15, versatz=3),
    ],
]


# --- Fixture fuer mehrspaltigen Satz (F-52) ----------------------------------
#
# Eine Seite je Fall. Die ersten beiden Zahlen jeder Spalte sind ihr linker Rand
# und ihre Breite in Punkt; die Tests pruefen Markierungen gegen genau diese
# Masse und nicht gegen das, was die Extraktion fuer eine Spalte haelt.
SPALTE_LINKS = (60.0, 225.0)
SPALTE_RECHTS = (315.0, 225.0)
DREI_SPALTEN = ((50.0, 150.0), (222.0, 150.0), (394.0, 150.0))

SEITE_ZWEISPALTIG = 1
SEITE_ZAHLENTABELLE = 2
SEITE_TABELLE_NEBEN_TEXT = 3
SEITE_TEXTTABELLE = 4
SEITE_VERSETZT = 5
SEITE_DREISPALTIG = 6
SEITE_UNTERBROCHEN = 7
SEITE_ENGE_TEXTTABELLE = 8
SEITE_VERZEICHNIS = 9
SEITE_AUFZAEHLUNG = 10
SEITE_KURZE_LUECKE = 11
SEITE_PROGNOSETABELLE = 12

SPALTEN_FACT = "Die Umschulung zum Lokfuehrer dauert vierunddreissig Wochen."

_QUERTEXT = (
    "Diese Zeile laeuft ueber die gesamte Breite der Seite und gehoert zu keiner der Spalten."
)
_QUERTEXT_UNTEN = (
    "Auch diese Schlusszeile reicht quer ueber die Seite und steht hinter beiden Spalten unten."
)


def _fliesstext(thema: str, saetze: int) -> str:
    muster = [
        f"Der Bereich {thema} wurde im Berichtsjahr deutlich ausgebaut und neu geordnet.",
        f"Zustaendig fuer {thema} ist weiterhin die zentrale Leitung in Frankfurt.",
        f"Viele Beschaeftigte haben Angebote rund um {thema} mehrfach genutzt.",
        f"Kuenftig soll {thema} staerker mit den Regionen abgestimmt werden.",
    ]
    return " ".join(muster[i % len(muster)] for i in range(saetze))


SPALTENTEXT = {
    "links": f"{_fliesstext('Akademie', 7)} {SPALTEN_FACT} {_fliesstext('Akademie', 7)}",
    "rechts": _fliesstext("Fuhrpark", 15),
    "mitte": _fliesstext("Werkstatt", 9),
}

#: Beschriftung und Zahlen stehen weit auseinander. Die Luecke dazwischen sieht
#: aus wie eine Gasse zwischen zwei Textspalten und ist keine. Die Unterposten
#: beginnen klein wie ein Satz, der aus der Zeile darueber weiterlaeuft.
ZAHLENTABELLE = [
    ("Umsatz im Konzern in Mio. EUR", "26.985", "26.203", "+782"),
    ("Ergebnis vor Steuern in Mio. EUR", "5.349", "-764", "+6.113"),
    ("Schulden per 31.12. in Mio. EUR", "20.694", "32.574", "-11.880"),
    ("Investitionen brutto in Mio. EUR", "21.854", "18.247", "+3.607"),
    ("davon im Ausland in Mio. EUR", "219.152", "225.560", "-6.408"),
    ("davon im Fernverkehr in Mio.", "135,8", "133,4", "+2,4"),
    ("davon in der ersten Klasse", "47,9", "47,0", "+0,9"),
    ("Strecken im Netz in Kilometern", "33.469", "33.450", "+19"),
]

#: Ohne die Unterposten: Neben Fliesstext muss die Tabelle allein daran zu
#: erkennen sein, dass ihre Zeilen auf eine Zahl enden.
SCHMALE_TABELLE = [zeile for zeile in ZAHLENTABELLE if not zeile[0].startswith("davon")]

#: Hinter dem Ist-Wert steht eine Prognose mit Vergleichszeichen. Die Zeilen
#: enden links davon schon auf eine Zahl und saehen allein wie eine Tabelle aus.
#: Die Prognosen sind gleich lang, sonst begaennen sie nicht buendig.
PROGNOSETABELLE = [
    ("Umsatz bereinigt in Mrd. EUR", "26,2", ">27", "27,0"),
    ("Ergebnis bereinigt in Mrd. EUR", "-0,3", ">10", "10,3"),
    ("Personalaufwandsquote in %", "51,6", "<53", "52,4"),
    ("Rendite auf das Kapital in %", "-0,6", ">12", "12,6"),
    ("Tilgungsdeckung in %", "6,0", ">11", "13,4"),
]

#: Zwei Textspalten, die zeilenweise zusammengehoeren.
TEXTTABELLE = [
    ("Beginn der Laufzeit", "erster Januar des naechsten Jahres"),
    ("Ende der Laufzeit", "letzter Tag im dritten Jahr"),
    ("Ort der Leistung", "Werk Nord in der Hansestadt Hamburg"),
    ("Art der Abrechnung", "monatlich nach dem tatsaechlichen Aufwand"),
    ("Form der Kuendigung", "schriftlich mit eigenhaendiger Unterschrift"),
    ("Sitz des Gerichts", "Landgericht am Standort des Auftraggebers"),
    ("Sprache des Vertrags", "Deutsch mit einer englischen Uebersetzung"),
    ("Dauer der Gewaehr", "zwei Jahre ab der gemeinsamen Abnahme"),
]


#: Links steht eine Nummer oder ein Buchstabe, rechts der Text dazu.
VERZEICHNIS = [
    (str(seite), titel)
    for seite, titel in (
        (29, "Lage des Konzerns im Berichtsjahr"),
        (37, "Grundlagen der Berichterstattung"),
        (44, "Strategie und ihre Umsetzung"),
        (53, "Verlauf des Geschaefts im Inland"),
        (71, "Entwicklung der einzelnen Felder"),
        (124, "Chancen und Risiken im Ausblick"),
    )
]
AUFZAEHLUNG = [
    (f"{buchstabe})", satz)
    for buchstabe, satz in zip(
        "abcdef",
        (
            "die Lieferung der vereinbarten Unterlagen",
            "die Einweisung der Beschaeftigten vor Ort",
            "die laufende Pflege der Datenbestaende",
            "die Teilnahme an den Besprechungen",
            "die Meldung von Stoerungen im Betrieb",
            "die Rueckgabe aller Schluessel am Ende",
        ),
        strict=True,
    )
]


#: Drei Zeilen mit einer Luecke an derselben Stelle sind noch keine Spalten.
KURZE_LUECKE = [
    ("der Betrag wird ueberwiesen", "bis zum Ende des Monats"),
    ("auf das genannte Konto", "bei der Bank in Hamburg"),
    ("und danach schriftlich bestaetigt", "durch die Leitung vor Ort"),
]


def _page(c: canvas.Canvas, lines: list[str], *, leading: int = 28, size: int = 12) -> None:
    # Reportlab zeichnet klaglos auch unterhalb des Seitenrands. Der Text
    # steht dann im PDF, ist aber nicht sichtbar - und die Extraktion liefert
    # dafuer Koordinaten ausserhalb der Seite. Das ist hier schon einmal
    # passiert und blieb zunaechst unbemerkt (F-10).
    letzte = A4[1] - 80 - (len(lines) - 1) * leading
    if letzte < 40:
        raise ValueError(
            f"{len(lines)} Zeilen bei Abstand {leading} laufen unten aus der Seite "
            f"(letzte Grundlinie bei y={letzte:.0f})"
        )

    c.setFont("Helvetica", size)
    y = A4[1] - 80
    for line in lines:
        c.drawString(72, y, line)
        y -= leading
    c.showPage()


def build_simple(path: Path) -> None:
    """Eine normale Seite mit genau einem Zielsatz."""
    c = canvas.Canvas(str(path), pagesize=A4)
    _page(c, [*FILLER, TARGET, *FILLER])
    c.save()


def build_duplicate(path: Path) -> None:
    """Derselbe Satz zweimal, oben und unten, klar getrennt."""
    c = canvas.Canvas(str(path), pagesize=A4)
    _page(c, [DUPLICATE, *FILLER, *FILLER, *FILLER, DUPLICATE])
    c.save()


def build_multipage(path: Path) -> None:
    """Zwei Seiten - fuer die Pruefung, dass Chunks Seiten nicht mischen."""
    c = canvas.Canvas(str(path), pagesize=A4)
    _page(c, [*FILLER, "Seite eins enthaelt den Begriff Alpha.", *FILLER])
    _page(c, [*FILLER, "Seite zwei enthaelt den Begriff Beta.", *FILLER])
    c.save()


def build_rag(path: Path) -> None:
    """Drei Seiten mit je eigenem Thema - fuer den Durchlauf bis zur Antwort."""
    c = canvas.Canvas(str(path), pagesize=A4)
    for lines in RAG_PAGES:
        _page(c, lines, leading=20, size=10)
    c.save()


def spaltenzeilen(text: str, spalte: tuple[float, float], size: float = 9) -> list[str]:
    """Der Umbruch, wie er in der Fixture steht -- die Tests brauchen denselben."""
    return simpleSplit(text, "Helvetica", size, spalte[1])


def _spalte(
    c: canvas.Canvas, text: str, spalte: tuple[float, float], oben: float, size: float = 9
) -> float:
    """Setzt Text in eine Spalte, liefert die Hoehe unter der letzten Zeile."""
    c.setFont("Helvetica", size)
    y = oben
    for zeile in spaltenzeilen(text, spalte, size):
        if y < 40:
            raise ValueError("Die Spalte laeuft unten aus der Seite")
        c.drawString(spalte[0], y, zeile)
        y -= 13
    return y


def _quer(c: canvas.Canvas, text: str, y: float) -> None:
    c.setFont("Helvetica", 11)
    if 60 + stringWidth(text, "Helvetica", 11) < SPALTE_RECHTS[0] + 100:
        raise ValueError("Die Querzeile ist zu kurz, um beide Spalten zu ueberspannen")
    c.drawString(60, y, text)


def build_spalten(path: Path) -> None:
    """Mehrspaltiger Satz und die Tabellen, die ihm zum Verwechseln aehnlich sehen."""
    c = canvas.Canvas(str(path), pagesize=A4)

    # 1: zwei Spalten auf gemeinsamer Grundlinie, darueber und darunter quer
    _quer(c, _QUERTEXT, 780)
    unten = min(
        _spalte(c, SPALTENTEXT["links"], SPALTE_LINKS, 740),
        _spalte(c, SPALTENTEXT["rechts"], SPALTE_RECHTS, 740),
    )
    _quer(c, _QUERTEXT_UNTEN, unten - 20)
    c.showPage()

    # 2: eine seitenbreite Zahlentabelle
    _quer(c, _QUERTEXT, 780)
    c.setFont("Helvetica", 9)
    for i, (name, *zahlen) in enumerate(ZAHLENTABELLE):
        c.drawString(60, 740 - i * 16, name)
        for rechter_rand, zahl in zip((380, 460, 540), zahlen, strict=True):
            c.drawRightString(rechter_rand, 740 - i * 16, zahl)
    c.showPage()

    # 3: eine Tabelle schmal in der linken Spalte, rechts Fliesstext
    c.setFont("Helvetica", 9)
    for i, (name, *zahlen) in enumerate(SCHMALE_TABELLE):
        c.drawString(60, 740 - i * 13, name)
        c.drawRightString(245, 740 - i * 13, zahlen[0])
        c.drawRightString(285, 740 - i * 13, zahlen[1])
    _spalte(c, SPALTENTEXT["rechts"], SPALTE_RECHTS, 740)
    c.showPage()

    # 4: Tabelle, deren zweite Spalte aus Text besteht
    _quer(c, _QUERTEXT, 780)
    c.setFont("Helvetica", 9)
    for i, (name, wert) in enumerate(TEXTTABELLE):
        c.drawString(60, 740 - i * 16, name)
        c.drawString(SPALTE_RECHTS[0], 740 - i * 16, wert)
    c.showPage()

    # 5: zwei Spalten, deren Zeilen um eine halbe Zeile versetzt stehen
    _spalte(c, SPALTENTEXT["links"], SPALTE_LINKS, 740)
    _spalte(c, SPALTENTEXT["rechts"], SPALTE_RECHTS, 734)
    c.showPage()

    # 6: drei Spalten
    for spalte, text in zip(
        DREI_SPALTEN, (_fliesstext("Akademie", 9), SPALTENTEXT["mitte"],
                       _fliesstext("Fuhrpark", 9)), strict=True
    ):
        _spalte(c, text, spalte, 740, size=8)
    c.showPage()

    # 7: zwei Spalten, eine Querzeile, wieder zwei Spalten
    _spalte(c, _fliesstext("Akademie", 6), SPALTE_LINKS, 740)
    _spalte(c, _fliesstext("Fuhrpark", 6), SPALTE_RECHTS, 740)
    _quer(c, _QUERTEXT, 540)
    _spalte(c, _fliesstext("Werkstatt", 6), SPALTE_LINKS, 500)
    _spalte(c, _fliesstext("Bahnhof", 6), SPALTE_RECHTS, 500)
    c.showPage()

    # 8: wie 4, aber die Werte beginnen dicht hinter der laengsten Beschriftung.
    #    Die Beschriftungen fuellen ihre Spalte dann fast wie Fliesstext.
    c.setFont("Helvetica", 9)
    laengste = max(stringWidth(name, "Helvetica", 9) for name, _ in TEXTTABELLE)
    for i, (name, wert) in enumerate(TEXTTABELLE):
        c.drawString(60, 740 - i * 13, name)
        c.drawString(60 + laengste + 12, 740 - i * 13, wert)
    c.showPage()

    # 9 und 10: Inhaltsverzeichnis und Aufzaehlung, Kennung links vom Text
    for eintraege in (VERZEICHNIS, AUFZAEHLUNG):
        c.setFont("Helvetica", 9)
        for i, (kennung, text) in enumerate(eintraege):
            c.drawString(60, 740 - i * 16, kennung)
            c.drawString(100, 740 - i * 16, text)
        c.showPage()

    # 11: eine Luecke an derselben Stelle, aber nur ueber drei Zeilen
    c.setFont("Helvetica", 9)
    for i, (vorn, hinten) in enumerate(KURZE_LUECKE):
        c.drawString(60, 740 - i * 13, vorn)
        c.drawString(SPALTE_RECHTS[0], 740 - i * 13, hinten)
    c.showPage()

    # 12: Tabelle mit Vergleichszeichen vor einem Teil der Zahlen
    c.setFont("Helvetica", 9)
    for i, (name, *zahlen) in enumerate(PROGNOSETABELLE):
        c.drawString(60, 740 - i * 13, name)
        for rechter_rand, zahl in zip((245, 285, 325), zahlen, strict=True):
            c.drawRightString(rechter_rand, 740 - i * 13, zahl)
    c.showPage()

    c.save()


def build_folgefrage(path: Path) -> None:
    """Ein Bauteil je Seite - fuer den Versuch mit Folgefragen."""
    c = canvas.Canvas(str(path), pagesize=A4)
    for name, genitiv, preis, intervall in BAUTEILE:
        _page(c, _bauteilseite(name, genitiv, preis, intervall), leading=20, size=10)
    c.save()


def build_folgefrage_eval(
    path: Path,
    bauteile: list[tuple[str, str, str, str]] | None = None,
    ohne_preis: tuple[str, ...] = (),
) -> None:
    """Die Fixture der E-21-Evaluation, in drei Auspraegungen.

    ``bauteile`` erlaubt die geaenderte Fassung, ``ohne_preis`` laesst den
    Preissatz der genannten Bauteile weg - das ist der Fall "Information ist
    nach der Neuindexierung nicht mehr da". Alles andere bleibt gleich, damit
    sich nur die eine Angabe unterscheidet und eine Abweichung in der Messung
    nicht auch an einer anderen Stelle liegen kann.
    """
    c = canvas.Canvas(str(path), pagesize=A4)
    for name, genitiv, preis, intervall in bauteile or EVAL_BAUTEILE:
        zeilen = _bauteilseite(name, genitiv, preis, intervall)
        if name in ohne_preis:
            zeilen = [z for z in zeilen if not z.startswith(f"Der Austausch {genitiv} kostet")]
        _page(c, zeilen, leading=20, size=10)
    c.save()


def build_zu_viele_seiten(path: Path) -> None:
    """Ein Dokument oberhalb von ``MAX_PAGES_PER_PDF`` -- fuer QA-15.

    Bewusst schlank: Diese Seiten werden nie extrahiert. Die Seitenzahl wird
    **vor** dem Extrahieren geprueft (`test_seitenzahl_extrahiert_nicht`), das
    ist ja gerade der Zweck der Grenze. Eine Zeile je Seite genuegt und haelt
    die Datei klein.
    """
    c = canvas.Canvas(str(path), pagesize=A4)
    for nummer in range(1, ZU_VIELE_SEITEN + 1):
        _page(c, [f"Seite {nummer} von {ZU_VIELE_SEITEN}."])
    c.save()


def build_gross(path: Path) -> None:
    """200 Seiten mit der gesuchten Stelle auf Seite 180 (E-18).

    Jede Seite ist dicht genug beschrieben, dass sie in mehrere Chunks
    zerfaellt. Sonst waere die Markierung automatisch seitenfuellend und der
    Test koennte nicht unterscheiden, ob die *Stelle* getroffen wurde.
    """
    c = canvas.Canvas(str(path), pagesize=A4)
    for nummer in range(1, GROSS_SEITEN + 1):
        thema = f"Anhang {nummer}"
        zeilen = [f"{thema} der Betriebsanleitung.", *_absatz(thema, 8)]
        if nummer == GROSS_FACT_PAGE:
            zeilen.append(GROSS_FACT)
        zeilen.extend(_absatz(thema, 8, versatz=3))
        _page(c, zeilen, leading=20, size=10)
    c.save()


def build_rotated(src: Path, path: Path, angle: int = 90) -> None:
    """Dieselbe Seite wie simple.pdf, aber mit /Rotate."""
    reader = PdfReader(str(src))
    writer = PdfWriter()
    page = reader.pages[0]
    page.rotate(angle)
    writer.add_page(page)
    with path.open("wb") as fh:
        writer.write(fh)


def build_rotated_cropbox(src: Path, path: Path, angle: int = 90) -> None:
    """Rotation und versetzte CropBox kombiniert - der unangenehmste Fall."""
    reader = PdfReader(str(src))
    writer = PdfWriter()
    page = reader.pages[0]
    media = page.mediabox
    page.cropbox.lower_left = (float(media.left) + 40, float(media.bottom) + 90)
    page.cropbox.upper_right = (float(media.right) - 25, float(media.top) - 15)
    page.rotate(angle)
    writer.add_page(page)
    with path.open("wb") as fh:
        writer.write(fh)


def build_cropbox(src: Path, path: Path) -> None:
    """Dieselbe Seite, aber mit einer gegenueber der MediaBox versetzten CropBox.

    Der Versatz ist bewusst unsymmetrisch, damit ein vertauschtes
    Links/Unten-Paar im Test auffaellt.
    """
    reader = PdfReader(str(src))
    writer = PdfWriter()
    page = reader.pages[0]
    media = page.mediabox
    page.cropbox.lower_left = (float(media.left) + 40, float(media.bottom) + 90)
    page.cropbox.upper_right = (float(media.right) - 25, float(media.top) - 15)
    writer.add_page(page)
    with path.open("wb") as fh:
        writer.write(fh)


def build_outside_cropbox(path: Path) -> None:
    """Eine Seite, deren untere Haelfte ausserhalb der CropBox liegt.

    Genau das macht eine CropBox aus: Der Inhalt existiert weiter, wird aber
    nicht angezeigt. Ein Betrachter zeigt die verborgenen Zeilen nicht - also
    darf man dort auch nichts markieren und schon gar nicht daraus zitieren.
    """
    c = canvas.Canvas(str(path), pagesize=A4)
    _page(
        c,
        [
            "Diese Zeile ist sichtbar und steht oben.",
            "Auch diese Zeile liegt im angezeigten Bereich.",
            *FILLER,
            # Ab hier unterhalb der CropBox-Unterkante.
            "Verborgen hinter der Beschnittkante steht Pangalaktik.",
            "Ebenfalls unsichtbar bleibt dieser Hinweis auf Pangalaktik.",
        ],
        leading=90,
    )
    c.save()

    reader = PdfReader(str(path))
    writer = PdfWriter()
    page = reader.pages[0]
    media = page.mediabox
    # Untere 400 Punkte abschneiden - dort stehen die letzten beiden Zeilen.
    page.cropbox.lower_left = (float(media.left), float(media.bottom) + 400)
    page.cropbox.upper_right = (float(media.right), float(media.top))
    writer.add_page(page)
    with path.open("wb") as fh:
        writer.write(fh)


def build_no_text(path: Path) -> None:
    """Seite ohne extrahierbaren Text - steht fuer ein gescanntes PDF."""
    c = canvas.Canvas(str(path), pagesize=A4)
    c.rect(100, 400, 300, 200, stroke=1, fill=0)
    c.showPage()
    c.save()


def main() -> None:
    simple = HERE / "simple.pdf"
    build_simple(simple)
    build_duplicate(HERE / "duplicate.pdf")
    build_multipage(HERE / "multipage.pdf")
    build_rag(HERE / "rag.pdf")
    build_spalten(HERE / "spalten.pdf")
    build_folgefrage(HERE / "folgefrage.pdf")
    build_folgefrage_eval(HERE / "folgefrage_eval.pdf")
    build_folgefrage_eval(
        HERE / "folgefrage_eval_geaendert.pdf", bauteile=EVAL_BAUTEILE_GEAENDERT
    )
    build_folgefrage_eval(HERE / "folgefrage_eval_entfallen.pdf", ohne_preis=("Druckventil",))
    build_gross(HERE / "gross.pdf")
    build_zu_viele_seiten(HERE / "zu_viele_seiten.pdf")
    for angle in (90, 180, 270):
        build_rotated(simple, HERE / f"rotated_{angle}.pdf", angle)
    build_cropbox(simple, HERE / "cropbox.pdf")
    build_rotated_cropbox(simple, HERE / "rotated_cropbox.pdf")
    build_outside_cropbox(HERE / "outside_cropbox.pdf")
    build_no_text(HERE / "no_text.pdf")
    (HERE / "broken.pdf").write_bytes(b"%PDF-1.7\nnicht wirklich ein PDF\n")
    print("Fixtures erzeugt in", HERE)


if __name__ == "__main__":
    main()
