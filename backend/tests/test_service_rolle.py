"""Wo der Service-Role-Key verwendet werden darf - und wo nicht.

Der Service-Client umgeht **jede** RLS-Policy. Wer ihn benutzt, um Nutzerdaten
zu *lesen*, hat die Datenbankschicht der Autorisierung abgeschaltet und merkt
es nicht: Die Abfrage liefert ja Zeilen, nur eben auch fremde.

Die Regel aus ADR 0002 lautet deshalb: Der Service-Client ist fuer
Schreibvorgaenge da, die ein Nutzer nicht selbst ausfuehren darf, und erst,
nachdem die Zugehoerigkeit ueber den Nutzer-Client feststeht.

Die Regel stand bis dahin in drei Dokumenten in zwei Fassungen, von denen eine
("nie in einem Handler, der Nutzerdaten liest") der Umsetzung widersprach. Eine
Regel, die nur in Prosa steht, lebt so lange, bis jemand das Gegenteil
schreibt. Dieser Test macht aus ihr eine Zusicherung: Kommt eine Aufrufstelle
dazu, wird er rot und zwingt zur Entscheidung, ob sie dort hingehoert.
"""

from __future__ import annotations

import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"

#: Funktionen, die ``service_client`` aufrufen duerfen, mit Begruendung.
ERLAUBT = {
    "_ingest_in_background": "Einlesen: schreibt Status und Chunks, laeuft ohne Nutzertoken",
    "upload_source": "Registriert die Quelle; Zugehoerigkeit vorher ueber Nutzer-Client",
    "_abgebrochene_freigeben": "Setzt den Status einer abgebrochenen Verarbeitung",
    "_veraltete_freigeben": (
        "Setzt den Status einer Quelle, deren Einbettungen aus einem fremden "
        "Vektorraum stammen; gelesen wird vorher ueber den Nutzer-Client"
    ),
    "reingest_source": "Setzt den Status zurueck; Zugehoerigkeit vorher geprueft",
    "rename_source": (
        "Aendert den Anzeigenamen; auf `sources` gibt es nur eine Lese-Policy, "
        "und die Zugehoerigkeit steht vorher ueber den Nutzer-Client fest"
    ),
    "delete_source": (
        "Entfernt Datei und Zeile -- beides darf ein Nutzer nicht selbst, es "
        "gibt weder eine Loesch-Policy auf `sources` noch eine Schreib-Policy "
        "im Storage; gelesen wird vorher ueber den Nutzer-Client"
    ),
    "_dateien_entfernen": (
        "Entfernt die PDFs eines geloeschten Notizbuchs; im Storage gibt es keine "
        "Schreib-Policy, und die Zugehoerigkeit steht vorher ueber den Nutzer-Client fest"
    ),
    "ask": "Schreibt Nachrichten und Zitate, die Nutzer nicht selbst schreiben duerfen",
}


def _aufrufstellen() -> dict[str, set[str]]:
    """Sammelt je Datei die Funktionen, die ``service_client`` aufrufen."""
    gefunden: dict[str, set[str]] = {}
    for datei in sorted(APP.rglob("*.py")):
        if datei.name == "db.py":
            continue
        baum = ast.parse(datei.read_text(), filename=str(datei))

        for knoten in ast.walk(baum):
            if not isinstance(knoten, ast.FunctionDef | ast.AsyncFunctionDef):
                continue
            for innen in ast.walk(knoten):
                if (
                    isinstance(innen, ast.Call)
                    and isinstance(innen.func, ast.Name)
                    and innen.func.id == "service_client"
                ):
                    name = str(datei.relative_to(APP.parent))
                    gefunden.setdefault(name, set()).add(knoten.name)
    return gefunden


def test_nur_benannte_funktionen_verwenden_den_service_client():
    verwendet = {name for stellen in _aufrufstellen().values() for name in stellen}
    unerwartet = verwendet - set(ERLAUBT)
    assert not unerwartet, (
        "Neue Aufrufstelle des Service-Role-Keys: "
        + ", ".join(sorted(unerwartet))
        + ". Wenn sie dort hingehoert, in ERLAUBT eintragen - mit Begruendung. "
        "Wenn nicht, ueber den Nutzer-Client arbeiten (ADR 0002)."
    )


def test_die_liste_enthaelt_nichts_totes():
    """Abgrenzung nach oben.

    Eine Liste mit Eintraegen, die es nicht mehr gibt, waechst nur noch - und
    erlaubt irgendwann wieder etwas, worueber niemand nachgedacht hat.
    """
    verwendet = {name for stellen in _aufrufstellen().values() for name in stellen}
    veraltet = set(ERLAUBT) - verwendet
    assert not veraltet, f"Eintraege ohne Aufrufstelle: {sorted(veraltet)}"


def test_kein_service_client_ausserhalb_der_api():
    """Im Einlesepfad ja, sonst nirgends.

    Gaebe es ihn in ``retrieval`` oder ``answer``, liefe die Suche an RLS
    vorbei - und ein Notizbuch koennte Textstellen eines fremden finden.
    """
    dateien = set(_aufrufstellen())
    erlaubte_dateien = {"app/api/sources.py", "app/api/chat.py", "app/api/notebooks.py"}
    assert dateien <= erlaubte_dateien, (
        f"Service-Role-Key ausserhalb der API-Schicht: {sorted(dateien - erlaubte_dateien)}"
    )


def test_die_suche_laeuft_nicht_ueber_den_service_client():
    """Die Stelle, an der es am meisten wehtaete, ausdruecklich geprueft."""
    quelle = (APP / "rag" / "retrieval.py").read_text()
    assert "service_client" not in quelle
