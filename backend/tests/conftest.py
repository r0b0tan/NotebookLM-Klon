from __future__ import annotations

from pathlib import Path

import pytest

FIXTURE_DIR = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="session", autouse=True)
def _ensure_fixtures() -> None:
    """Erzeugt die PDF-Fixtures, falls sie fehlen.

    Die PDFs sind generiert und nicht eingecheckt: so ist im Test exakt bekannt,
    welcher Satz wo steht, und das Repository bleibt frei von Binaerdateien.
    """
    if not (FIXTURE_DIR / "simple.pdf").exists():
        from tests.fixtures.make_fixtures import main

        main()


@pytest.fixture
def fixture_path():
    def _path(name: str) -> Path:
        return FIXTURE_DIR / name

    return _path
