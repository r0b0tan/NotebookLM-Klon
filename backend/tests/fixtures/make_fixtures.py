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


def _page(c: canvas.Canvas, lines: list[str], *, leading: int = 28) -> None:
    c.setFont("Helvetica", 12)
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
    for angle in (90, 180, 270):
        build_rotated(simple, HERE / f"rotated_{angle}.pdf", angle)
    build_cropbox(simple, HERE / "cropbox.pdf")
    build_rotated_cropbox(simple, HERE / "rotated_cropbox.pdf")
    build_no_text(HERE / "no_text.pdf")
    (HERE / "broken.pdf").write_bytes(b"%PDF-1.7\nnicht wirklich ein PDF\n")
    print("Fixtures erzeugt in", HERE)


if __name__ == "__main__":
    main()
