# Claude-spezifische Hinweise

Die verbindlichen Arbeitsregeln stehen in [AGENTS.md](AGENTS.md). Hier nur, was
dort nicht hingehoert.

## Umgebung

- Python-Umgebung: `.venv/` im Projektwurzelverzeichnis.
  Tests: `cd backend && ../.venv/bin/python -m pytest`
- PDF-Fixtures sind generiert, nicht eingecheckt. Sie entstehen automatisch beim
  ersten Testlauf (`backend/tests/conftest.py`) oder per
  `./.venv/bin/python backend/tests/fixtures/make_fixtures.py`.

## Einstiegspunkte zum Lesen

| Frage | Datei |
|---|---|
| Warum ist die Architektur so? | `docs/discovery.md` |
| Welche Entscheidung wurde wann und warum getroffen? | `docs/entscheidungen-christoph.md` |
| Warum diese Bibliothek? | `docs/adr/` |

## Fallstricke, die schon einmal Zeit gekostet haben

- **pdfplumber ignoriert die CropBox.** Koordinaten immer gegen `page.cropbox`
  normalisieren, nie gegen `page.width`/`page.height`. Siehe ADR 0001.
- **pdfplumber dreht bei /Rotate 180 und 270 die Zeichen innerhalb der Woerter
  um.** Deshalb wird die Rotation vor der Extraktion neutralisiert. Wer diesen
  Schritt entfernt, bekommt lautlos falschen Text in den Index.
- **`use_text_flow=True` ist bei gedrehten Seiten unbrauchbar** -- es zerlegt
  Woerter in Einzelzeichen.
