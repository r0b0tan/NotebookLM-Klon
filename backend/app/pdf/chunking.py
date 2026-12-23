"""Seitentext in Chunks zerlegen, ohne die Positionsdaten zu verlieren.

Kernzusage dieses Moduls: **der Inhalt eines Chunks ist immer ein woertlicher
Ausschnitt des Seitentextes.** ``content == page.text[char_start:char_end]``
gilt ausnahmslos. Nichts wird neu zusammengesetzt, nichts getrimmt, nichts
normalisiert.

Das ist keine Stilfrage, sondern der Grund, warum die Markierung im Viewer
spaeter an der richtigen Stelle sitzt: Aus ``char_start``/``char_end`` holt
:meth:`ExtractedPage.rects_for_span` die Wortrechtecke. Wuerde der Inhalt auch
nur um ein Leerzeichen von der Vorlage abweichen, zeigten die Offsets auf
etwas anderes als den Text, den das Modell gelesen hat - und die Markierung
saesse daneben, ohne dass irgendetwas abstuerzt.

Deshalb arbeitet der Algorithmus durchgehend auf Index-Paaren und schneidet
den String erst ganz am Ende heraus.

Chunk-Grenzen bleiben innerhalb einer Seite. Ein Chunk, der zwei Seiten
umfasst, haette keine eindeutige Seitenzahl - und genau die braucht der
Sprung ins PDF.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from app.pdf.extract import ExtractedPage, Rect

# Richtwerte, keine Naturkonstanten. Grosse Chunks liefern dem Modell mehr
# Zusammenhang, kleine machen die Markierung im PDF praeziser und verbessern
# die Trefferquote bei Einzelangaben. Gemessen, nicht geraten - siehe E-19.
# Dieselben Werte stehen als Standard in der Konfiguration; wer hier etwas
# aendert, sollte dort nachziehen.
DEFAULT_MAX_CHARS = 600
DEFAULT_OVERLAP_CHARS = 100


@dataclass(frozen=True, slots=True)
class Chunk:
    """Ein Abschnitt einer Seite samt allem, was der Viewer zum Markieren braucht.

    ``char_start`` und ``char_end`` sind Offsets **in den Text dieser Seite**,
    nicht in das Gesamtdokument. Nur so passen sie zu den Wortpositionen aus
    der Extraktion.
    """

    page_number: int
    chunk_index: int
    content: str
    char_start: int
    char_end: int
    rects: tuple[Rect, ...]


def _atoms(text: str) -> list[tuple[int, int]]:
    """Zerlegt den Text in kleinste Bausteine: die Zeilen.

    Der Seitentext wird bei der Extraktion zeilenweise aufgebaut, also ist die
    Zeile die natuerliche Grenze. Zurueck kommen Index-Paare, keine Strings -
    der Text selbst wird nie angefasst.
    """
    spans: list[tuple[int, int]] = []
    start = 0
    while (nl := text.find("\n", start)) != -1:
        if nl > start:
            spans.append((start, nl))
        start = nl + 1
    if start < len(text):
        spans.append((start, len(text)))
    return spans


def _split_oversized(span: tuple[int, int], max_chars: int) -> list[tuple[int, int]]:
    """Teilt eine einzelne ueberlange Zeile hart auf.

    Kommt bei PDFs ohne Zeilenumbrueche vor. Ein harter Schnitt ist hier
    richtig: lieber ein Chunk, der mitten im Wort endet, als einer, der die
    Obergrenze des Embedding-Modells sprengt.
    """
    start, end = span
    if end - start <= max_chars:
        return [span]
    return [(s, min(s + max_chars, end)) for s in range(start, end, max_chars)]


def chunk_page(
    page: ExtractedPage,
    *,
    first_index: int = 0,
    max_chars: int = DEFAULT_MAX_CHARS,
    overlap_chars: int = DEFAULT_OVERLAP_CHARS,
) -> tuple[Chunk, ...]:
    """Zerlegt eine Seite. ``first_index`` setzt den fortlaufenden Zaehler fort."""
    if max_chars <= 0:
        raise ValueError("max_chars muss positiv sein")
    if not 0 <= overlap_chars < max_chars:
        raise ValueError("overlap_chars muss zwischen 0 und max_chars liegen")

    atoms: list[tuple[int, int]] = []
    for span in _atoms(page.text):
        atoms.extend(_split_oversized(span, max_chars))

    chunks: list[Chunk] = []
    current: list[tuple[int, int]] = []
    index = first_index

    def flush() -> list[tuple[int, int]]:
        """Schreibt den aktuellen Chunk weg und liefert den Ueberlappungsrest."""
        nonlocal index
        if not current:
            return []
        start = current[0][0]
        end = current[-1][1]
        content = page.text[start:end]
        if content.strip():
            chunks.append(
                Chunk(
                    page_number=page.number,
                    chunk_index=index,
                    content=content,
                    char_start=start,
                    char_end=end,
                    rects=page.rects_for_span(start, end),
                )
            )
            index += 1
        return _tail(current, overlap_chars)

    for atom in atoms:
        projected = (atom[1] - current[0][0]) if current else (atom[1] - atom[0])
        if current and projected > max_chars:
            current = flush()
            # Passt der neue Baustein nicht mehr neben die Ueberlappung, wird
            # diese von vorn gekuerzt statt ganz verworfen: lieber eine kleine
            # Ueberlappung als gar keine.
            while current and atom[1] - current[0][0] > max_chars:
                current.pop(0)
        current.append(atom)

    flush()
    return tuple(chunks)


def _tail(atoms: Sequence[tuple[int, int]], overlap_chars: int) -> list[tuple[int, int]]:
    """Die letzten Bausteine eines Chunks, zusammen hoechstens ``overlap_chars`` lang.

    Die Ueberlappung soll verhindern, dass ein Satz genau an der Chunk-Grenze
    zerfaellt und dadurch von keinem der beiden Chunks mehr gefunden wird.
    """
    if overlap_chars <= 0:
        return []
    tail: list[tuple[int, int]] = []
    total = 0
    for span in reversed(atoms):
        length = span[1] - span[0]
        if total + length > overlap_chars:
            break
        tail.insert(0, span)
        total += length
    # Nie den gesamten Chunk als Ueberlappung uebernehmen - sonst kommt der
    # Algorithmus nicht vom Fleck und erzeugt endlos denselben Abschnitt.
    if len(tail) == len(atoms):
        tail = tail[1:]
    return tail


def chunk_document(
    pages: Iterable[ExtractedPage],
    *,
    max_chars: int = DEFAULT_MAX_CHARS,
    overlap_chars: int = DEFAULT_OVERLAP_CHARS,
) -> tuple[Chunk, ...]:
    """Zerlegt alle Seiten mit einem seitenuebergreifend fortlaufenden Index.

    Der Index ist je Quelle eindeutig (Datenbank-Constraint) und gibt die
    Lesereihenfolge wieder.
    """
    out: list[Chunk] = []
    for page in pages:
        out.extend(
            chunk_page(
                page,
                first_index=len(out),
                max_chars=max_chars,
                overlap_chars=overlap_chars,
            )
        )
    return tuple(out)
