"""Mehrspaltiger Satz: gelesen wird Spalte fuer Spalte, nicht quer hinueber (F-52).

Der Fehler war still. Jedes Wort stand richtig im Index und jedes Rechteck
umschloss genau die Woerter seines Chunks -- nur gehoerten sie zu zwei
verschiedenen Texten. Geprueft wird deshalb gegen die Masse und den Wortlaut der
Fixture und nicht gegen das, was die Extraktion selbst fuer eine Spalte haelt.

Die zweite Haelfte sichert das Gegenteil ab: Tabellen haben dieselben Luecken wie
Spalten und muessen zeilenweise gelesen bleiben.
"""

from __future__ import annotations

import io
from collections import Counter

import pdfplumber
import pytest
from pypdf import PdfReader, PdfWriter

from app.pdf.chunking import chunk_page
from app.pdf.extract import ExtractedPage, extract_pages
from app.pdf.spalten import Wortlage, lesereihenfolge
from tests.fixtures.make_fixtures import (
    _QUERTEXT,
    _QUERTEXT_UNTEN,
    A4_WIDTH,
    AUFZAEHLUNG,
    DREI_SPALTEN,
    KURZE_LUECKE,
    PROGNOSETABELLE,
    SCHMALE_TABELLE,
    SEITE_AUFZAEHLUNG,
    SEITE_DREISPALTIG,
    SEITE_ENGE_TEXTTABELLE,
    SEITE_KURZE_LUECKE,
    SEITE_PROGNOSETABELLE,
    SEITE_TABELLE_NEBEN_TEXT,
    SEITE_TEXTTABELLE,
    SEITE_UNTERBROCHEN,
    SEITE_VERSETZT,
    SEITE_VERZEICHNIS,
    SEITE_ZAHLENTABELLE,
    SEITE_ZWEISPALTIG,
    SPALTE_LINKS,
    SPALTE_RECHTS,
    SPALTEN_FACT,
    SPALTENTEXT,
    TEXTTABELLE,
    VERZEICHNIS,
    ZAHLENTABELLE,
    _fliesstext,
    spaltenzeilen,
)


@pytest.fixture(scope="module")
def seiten(_ensure_fixtures) -> dict[int, ExtractedPage]:
    from tests.conftest import FIXTURE_DIR

    return {p.number: p for p in extract_pages(FIXTURE_DIR / "spalten.pdf")}


def _block(text: str, spalte: tuple[float, float], size: float = 9) -> str:
    return "\n".join(spaltenzeilen(text, spalte, size))


LINKS = _block(SPALTENTEXT["links"], SPALTE_LINKS)
RECHTS = _block(SPALTENTEXT["rechts"], SPALTE_RECHTS)


# --- Spalten werden getrennt gelesen ----------------------------------------


def test_zwei_spalten_werden_nacheinander_gelesen(seiten):
    """Quer, links, rechts, quer -- vollstaendig und in dieser Reihenfolge."""
    assert seiten[SEITE_ZWEISPALTIG].text == "\n".join(
        [_QUERTEXT, LINKS, RECHTS, _QUERTEXT_UNTEN]
    )


def test_versetzte_grundlinien_verschraenken_die_spalten_nicht(seiten):
    """Hier steht nie ein linkes und ein rechtes Wort auf derselben Zeile.

    Wer Spalten nur an Zeilen erkennt, die beide Seiten fuellen, liest diese
    Seite abwechselnd links und rechts.
    """
    assert seiten[SEITE_VERSETZT].text == f"{LINKS}\n{RECHTS}"


def test_drei_spalten(seiten):
    texte = (_fliesstext("Akademie", 9), SPALTENTEXT["mitte"], _fliesstext("Fuhrpark", 9))
    assert seiten[SEITE_DREISPALTIG].text == "\n".join(
        _block(text, spalte, 8) for text, spalte in zip(texte, DREI_SPALTEN, strict=True)
    )


def test_eine_querzeile_trennt_die_abschnitte(seiten):
    """Sonst stuende der untere linke Text vor dem oberen rechten."""
    assert seiten[SEITE_UNTERBROCHEN].text == "\n".join(
        [
            _block(_fliesstext("Akademie", 6), SPALTE_LINKS),
            _block(_fliesstext("Fuhrpark", 6), SPALTE_RECHTS),
            _QUERTEXT,
            _block(_fliesstext("Werkstatt", 6), SPALTE_LINKS),
            _block(_fliesstext("Bahnhof", 6), SPALTE_RECHTS),
        ]
    )


