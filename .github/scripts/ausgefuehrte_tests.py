#!/usr/bin/env python3
"""Prueft, dass ein pytest-Lauf tatsaechlich Tests ausgefuehrt hat.

Ein Lauf, der jeden Test ueberspringt, meldet Exit-Code 0 und sieht in der
Oberflaeche von GitHub Actions aus wie Erfolg. Genau das ist in diesem
Repository schon passiert: 185 gemeldete Tests, kein einziger ausgefuehrt
(F-20 in docs/fundstuecke.md). Der Exit-Code allein ist als Erfolgskriterium
deshalb zu wenig -- dieses Skript stellt die zweite Frage.

Geprueft wird der *Ausgang* der Faelle, nicht ihre Anzahl: Die Zahl der Tests
aendert sich mit jedem Arbeitspaket und darf nirgends verdrahtet sein. Ein
einziger ausgefuehrter Test genuegt.

Aufruf: python .github/scripts/ausgefuehrte_tests.py <bericht.xml>
"""

from __future__ import annotations

import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def ausgefuehrte(bericht: Path) -> int:
    """Zaehlt die Faelle, die wirklich gelaufen sind.

    Uebersprungen ist nicht bestanden. Fehlgeschlagene Faelle zaehlen dagegen
    mit: Sie *sind* ausgefuehrt worden, und einen roten Lauf meldet dann pytest
    selbst. Dieses Skript beantwortet nur die Frage, ob ueberhaupt etwas lief --
    nicht, ob es erfolgreich lief.
    """
    wurzel = ET.parse(bericht).getroot()
    return sum(1 for fall in wurzel.iter("testcase") if fall.find("skipped") is None)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(f"Aufruf: {argv[0]} <bericht.xml>", file=sys.stderr)
        return 2

    bericht = Path(argv[1])
    if not bericht.exists():
        print(
            f"Kein JUnit-Bericht unter {bericht}. Der Testlauf hat keinen "
            "geschrieben - dann ist auch nicht feststellbar, ob er etwas "
            "ausgefuehrt hat.",
            file=sys.stderr,
        )
        return 1

    anzahl = ausgefuehrte(bericht)
    if anzahl == 0:
        print(
            f"Kein einziger Test wurde ausgefuehrt ({bericht}). Alle Faelle "
            "sind uebersprungen - ein uebersprungener Test ist kein "
            "bestandener Test. Siehe F-20 in docs/fundstuecke.md.",
            file=sys.stderr,
        )
        return 1

    print(f"{anzahl} Tests ausgefuehrt.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
