"""Prueft den Waechter, der prueft, ob ueberhaupt Tests gelaufen sind.

Testmechanik ist Produktionscode fuer die Aussagekraft der Suite (F-09, F-20).
Ein Waechter, der im Ernstfall schweigt, ist schlimmer als keiner: Er taeuscht
Sicherheit vor. Deshalb bekommt er eigene Faelle.

Dieses Verzeichnis faellt nicht unter `testpaths` in backend/pyproject.toml und
braucht deshalb einen eigenen Aufruf: `pytest .github/scripts`
"""

from __future__ import annotations

from pathlib import Path

from ausgefuehrte_tests import main


def _bericht(pfad: Path, inhalt: str) -> Path:
    pfad.write_text(f'<?xml version="1.0" encoding="utf-8"?>\n{inhalt}', encoding="utf-8")
    return pfad


def test_ein_ausgefuehrter_test_genuegt(tmp_path, capsys):
    """Ein gelaufener Fall reicht -- und ein uebersprungener zaehlt nicht mit.

    Der uebersprungene Fall steht bewusst daneben: Ohne ihn waere der Test auch
    dann gruen, wenn das Skript schlicht alle `testcase`-Elemente zaehlte. So
    grenzt er nach oben ab und nicht nur nach unten.
    """
    bericht = _bericht(
        tmp_path / "bericht.xml",
        '<testsuites><testsuite name="pytest" tests="2">'
        '<testcase classname="t" name="lief" time="0.01"/>'
        '<testcase classname="t" name="uebersprungen"><skipped message="keine Instanz"/></testcase>'
        "</testsuite></testsuites>",
    )

    assert main(["ausgefuehrte_tests.py", str(bericht)]) == 0
    assert "1 Tests ausgefuehrt" in capsys.readouterr().out


def test_alles_uebersprungen_ist_rot(tmp_path, capsys):
    """Der Fall aus F-20: Exit-Code 0 von pytest, trotzdem nichts ausgefuehrt."""
    bericht = _bericht(
        tmp_path / "bericht.xml",
        '<testsuites><testsuite name="pytest" tests="2">'
        '<testcase classname="t" name="a"><skipped message="keine Instanz"/></testcase>'
        '<testcase classname="t" name="b"><skipped message="keine Instanz"/></testcase>'
        "</testsuite></testsuites>",
    )

    assert main(["ausgefuehrte_tests.py", str(bericht)]) == 1
    assert capsys.readouterr().err.strip(), "Der Abbruch nennt keinen Grund"


def test_fehlender_bericht_ist_rot(tmp_path, capsys):
    """Kein Bericht heisst nicht 'nichts zu beanstanden'.

    Schreibt pytest keinen Bericht - weil der Lauf vorher abbrach oder der Pfad
    falsch ist -, dann ist ueber die Ausfuehrung nichts bekannt. Unbekannt darf
    hier nicht gruen bedeuten, sonst haengt der ganze Schritt an einem Dateinamen.
    """
    fehlt = tmp_path / "gibt-es-nicht.xml"

    assert main(["ausgefuehrte_tests.py", str(fehlt)]) == 1
    assert capsys.readouterr().err.strip(), "Der Abbruch nennt keinen Grund"