@pytest.mark.parametrize("winkel", [90, 180, 270])
def test_drehung_aendert_die_lesereihenfolge_nicht(fixture_path, seiten, winkel):
    """Spalten liegen im ungedrehten Raum nebeneinander, im Anzeigeraum bei 90
    Grad uebereinander. Gesucht werden muss vor dem Zurueckdrehen."""
    writer = PdfWriter()
    for page in PdfReader(fixture_path("spalten.pdf")).pages:
        page.rotate(winkel)
        writer.add_page(page)
    puffer = io.BytesIO()
    writer.write(puffer)

    gedreht = extract_pages(puffer.getvalue())
    assert [p.rotation for p in gedreht] == [winkel] * len(seiten)
    assert [p.text for p in gedreht] == [seiten[p.number].text for p in gedreht]


# --- Die Markierung -----------------------------------------------------------


def test_die_markierung_bleibt_in_der_spalte_des_belegs(seiten):
    """Der gemeldete Fall: Der Beleg stand links, markiert war die ganze Zeile."""
    page = seiten[SEITE_ZWEISPALTIG]
    treffer = [
        c for c in chunk_page(page) if " ".join(c.content.split()).count(SPALTEN_FACT)
    ]
    assert treffer, "Der Satz steht in keinem Chunk am Stueck"

    links, breite = SPALTE_LINKS
    for chunk in treffer:
        assert "Fuhrpark" not in chunk.content
        for r in chunk.rects:
            assert r.x * A4_WIDTH >= links - 0.5
            assert (r.x + r.w) * A4_WIDTH <= links + breite + 0.5

        # Nach unten abgegrenzt: Der Satz selbst muss markiert sein. Ein leeres
        # oder zu schmales Rechteck bestuende die Pruefung darueber ebenso.
        erstes = next(w for w in page.words if w.text == "Umschulung")
        assert any(
            r.x <= erstes.rect.x + 1e-6
            and r.y <= erstes.rect.y + 1e-6
            and r.x + r.w >= erstes.rect.x + erstes.rect.w - 1e-6
            and r.y + r.h >= erstes.rect.y + erstes.rect.h - 1e-6
            for r in chunk.rects
        )


# --- Tabellen bleiben zeilenweise -------------------------------------------


def test_zahlentabelle_behaelt_ihre_zeilen(seiten):
    """Geteilt stuenden erst alle Beschriftungen da und dann alle Zahlen."""
    assert seiten[SEITE_ZAHLENTABELLE].text == "\n".join(
        [_QUERTEXT, *(" ".join(zeile) for zeile in ZAHLENTABELLE)]
    )


def test_texttabelle_behaelt_ihre_zeilen(seiten):
    """Ohne Zahlen, an denen man sie erkennen koennte."""
    assert seiten[SEITE_TEXTTABELLE].text == "\n".join(
        [_QUERTEXT, *(" ".join(zeile) for zeile in TEXTTABELLE)]
    )


def test_enge_texttabelle_behaelt_ihre_zeilen(seiten):
    """Die Breite der Beschriftungen verraet hier nicht, dass es eine Tabelle ist."""
    assert seiten[SEITE_ENGE_TEXTTABELLE].text == "\n".join(
        " ".join(zeile) for zeile in TEXTTABELLE
    )


@pytest.mark.parametrize(
    "nummer, eintraege",
    [(SEITE_VERZEICHNIS, VERZEICHNIS), (SEITE_AUFZAEHLUNG, AUFZAEHLUNG)],
    ids=["verzeichnis", "aufzaehlung"],
)
def test_kennung_bleibt_bei_ihrem_text(seiten, nummer, eintraege):
    """Seitenzahlen im Inhaltsverzeichnis, Buchstaben vor Aufzaehlungspunkten."""
    assert seiten[nummer].text == "\n".join(" ".join(e) for e in eintraege)


