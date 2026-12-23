"""Tests fuer das Chunking.

Der Schwerpunkt liegt auf der Zusage, die das Modul macht: Der Inhalt eines
Chunks ist ein woertlicher Ausschnitt des Seitentextes, und die mitgefuehrten
Offsets zeigen genau auf diesen Ausschnitt. Bricht das, zeigt die Markierung
im Viewer lautlos auf die falsche Stelle - ohne dass irgendetwas abstuerzt.
Deshalb wird es hier fuer jedes Fixture und mehrere Chunk-Groessen geprueft.
"""

from __future__ import annotations

import pytest

from app.pdf.chunking import Chunk, chunk_document, chunk_page
from app.pdf.extract import extract_pages
from tests.fixtures.make_fixtures import RAG_FACT, RAG_FACT_PAGE

ALLE_FIXTURES = ["simple.pdf", "duplicate.pdf", "multipage.pdf", "rag.pdf", "cropbox.pdf",
                 "rotated_90.pdf", "rotated_180.pdf", "rotated_270.pdf",
                 "rotated_cropbox.pdf"]

GROESSEN = [120, 200, 1200]


@pytest.fixture
def seiten(fixture_path):
    def _laden(name: str):
        return extract_pages(fixture_path(name))

    return _laden


# --- Die zentrale Zusage ---------------------------------------------------


@pytest.mark.parametrize("name", ALLE_FIXTURES)
@pytest.mark.parametrize("max_chars", GROESSEN)
def test_inhalt_ist_woertlicher_ausschnitt(seiten, name, max_chars):
    """content == page.text[char_start:char_end], ausnahmslos.

    Der Test ist bewusst stumpf und breit: Er laeuft ueber jedes Fixture und
    jede Chunk-Groesse, weil ein Abweichen hier nicht auffaellt, sondern nur
    falsche Markierungen erzeugt.
    """
    pages = seiten(name)
    nach_nummer = {p.number: p for p in pages}

    chunks = chunk_document(pages, max_chars=max_chars, overlap_chars=max_chars // 4)
    assert chunks, "mindestens ein Chunk erwartet"

    for ch in chunks:
        page = nach_nummer[ch.page_number]
        assert ch.content == page.text[ch.char_start : ch.char_end]


@pytest.mark.parametrize("name", ALLE_FIXTURES)
@pytest.mark.parametrize("max_chars", GROESSEN)
def test_kein_zeichen_geht_verloren(seiten, name, max_chars):
    """Jedes sichtbare Zeichen einer Seite liegt in mindestens einem Chunk.

    Sonst gaebe es Textstellen, die nie in den Index kommen - eine Luecke, die
    sich nur als 'dazu steht nichts im Dokument' bemerkbar machen wuerde.
    """
    pages = seiten(name)
    chunks = chunk_document(pages, max_chars=max_chars, overlap_chars=max_chars // 4)

    for page in pages:
        abgedeckt = bytearray(len(page.text))
        for ch in chunks:
            if ch.page_number == page.number:
                for i in range(ch.char_start, ch.char_end):
                    abgedeckt[i] = 1
        fehlend = [
            i for i, zeichen in enumerate(page.text)
            if not abgedeckt[i] and not zeichen.isspace()
        ]
        assert not fehlend, f"Seite {page.number}: Zeichen {fehlend[:5]} in keinem Chunk"


# --- Seitenbindung und Reihenfolge ----------------------------------------


def test_chunks_ueberschreiten_keine_seitengrenze(seiten):
    """Ein Chunk haette sonst keine eindeutige Seitenzahl - und genau die
    braucht der Sprung ins PDF."""
    pages = seiten("rag.pdf")
    nach_nummer = {p.number: p for p in pages}
    chunks = chunk_document(pages, max_chars=5000, overlap_chars=0)

    # Grosszuegige Obergrenze: selbst dann darf nicht ueber Seiten hinweg
    # zusammengefasst werden.
    assert len(chunks) == len(pages)
    for ch in chunks:
        assert ch.char_end <= len(nach_nummer[ch.page_number].text)


def test_chunk_index_ist_luecken_und_duplikatfrei(seiten):
    chunks = chunk_document(seiten("rag.pdf"), max_chars=150, overlap_chars=40)
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))


def test_reihenfolge_folgt_dem_dokument(seiten):
    chunks = chunk_document(seiten("rag.pdf"), max_chars=150, overlap_chars=40)
    seitenfolge = [c.page_number for c in chunks]
    assert seitenfolge == sorted(seitenfolge)


# --- Positionsdaten --------------------------------------------------------


@pytest.mark.parametrize("name", ALLE_FIXTURES)
def test_rechtecke_bleiben_im_einheitsquadrat(seiten, name):
    for ch in chunk_document(seiten(name), max_chars=200, overlap_chars=50):
        for r in ch.rects:
            assert 0.0 <= r.x <= 1.0 and 0.0 <= r.y <= 1.0
            assert 0.0 < r.w <= 1.0 and 0.0 < r.h <= 1.0
            assert r.x + r.w <= 1.0001 and r.y + r.h <= 1.0001


