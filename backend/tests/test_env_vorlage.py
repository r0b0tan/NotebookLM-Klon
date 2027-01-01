"""Die Vorlage ``.env.example`` nennt dieselben Werte wie der Code.

Wer sie kopiert, ueberschreibt damit jede Vorgabe aus ``config.py``. Weicht eine
Zahl ab, laeuft die Anwendung mit dem alten Wert weiter, obwohl der Code den
neuen nennt -- und niemand sieht es.
"""

from __future__ import annotations

from pathlib import Path

from app.config import Settings

VORLAGE = Path(__file__).parents[2] / ".env.example"


def _vorlage() -> dict[str, str]:
    zeilen = (z.strip() for z in VORLAGE.read_text(encoding="utf-8").splitlines())
    paare = (z.split("=", 1) for z in zeilen if z and not z.startswith("#"))
    return {name: wert for name, wert in paare if wert}


def test_zahlen_in_der_vorlage_sind_die_vorgaben_aus_dem_code():
    vorlage = _vorlage()
    zahlen = {
        str(feld.alias): feld.default
        for feld in Settings.model_fields.values()
        if type(feld.default) in (int, float) and str(feld.alias) in vorlage
    }
    # Ohne das waere der Vergleich auch mit einer leeren Vorlage gruen.
    assert "RETRIEVAL_TOP_K" in zahlen

    abweichend = {
        name: (vorlage[name], vorgabe)
        for name, vorgabe in zahlen.items()
        if float(vorlage[name]) != vorgabe
    }
    assert abweichend == {}