def test_drei_zeilen_mit_luecke_sind_keine_spalten(seiten):
    """Knapp unter der Grenze. Darueber liegt jede andere Seite dieser Fixture."""
    assert seiten[SEITE_KURZE_LUECKE].text == "\n".join(" ".join(z) for z in KURZE_LUECKE)


def test_vergleichszeichen_zerreissen_keine_tabelle(seiten):
    """Der Fall von GB2025 S. 62: ">27" galt nicht als Zahl, "26,2" davor schon."""
    assert seiten[SEITE_PROGNOSETABELLE].text == "\n".join(
        " ".join(zeile) for zeile in PROGNOSETABELLE
    )


def _gesetzt(zellen: list[tuple[float, str]], anzahl: int = 5) -> list[list[Wortlage]]:
    """Gleichartige Zeilen aus Zellen an festen Stellen, ohne Umweg ueber ein PDF.

    Die Schriften der Fixtures kennen weder den Ziffernstrich noch "\u2265".
    """
    zeile = []
    for x, zelle in zellen:
        for wort in zelle.split():
            zeile.append((wort, x, x + 0.008 * len(wort)))
            x += 0.008 * len(wort) + 0.005
    return [
        [Wortlage(text, x0, x1, i * len(zeile) + j) for j, (text, x0, x1) in enumerate(zeile)]
        for i in range(anzahl)
    ]


@pytest.mark.parametrize(
    "zelle",
    [">27", "<53", "\u226540", "\u22642,5", "\u2012224", "\u2212224", "\u2012", "> 47", "~ 70",
     "63\u201267", "40\u201343, 53\u201358", "12/2023", "08/2024\u201308/2025", "9,3 / 1,8"],
)
def test_schreibweisen_von_zahlen_halten_die_zeile_zusammen(zelle):
    """Alle stammen aus den drei Geschaeftsberichten, an denen F-52 gemessen ist."""
    zeilen = _gesetzt([(0.1, "Umsatz im Konzern"), (0.4, "26,2"), (0.5, zelle)])
    assert lesereihenfolge(zeilen) == zeilen


def test_ein_zeitraum_am_ende_macht_die_beschriftung_nicht_zur_tabelle():
    """Sonst stuenden erst alle Darlehen da und danach alle Betraege."""
    zeilen = _gesetzt([(0.1, "Bankdarlehen 2023\u20132026"), (0.5, "EUR 2,5")])
    assert lesereihenfolge(zeilen) == zeilen


def test_ein_spiegelstrich_ist_keine_zahl():
    """Er steht mit Abstand vor seinem Text, wie eine Zelle fuer sich.

    Geprueft wird der Wortlaut und nicht die Zahl der Zeilen: Gilt der Strich als
    Zahl, wird trotzdem geteilt, nur eine Spalte weiter rechts hinter ihm.
    """
    links, rechts = "weiter im selben Satz wie zuvor", "Dienstleistungen Dritter"
    zeilen = _gesetzt([(0.1, links), (0.5, "\u2014"), (0.54, rechts)])
    gelesen = [" ".join(w.text for w in zeile) for zeile in lesereihenfolge(zeilen)]
    assert gelesen == [links] * len(zeilen) + [f"\u2014 {rechts}"] * len(zeilen)


def test_tabelle_neben_fliesstext_wird_getrennt_und_bleibt_heil(seiten):
    """Der Fall aus AP-M3: Tabellenzeilen und Saetze lagen ineinander."""
    tabelle = "\n".join(
        f"{name} {erste} {zweite}" for name, erste, zweite, _ in SCHMALE_TABELLE
    )
    assert seiten[SEITE_TABELLE_NEBEN_TEXT].text == f"{tabelle}\n{RECHTS}"


# --- Nichts geht verloren ------------------------------------------------------


def test_umordnen_verliert_und_verdoppelt_kein_wort(fixture_path, seiten):
    with pdfplumber.open(fixture_path("spalten.pdf")) as pdf:
        assert len(pdf.pages) == len(seiten)
        for nummer, roh in enumerate(pdf.pages, start=1):
            erwartet = Counter(w["text"] for w in roh.extract_words())
            assert Counter(w.text for w in seiten[nummer].words) == erwartet


def test_offsets_stimmen_nach_dem_umordnen(seiten):
    for page in seiten.values():
        assert page.words
        for w in page.words:
            assert page.text[w.start : w.end] == w.text
