"""Exportiert Fixture-PDFs und Zitatdaten fuer den Browser-Spike.

Erzeugt genau die Daten, die spaeter aus der Datenbank kommen: Seitennummer und
normalisierte Rechtecke. Das Frontend bekommt also dieselbe Struktur wie im
Produktivbetrieb und nicht etwa eine Spike-Sonderform.

Aufruf: ./.venv/bin/python backend/scripts/export_spike_data.py
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

FIXTURES = ROOT / "backend" / "tests" / "fixtures"
TARGET_DIR = ROOT / "frontend" / "public" / "spike"

# (Dateiname, Anzeigename, gesuchter Satz, alle Vorkommen?)
DOCUMENTS = [
    ("simple.pdf", "Normale Seite", "TARGET", False),
    ("cropbox.pdf", "Versetzte CropBox", "TARGET", False),
    ("rotated_90.pdf", "Gedreht 90 Grad", "TARGET", False),
    ("rotated_180.pdf", "Gedreht 180 Grad", "TARGET", False),
    ("rotated_270.pdf", "Gedreht 270 Grad", "TARGET", False),
    ("rotated_cropbox.pdf", "Gedreht UND beschnitten", "TARGET", False),
    ("duplicate.pdf", "Derselbe Satz zweimal", "DUPLICATE", True),
]


def _occurrences(text: str, needle: str, *, all_of_them: bool) -> list[int]:
    found: list[int] = []
    start = text.find(needle)
    while start != -1:
        found.append(start)
        if not all_of_them:
            break
        start = text.find(needle, start + 1)
    return found


def main() -> None:
    # Import erst hier, nachdem das Backend-Verzeichnis im Suchpfad liegt.
    # Auf Modulebene waere dafuer eine Unterdrueckung der Lint-Regel noetig -
    # die Ursache zu beheben ist sauberer, als sie stummzuschalten.
    sys.path.insert(0, str(ROOT / "backend"))
    from app.pdf.extract import extract_pages
    from tests.fixtures.make_fixtures import DUPLICATE, TARGET
    from tests.fixtures.make_fixtures import main as make_fixtures

    documents_spec = [
        (name, label, TARGET if token == "TARGET" else DUPLICATE, every)
        for name, label, token, every in DOCUMENTS
    ]

    if not (FIXTURES / "simple.pdf").exists():
        make_fixtures()
    TARGET_DIR.mkdir(parents=True, exist_ok=True)

    documents = []
    for filename, label, needle, all_of_them in documents_spec:
        source = FIXTURES / filename
        shutil.copy2(source, TARGET_DIR / filename)
        pages = extract_pages(source)

        citations = []
        for page in pages:
            for index, start in enumerate(
                _occurrences(page.text, needle, all_of_them=all_of_them), start=1
            ):
                end = start + len(needle)
                citations.append(
                    {
                        "id": f"{source.stem}-s{page.number}-{index}",
                        "label": f"Vorkommen {index}" if all_of_them else "Fundstelle",
                        "page": page.number,
                        "quote": needle,
                        "charStart": start,
                        "charEnd": end,
                        "rects": [r.as_dict() for r in page.rects_for_span(start, end)],
                    }
                )

        documents.append(
            {
                "id": source.stem,
                "label": label,
                "file": filename,
                "pageCount": len(pages),
                "rotation": pages[0].rotation,
                "citations": citations,
            }
        )

    out = TARGET_DIR / "spike-data.json"
    out.write_text(json.dumps({"documents": documents}, indent=2, ensure_ascii=False))
    print(f"{len(documents)} Dokumente exportiert nach {TARGET_DIR}")
    for doc in documents:
        print(f"  {doc['id']:20} rot={doc['rotation']:3}  Zitate={len(doc['citations'])}")


if __name__ == "__main__":
    main()