def test_rechtecke_gehoeren_zu_den_woertern_im_ausschnitt(seiten):
    """Gegenprobe ohne rects_for_span: Die Rechtecke muessen genau die Woerter
    umschliessen, die im Zeichenbereich des Chunks liegen."""
    pages = seiten("rag.pdf")
    nach_nummer = {p.number: p for p in pages}

    for ch in chunk_document(pages, max_chars=200, overlap_chars=50):
        page = nach_nummer[ch.page_number]
        woerter = [
            w for w in page.words if w.start < ch.char_end and w.end > ch.char_start
        ]
        assert woerter, "Chunk ohne Woerter"

        for w in woerter:
            passt = any(
                r.x - 1e-6 <= w.rect.x and w.rect.x + w.rect.w <= r.x + r.w + 1e-6
                and r.y - 1e-6 <= w.rect.y
                and w.rect.y + w.rect.h <= r.y + r.h + 1e-6
                for r in ch.rects
            )
            assert passt, f"Wort {w.text!r} liegt in keinem Rechteck des Chunks"


def test_zielsatz_liegt_im_chunk_und_ist_markierbar(seiten):
    """Der Satz, nach dem der Durchlauf spaeter fragt, muss in genau einem
    Chunk liegen - und dessen Rechtecke muessen die Zeile des Satzes enthalten."""
    pages = seiten("rag.pdf")
    page = next(p for p in pages if p.number == RAG_FACT_PAGE)
    assert RAG_FACT in page.text

    start = page.text.index(RAG_FACT)
    ende = start + len(RAG_FACT)
    satz_rects = page.rects_for_span(start, ende)
    assert satz_rects

    chunks = chunk_document(pages, max_chars=200, overlap_chars=50)
    treffer = [
        c for c in chunks
        if c.page_number == RAG_FACT_PAGE and RAG_FACT in c.content
    ]
    assert len(treffer) == 1, f"{len(treffer)} Chunks enthalten den Zielsatz"

    chunk = treffer[0]
    for sr in satz_rects:
        umschlossen = any(
            r.x - 1e-6 <= sr.x and sr.x + sr.w <= r.x + r.w + 1e-6
            and r.y - 1e-6 <= sr.y and sr.y + sr.h <= r.y + r.h + 1e-6
            for r in chunk.rects
        )
        assert umschlossen, "Zeile des Zielsatzes fehlt in den Chunk-Rechtecken"


# --- Groessen, Ueberlappung, Randfaelle ------------------------------------


@pytest.mark.parametrize("max_chars", GROESSEN)
def test_obergrenze_wird_eingehalten(seiten, max_chars):
    for ch in chunk_document(seiten("rag.pdf"), max_chars=max_chars,
                             overlap_chars=max_chars // 4):
        assert len(ch.content) <= max_chars


def test_ueberlappung_greift_wenn_die_zeilen_hineinpassen(seiten):
    """Ohne Ueberlappung kann ein Satz genau an der Grenze zerfallen und von
    keinem der beiden Chunks mehr gefunden werden."""
    page = seiten("rag.pdf")[0]

    ohne = chunk_page(page, max_chars=180, overlap_chars=0)
    mit = chunk_page(page, max_chars=180, overlap_chars=70)

    assert len(ohne) >= 2 and len(mit) >= 2
    # Ohne Ueberlappung stossen die Bereiche nur aneinander.
    assert all(a.char_end <= b.char_start for a, b in zip(ohne, ohne[1:], strict=False))
    # Mit Ueberlappung greift mindestens ein Paar ineinander.
    assert any(b.char_start < a.char_end for a, b in zip(mit, mit[1:], strict=False))


def test_ueberlange_zeile_wird_hart_geteilt():
    """PDFs ohne Zeilenumbrueche duerfen die Obergrenze nicht sprengen."""
    from app.pdf.extract import ExtractedPage

    text = "x" * 1000
    page = ExtractedPage(number=1, rotation=0, text=text, words=())
    chunks = chunk_page(page, max_chars=100, overlap_chars=20)

    assert len(chunks) == 10
    assert all(len(c.content) <= 100 for c in chunks)
    assert "".join(c.content for c in chunks) == text


def test_leere_seite_erzeugt_keinen_chunk():
    """Sonst landete ein Chunk ohne Inhalt im Index und waere ein Treffer ohne
    Aussage."""
    from app.pdf.extract import ExtractedPage

    page = ExtractedPage(number=1, rotation=0, text="   \n\n  \n", words=())
    assert chunk_page(page) == ()


@pytest.mark.parametrize("max_chars,overlap", [(0, 0), (-1, 0), (100, 100), (100, 150)])
def test_unsinnige_parameter_werden_abgelehnt(seiten, max_chars, overlap):
    """Eine Ueberlappung so gross wie der Chunk brachte den Algorithmus sonst
    nicht vom Fleck."""
    page = seiten("rag.pdf")[0]
    with pytest.raises(ValueError):
        chunk_page(page, max_chars=max_chars, overlap_chars=overlap)


def test_chunk_ist_unveraenderlich(seiten):
    """Die Offsets duerfen nach dem Erzeugen nicht mehr verschoben werden."""
    chunk = chunk_document(seiten("rag.pdf"))[0]
    assert isinstance(chunk, Chunk)
    with pytest.raises(AttributeError):
        chunk.char_start = 5  # type: ignore[misc]
