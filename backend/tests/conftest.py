from __future__ import annotations

from pathlib import Path

import pytest

FIXTURE_DIR = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="session", autouse=True)
def _ensure_fixtures() -> None:
    """Erzeugt die PDF-Fixtures, falls sie fehlen oder veraltet sind.

    Die PDFs sind generiert und nicht eingecheckt: so ist im Test exakt bekannt,
    welcher Satz wo steht, und das Repository bleibt frei von Binaerdateien.

    Geprueft wird nicht mehr eine einzelne Datei, sondern das Alter: Ist der
    Generator juenger als die aelteste erzeugte PDF, wird neu erzeugt. Vorher
    stand hier eine Pruefung auf `simple.pdf` allein -- eine **neu
    hinzugekommene** Fixture entstand damit auf keiner Maschine, auf der die
    alten schon lagen. Der Test, der sie braucht, scheiterte dann an einer
    fehlenden Datei statt an seinem Gegenstand, und zwar nur bei den anderen,
    nie bei dem, der sie hinzugefuegt hat.
    """
    from tests.fixtures.make_fixtures import main

    generator = FIXTURE_DIR / "make_fixtures.py"
    vorhanden = list(FIXTURE_DIR.glob("*.pdf"))
    if not vorhanden:
        main()
        return
    if min(pdf.stat().st_mtime for pdf in vorhanden) < generator.stat().st_mtime:
        main()


@pytest.fixture
def fixture_path():
    def _path(name: str) -> Path:
        return FIXTURE_DIR / name

    return _path
