"""Tests fuer die Textextraktion mit Positionsdaten.

Die Testmatrix deckt genau die Faelle ab, in denen Zitat-Navigation
erfahrungsgemaess still danebenliegt: gedrehte Seiten, eine gegenueber der
MediaBox versetzte CropBox, und derselbe Satz mehrfach auf einer Seite.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.pdf.extract import (
    NoExtractableTextError,
    PdfExtractionError,
    Rect,
    clip_to_page,
    extract_pages,
)
from tests.fixtures.make_fixtures import A4_WIDTH, DUPLICATE, TARGET

FIXTURES = Path(__file__).parent / "fixtures"

ALL_ROTATIONS = ["simple.pdf", "rotated_90.pdf", "rotated_180.pdf", "rotated_270.pdf"]


# --- Grundlagen ------------------------------------------------------------

def test_seitentext_enthaelt_zielsatz(fixture_path):
    (page,) = extract_pages(fixture_path("simple.pdf"))
    assert TARGET in page.text
    assert page.number == 1


def test_wort_offsets_zeigen_auf_denselben_text(fixture_path):
    """Jedes Wort muss an seinem Offset exakt wiederzufinden sein.

    Das ist die Kerninvariante: wenn sie haelt, kann die Abbildung
    Offset -> Wort -> Rechteck nicht gedriftet sein.
    """
    (page,) = extract_pages(fixture_path("simple.pdf"))
    assert page.words
    for word in page.words:
        assert page.text[word.start:word.end] == word.text


@pytest.mark.parametrize("name", ALL_ROTATIONS)
def test_offset_invariante_haelt_bei_jeder_rotation(fixture_path, name):
    (page,) = extract_pages(fixture_path(name))
    for word in page.words:
        assert page.text[word.start:word.end] == word.text


# --- Rotation --------------------------------------------------------------

@pytest.mark.parametrize("name", ALL_ROTATIONS)
def test_rotation_aendert_den_text_nicht(fixture_path, name):
    """Alle vier Rotationen muessen denselben Seitentext ergeben.

    pdfplumbers Default-Sortierung liefert bei gedrehten Seiten nicht die
    Lesereihenfolge. Dieser Test deckt genau das ab.
    """
    (expected,) = extract_pages(fixture_path("simple.pdf"))
    (actual,) = extract_pages(fixture_path(name))
    assert actual.text == expected.text


@pytest.mark.parametrize("name", ALL_ROTATIONS)
def test_rechtecke_liegen_bei_jeder_rotation_im_sichtbaren_bereich(fixture_path, name):
    (page,) = extract_pages(fixture_path(name))
    for word in page.words:
        r = word.rect
        assert 0.0 <= r.x <= 1.0, f"{word.text}: x={r.x}"
        assert 0.0 <= r.y <= 1.0, f"{word.text}: y={r.y}"
        assert 0.0 < r.w <= 1.0 and 0.0 < r.h <= 1.0
        assert r.x + r.w <= 1.0001 and r.y + r.h <= 1.0001


# --- CropBox ---------------------------------------------------------------

def test_cropbox_versatz_verschiebt_die_rechtecke(fixture_path):
    """Belegt, dass die CropBox beruecksichtigt wird.

    pdfplumber liefert Wortkoordinaten relativ zur MediaBox. Wuerde die
    Normalisierung das ignorieren, waeren die Rechtecke hier identisch mit
    denen der unbeschnittenen Seite - und im Betrachter versetzt.
    """
    (plain,) = extract_pages(fixture_path("simple.pdf"))
    (cropped,) = extract_pages(fixture_path("cropbox.pdf"))

    assert cropped.text == plain.text, "Beschnitt darf den Text nicht aendern"

    a, b = plain.words[0].rect, cropped.words[0].rect
    assert (a.x, a.y) != (b.x, b.y), (
        "Rechtecke sind identisch - die CropBox wird nicht beruecksichtigt"
    )

    # Unabhaengig nachgerechnet aus der bekannten Fixture-Geometrie, nicht aus
    # der Formel im Produktivcode abgeleitet: reportlab setzt die Glyphen exakt
    # bei x=72, die CropBox ist links um 40 pt und rechts um 25 pt eingerueckt.
    page_w = A4_WIDTH
    assert a.x == pytest.approx(72.0 / page_w, abs=1e-6)
    assert b.x == pytest.approx((72.0 - 40.0) / (page_w - 40.0 - 25.0), abs=1e-6)


def test_rotation_und_cropbox_kombiniert(fixture_path):
    (expected,) = extract_pages(fixture_path("simple.pdf"))
    (actual,) = extract_pages(fixture_path("rotated_cropbox.pdf"))
    assert actual.text == expected.text
    for word in actual.words:
        r = word.rect
        assert 0.0 <= r.x <= 1.0 and 0.0 <= r.y <= 1.0


def test_rotationsmathematik_stimmt_mit_pdfplumber_ueberein():
    """Kreuzvalidierung der eigenen Rotationsmathematik.

    Bei /Rotate 90 liefert pdfplumber selbst korrekte Koordinaten im
    Anzeigeraum (nur der Text ist bei 180/270 defekt). Hier wird geprueft,
    dass rotate_rect auf dasselbe Ergebnis kommt wie pdfplumber - also eine
    unabhaengige Bestaetigung der Transformation.
    """
    import pdfplumber

    with pdfplumber.open(FIXTURES / "rotated_90.pdf") as pdf:
        page = pdf.pages[0]
        reference = next(w for w in page.extract_words() if w["text"].startswith("420"))
        display_w, display_h = float(page.width), float(page.height)

    (extracted,) = extract_pages(FIXTURES / "rotated_90.pdf")
    own = next(w for w in extracted.words if w.text.startswith("420")).rect

    assert own.x == pytest.approx(float(reference["x0"]) / display_w, abs=1e-6)
    assert own.y == pytest.approx(float(reference["top"]) / display_h, abs=1e-6)
    assert own.w == pytest.approx(
        (float(reference["x1"]) - float(reference["x0"])) / display_w, abs=1e-6
    )


# --- Derselbe Satz zweimal auf einer Seite ---------------------------------

def test_gleicher_satz_zweimal_liefert_verschiedene_stellen(fixture_path):
    """Zwei identische Saetze muessen zu zwei verschiedenen Fundstellen fuehren.

    Dieser Test faellt um, sobald die Zuordnung ueber Textsuche statt ueber
    Zeichen-Offsets laeuft.
    """
    (page,) = extract_pages(fixture_path("duplicate.pdf"))

    first = page.text.find(DUPLICATE)
    second = page.text.find(DUPLICATE, first + 1)
    assert first != -1 and second != -1, "Fixture enthaelt den Satz nicht zweimal"

    rects_first = page.rects_for_span(first, first + len(DUPLICATE))
    rects_second = page.rects_for_span(second, second + len(DUPLICATE))

    assert rects_first and rects_second
    assert rects_first != rects_second
    # Das erste Vorkommen steht oben auf der Seite, das zweite unten.
    assert max(r.y for r in rects_first) < min(r.y for r in rects_second)


# --- Rechtecke fuer Zeichenbereiche ----------------------------------------

def test_rects_fuer_zielsatz_bilden_eine_zeile(fixture_path):
    (page,) = extract_pages(fixture_path("simple.pdf"))
    start = page.text.index(TARGET)
    rects = page.rects_for_span(start, start + len(TARGET))
    assert len(rects) == 1, "Der Zielsatz steht auf genau einer Zeile"
    assert 0.0 < rects[0].w < 1.0


def test_rects_ueber_zeilengrenze_ergeben_mehrere_rechtecke(fixture_path):
    (page,) = extract_pages(fixture_path("simple.pdf"))
    start = page.text.index(TARGET)
    # Bereich bewusst ueber das Zeilenende hinaus ziehen
    rects = page.rects_for_span(start, start + len(TARGET) + 40)
    assert len(rects) >= 2


def test_leerer_bereich_liefert_keine_rechtecke(fixture_path):
    (page,) = extract_pages(fixture_path("simple.pdf"))
    assert page.rects_for_span(5, 5) == ()


# --- Mehrseitigkeit --------------------------------------------------------

def test_seiten_werden_getrennt_gehalten(fixture_path):
    pages = extract_pages(fixture_path("multipage.pdf"))
    assert len(pages) == 2
    assert [p.number for p in pages] == [1, 2]
    assert "Alpha" in pages[0].text and "Alpha" not in pages[1].text
    assert "Beta" in pages[1].text and "Beta" not in pages[0].text


# --- Fehlerfaelle ----------------------------------------------------------

def test_defektes_pdf_wirft_extraction_error(fixture_path):
    with pytest.raises(PdfExtractionError):
        extract_pages(fixture_path("broken.pdf"))


def test_pdf_ohne_text_wirft_eigenen_fehler(fixture_path):
    with pytest.raises(NoExtractableTextError):
        extract_pages(fixture_path("no_text.pdf"))


def test_fehlermeldung_verraet_keine_internas(fixture_path):
    """Nach aussen nur eine fachliche Meldung, keine Bibliotheksdetails."""
    with pytest.raises(PdfExtractionError) as exc:
        extract_pages(fixture_path("broken.pdf"))
    message = str(exc.value)
    assert "pdfminer" not in message.lower()
    assert "traceback" not in message.lower()


# --- Inhalt ausserhalb der CropBox ----------------------------------------
#
# Eine CropBox blendet Inhalt aus, sie entfernt ihn nicht. Was dahinter steht,
# zeigt kein Betrachter an - also darf es weder markiert noch zitiert werden.


def test_text_ausserhalb_der_cropbox_wird_nicht_indexiert(fixture_path):
    """Sonst entstuende ein Beleg, den der Nutzer im PDF nicht finden kann.

    Das ist der gefaehrlichere Teil des Fundes: Eine Markierung neben der Seite
    faellt irgendwann auf. Eine Antwort, die sich auf unsichtbaren Text stuetzt,
    sieht dagegen voellig normal aus.
    """
    page = extract_pages(fixture_path("outside_cropbox.pdf"))[0]
    assert "Pangalaktik" not in page.text
    assert "Diese Zeile ist sichtbar" in page.text


def test_rechtecke_bleiben_auch_bei_beschnittener_seite_im_rahmen(fixture_path):
    page = extract_pages(fixture_path("outside_cropbox.pdf"))[0]
    assert page.words
    for w in page.words:
        assert 0.0 <= w.rect.x and w.rect.x + w.rect.w <= 1.0 + 1e-9
        assert 0.0 <= w.rect.y and w.rect.y + w.rect.h <= 1.0 + 1e-9


def test_offsets_bleiben_nach_dem_aussortieren_stimmig(fixture_path):
    """Wuerde verworfener Text erst in den Seitentext einfliessen, waeren alle
    folgenden Offsets um dessen Laenge verschoben - und jede Markierung
    dahinter saesse daneben."""
    page = extract_pages(fixture_path("outside_cropbox.pdf"))[0]
    for w in page.words:
        assert page.text[w.start : w.end] == w.text


def test_teilweise_sichtbares_wort_wird_beschnitten():
    """Ein Wort auf der Beschnittkante ist halb sichtbar. Die Markierung gehoert
    auf den sichtbaren Teil, nicht darueber hinaus."""
    innen = Rect(x=0.5, y=0.9, w=0.2, h=0.2)
    beschnitten = clip_to_page(innen)
    assert beschnitten is not None
    assert beschnitten.y == pytest.approx(0.9)
    assert beschnitten.h == pytest.approx(0.1)
    assert beschnitten.x == pytest.approx(0.5)
    assert beschnitten.w == pytest.approx(0.2)


@pytest.mark.parametrize(
    "rect",
    [
        Rect(x=0.0, y=1.0, w=0.3, h=0.2),     # genau unterhalb
        Rect(x=1.0, y=0.0, w=0.3, h=0.2),     # genau rechts daneben
        Rect(x=-0.5, y=0.1, w=0.4, h=0.2),    # links ausserhalb
        Rect(x=0.1, y=-0.4, w=0.2, h=0.3),    # oberhalb
    ],
)
def test_vollstaendig_ausserhalb_liegende_rechtecke_entfallen(rect):
    assert clip_to_page(rect) is None
