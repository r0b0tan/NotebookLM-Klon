"""Einstellungen in ``supabase/config.jsonc``, die offen gefaehrlich waeren.

Die Datei gilt lokal und in der CI, und ``supabase config push`` uebertraegt sie
auf die Produktivinstanz. Ein falscher Wert dort faellt niemandem auf: Die
Anwendung laeuft damit genauso weiter.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

KONFIGURATION = Path(__file__).resolve().parents[2] / "supabase" / "config.jsonc"


@pytest.fixture(scope="module")
def konfiguration() -> dict:
    """Liest JSONC: ganze Kommentarzeilen und haengende Kommas fallen weg."""
    zeilen = KONFIGURATION.read_text(encoding="utf-8").splitlines()
    text = "\n".join(zeile for zeile in zeilen if not zeile.lstrip().startswith("//"))
    return json.loads(re.sub(r",(\s*[}\]])", r"\1", text))


def test_niemand_kann_sich_selbst_registrieren(konfiguration):
    """E-17. Die Oberflaeche bietet es nicht an, der Endpunkt waere trotzdem offen."""
    assert konfiguration["auth"]["enable_signup"] is False
    # Die Anmeldung selbst muss gehen, sonst waere auch "alles aus" gruen.
    assert konfiguration["auth"]["email"]["enabled"] is True


def test_neue_tabellen_bekommen_keine_stillen_rechte(konfiguration):
    """F-61. Sonst faellt ein fehlendes GRANT erst in Produktion auf."""
    assert konfiguration["api"]["auto_expose_new_tables"] is False
