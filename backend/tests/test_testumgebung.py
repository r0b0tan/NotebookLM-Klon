"""Prueft die Testmechanik selbst.

Ein Testlauf, der nichts ausfuehrt, meldet Exit-Code 0 und sieht aus wie
Erfolg. Diese Datei sichert deshalb die beiden Zusagen ab, auf denen die
Aussagekraft der uebrigen Suite ruht:

1. Die Unit-Tests haengen nicht an der Supabase-Konfiguration. Sie laufen in
   einer leeren Umgebung - und zwar *ausgefuehrt*, nicht uebersprungen.
2. Die Integrationstests werden ohne diese Konfiguration sauber uebersprungen,
   nicht mit einem Fehler quittiert.

**Warum ein Unterprozess, und warum muss diese Datei einzeln aufgerufen
werden.** Die Abgrenzung, die hier geprueft wird, entsteht waehrend der
Collection (`pytest_collection_modifyitems` in `tests/integration/conftest.py`).
Sie laesst sich von innen nicht beobachten: Ist sie defekt und setzt den
Skip-Marker auf *alle* Items, dann trifft es diese Datei mit - der Waechter
schwiege genau in dem Zustand, den er melden soll. Deshalb startet jeder Test
hier einen eigenen pytest-Lauf ueber den **gesamten** `tests`-Baum: nur so wird
die Conftest des Integrationsverzeichnisses ueberhaupt geladen und die
Abgrenzung wirksam.

Fuer den Lauf von aussen gilt derselbe Grund: Diese Datei muss mit einem
eigenen Aufruf geprueft werden (`pytest tests/test_testumgebung.py`), damit sie
nicht selbst unter die fehlerhafte Collection faellt.

Das Ergebnis wird als JUnit-XML gelesen, nicht aus der Textausgabe: Die Zahl
der Tests aendert sich mit jedem Arbeitspaket und darf hier nirgends
verdrahtet sein. Geprueft wird der *Ausgang* der Faelle, nicht ihre Anzahl.
"""

from __future__ import annotations

import os
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

BACKEND = Path(__file__).parents[1]

#: Die Variablen, an denen die Abgrenzung haengt.
KONFIGURATION = (
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_JWT_SECRET",
)

#: Ein Test ohne jeden Bezug zu Supabase: reine Rotationsmathematik gegen
#: pdfplumber. Laeuft er nicht, liegt es nicht an fehlender Konfiguration.
SONDE = "test_rotationsmathematik_stimmt_mit_pdfplumber_ueberein"


def _lauf(bericht: Path, *ziel: str) -> tuple[subprocess.CompletedProcess[str], list[ET.Element]]:
    """Startet pytest ohne Supabase-Konfiguration und liest den Bericht.

    `--deselect` auf diese Datei verhindert, dass der Unterprozess die Tests
    startet, die ihn gestartet haben.
    """
    umgebung = {k: v for k, v in os.environ.items() if k not in KONFIGURATION}
    ergebnis = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            *ziel,
            f"--junit-xml={bericht}",
            "--deselect",
            f"tests/{Path(__file__).name}",
            "-p",
            "no:cacheprovider",
        ],
        cwd=BACKEND,
        env=umgebung,
        capture_output=True,
        text=True,
        timeout=300,
    )
    assert bericht.exists(), f"pytest hat keinen Bericht geschrieben:\n{ergebnis.stdout}"
    faelle = list(ET.parse(bericht).getroot().iter("testcase"))
    return ergebnis, faelle


def test_unit_tests_laufen_ohne_supabase_konfiguration(tmp_path):
    """Ohne Konfiguration muss die Sonde ausgefuehrt werden, nicht uebersprungen.

    Gesammelt wird der ganze Baum, ausgefuehrt nur die Sonde: Die Conftest des
    Integrationsverzeichnisses wird damit geladen und darf trotzdem keinen
    Einfluss auf einen Test ausserhalb ihres Verzeichnisses haben.
    """
    ergebnis, faelle = _lauf(tmp_path / "bericht.xml", "tests", "-k", SONDE)

    # Ohne diese Zusicherung waere der Test auch dann gruen, wenn die Sonde
    # umbenannt wurde und gar nichts mehr ausgewaehlt wird.
    assert faelle, f"Sonde {SONDE!r} wurde nicht gefunden:\n{ergebnis.stdout}"

    uebersprungen = [f for f in faelle if f.find("skipped") is not None]
    assert not uebersprungen, (
        "Die Unit-Tests haengen an der Supabase-Konfiguration. Uebersprungen "
        f"wurde: {[f.get('name') for f in uebersprungen]} mit der Begruendung "
        f"{[s.get('message') for f in uebersprungen for s in f.iter('skipped')]}"
    )
    gescheitert = [
        f for f in faelle if f.find("failure") is not None or f.find("error") is not None
    ]
    assert not gescheitert, f"Sonde ist nicht gruen:\n{ergebnis.stdout}"
    assert ergebnis.returncode == 0, ergebnis.stdout


def test_integrationstests_werden_ohne_konfiguration_uebersprungen(tmp_path):
    """Fehlende Konfiguration ist kein Fehler, sondern ein Grund zum Ueberspringen.

    Die Gegenprobe zum Test darueber: Die Abgrenzung darf nicht so eng werden,
    dass die Integrationstests ohne Instanz in einen Fehler laufen.
    """
    ergebnis, faelle = _lauf(tmp_path / "bericht.xml", "tests/integration")

    assert faelle, f"Keine Integrationstests gesammelt:\n{ergebnis.stdout}"
    ausgefuehrt = [f for f in faelle if f.find("skipped") is None]
    assert not ausgefuehrt, (
        "Integrationstests liefen ohne Konfiguration an: "
        f"{[f.get('name') for f in ausgefuehrt]}"
    )
    begruendungen = {s.get("message", "") for f in faelle for s in f.iter("skipped")}
    assert any("SUPABASE_URL" in grund for grund in begruendungen), (
        f"Die Begruendung nennt die fehlende Konfiguration nicht: {begruendungen}"
    )
    assert ergebnis.returncode == 0, ergebnis.stdout
