"""Lesereihenfolge auf mehrspaltigen Seiten.

pdfplumber fasst zusammen, was auf einer Hoehe steht. Auf einer zweispaltigen
Seite ist eine solche Zeile aber keine: links steht ein Satz, rechts ein anderer.
Ohne diesen Schritt liegen beide Texte ineinander im Index, das Modell liest
Satzteile aus zwei Absaetzen im Wechsel, und die Markierung im Viewer laeuft quer
ueber die Seite (F-52).

Gesucht wird eine **Gasse**: ein senkrechter Streifen, der ueber mehrere Zeilen
frei bleibt. Zeilen, die ihn kreuzen, etwa Ueberschriften ueber die volle Breite,
trennen Abschnitte voneinander. Innerhalb eines Abschnitts wird erst die linke
und dann die rechte Seite gelesen.

EINE GASSE ALLEIN BEWEIST KEINE SPALTEN
---------------------------------------
Zwischen der Beschriftung und den Zahlen einer Tabelle liegt genauso ein freier
Streifen. Wer dort teilt, bekommt erst alle Beschriftungen und dann alle Zahlen,
und keine Zahl ist mehr zuzuordnen. Gemessen in AP-M3: Es traefe ausgerechnet die
Kennzahlenseite. Deshalb zwei Bedingungen, `_ist_tabellenzeile` und
`_steht_fuer_sich`. Im Zweifel wird **nicht** geteilt; dann bleibt die Seite so
gelesen wie ohne dieses Modul.

Belegt durch: tests/test_spalten.py
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

# Alle Breiten als Anteil der sichtbaren Seitenbreite. Auf A4 sind 0,015 rund
# neun Punkt: mehr als ein Wortabstand, weniger als der uebliche Spaltenabstand.
GASSENBREITE = 0.015
#: So weit duerfen Zeilenanfaenge streuen und gelten noch als buendig.
KANTE = 0.004
#: So viele Zeilen muessen auf beiden Seiten nebeneinanderstehen.
MIN_ZEILEN = 4
#: Anteil der Zeilen, die mitten im Satz beginnen. Bei Fliesstext ist es rund
#: die Haelfte, bei Tabellenbeschriftungen nahezu keine.
MIN_FORTSETZUNGEN = 0.2
#: Kuerzere Zeilen zaehlen nicht als Satz: "a)" beginnt auch klein.
MIN_WOERTER = 3

# Minuszeichen kommen in vier Schreibweisen vor: Bindestrich, Halbgeviertstrich,
# Ziffernstrich (U+2012) und das mathematische Zeichen (U+2212).
_STRICHE = "\\-\u2013\u2012\u2212"
#: Ein einzelner Wert, auch mit Vorzeichen oder als Prognose: "-224", ">27", "~70".
_ZAHL = re.compile(rf"[+{_STRICHE}~<>\u2264\u2265\u00b1]?[\d.,]*%?")
#: Alles, was in einer Zahlenzelle stehen kann, also auch Spannen und Paare:
#: "63-67", "12/2023", "9,3 / 1,8". Der Geviertstrich fehlt mit Absicht, er steht
#: als Spiegelstrich vor Text.
_ZAHLENZELLE = re.compile(rf"[\d.,+{_STRICHE}~<>\u2264\u2265\u00b1%/]+")


@dataclass(frozen=True, slots=True)
class Wortlage:
    """Ein Wort und seine waagerechte Lage auf der ungedrehten Seite."""

    text: str
    x0: float
    x1: float
    nummer: int  # Position in der Wortliste des Aufrufers


Zeile = list[Wortlage]


def lesereihenfolge(zeilen: Sequence[Zeile]) -> list[Zeile]:
    """Ordnet die Zeilen einer Seite so, dass Spalten nacheinander kommen.

    Erwartet die Zeilen von oben nach unten und darin die Woerter von links nach
    rechts. Zurueck kommen dieselben Woerter; eine Zeile, die ueber zwei Spalten
    lief, wird zu zweien. Ohne Spalten bleibt alles, wie es war.
    """
    geordnet: list[Zeile] = []
    offen = [list(zeilen)]
    while offen:
        teil = offen.pop()
        schnitt = _bester_schnitt(teil)
        if schnitt is None:
            geordnet.extend(teil)
            continue
        von, bis, x = schnitt
        links, rechts = _teile(teil[von:bis], x)
        # Jedes Stueck kann wieder Spalten enthalten: So werden aus zwei Spalten
        # drei, und der Rest der Seite darf eigene Gassen haben. Das oberste
        # Stueck kommt zuletzt auf den Stapel und damit als Naechstes dran.
        offen.extend((teil[bis:], rechts, links, teil[:von]))
    return geordnet


def _bester_schnitt(zeilen: Sequence[Zeile]) -> tuple[int, int, float] | None:
    """Der Abschnitt und die Gasse, neben der die meisten Zeilen stehen."""
    bester: tuple[int, int, float] | None = None
    hoechstzahl = MIN_ZEILEN - 1
    for x in _spaltenkanten(zeilen):
        von = 0
        for i, zeile in enumerate([*zeilen, None]):
            if zeile is not None and not _kreuzt(zeile, x):
                continue
            anzahl = _nebeneinander(zeilen[von:i], x)
            if anzahl > hoechstzahl and _steht_fuer_sich(_teile(zeilen[von:i], x)[0]):
                bester, hoechstzahl = (von, i, x), anzahl
            von = i + 1
    return bester


def _spaltenkanten(zeilen: Sequence[Zeile]) -> list[float]:
    """Stellen, an denen mehrere Zeilen buendig nach einer Luecke beginnen."""
    anfaenge: dict[int, list[float]] = defaultdict(list)
    for zeile in zeilen:
        ende = float("-inf")
        for wort in zeile:
            if wort.x0 - ende >= GASSENBREITE:
                anfaenge[round(wort.x0 / KANTE)].append(wort.x0)
            ende = max(ende, wort.x1)
    return [
        min(stellen)
        for fach, stellen in sorted(anfaenge.items())
        if sum(len(anfaenge.get(f, ())) for f in (fach - 1, fach, fach + 1)) >= MIN_ZEILEN
    ]


def _teile(zeilen: Sequence[Zeile], x: float) -> tuple[list[Zeile], list[Zeile]]:
    links = [[w for w in zeile if w.x0 < x] for zeile in zeilen]
    rechts = [[w for w in zeile if w.x0 >= x] for zeile in zeilen]
    return [z for z in links if z], [z for z in rechts if z]


def _kreuzt(zeile: Zeile, x: float) -> bool:
    if any(w.x0 < x and w.x1 > x - GASSENBREITE for w in zeile):
        return True
    return _ist_tabellenzeile(zeile, x)


def _ist_tabellenzeile(zeile: Zeile, x: float) -> bool:
    """Links Beschriftung, gleich hinter der Gasse nur Zahlen: Das gehoert zusammen.

    Angesehen wird die erste Zelle rechts und nicht alles rechts: Neben einer
    Tabelle kann Fliesstext stehen, und dann liegt die Gasse, die zwischen ihren
    Zahlenspalten verlaeuft, vor "26.203 Der Bereich ...".
    """
    links = [w for w in zeile if w.x0 < x]
    zelle: Zeile = []
    for wort in (w for w in zeile if w.x0 >= x):
        if zelle and wort.x0 - zelle[-1].x1 >= GASSENBREITE:
            break
        zelle.append(wort)
    return (
        bool(zelle)
        and all(_ZAHLENZELLE.fullmatch(w.text) for w in zelle)
        and any(zeichen.isalpha() for w in links for zeichen in w.text)
    )


def _nebeneinander(zeilen: Sequence[Zeile], x: float) -> int:
    """Wie viele Zeilen auf der schwaecher besetzten Seite neben der anderen stehen.

    Gezaehlt wird je Seite und nicht je Zeile: Sind die Spalten um eine halbe
    Zeile versetzt, steht nie links und rechts etwas auf derselben Hoehe.
    """
    links = [i for i, zeile in enumerate(zeilen) if zeile[0].x0 < x]
    rechts = [i for i, zeile in enumerate(zeilen) if zeile[-1].x0 >= x]
    if not links or not rechts:
        return 0
    von, bis = max(links[0], rechts[0]), min(links[-1], rechts[-1])
    return min(sum(von <= i <= bis for i in seite) for seite in (links, rechts))


def _steht_fuer_sich(links: Sequence[Zeile]) -> bool:
    """Ob die linke Seite ohne die rechte einen Sinn ergibt.

    Entweder laufen dort Saetze ueber das Zeilenende hinaus, oder es ist eine
    eigene Tabelle mit Beschriftung und Zahl. Bleibt beides aus, gehoert zu jeder
    Zeile vermutlich etwas von rechts: der Wert zu einer Beschriftung, der Titel
    zu einer Seitenzahl, der Text zu einem "a)".

    Als Zahl am Ende gilt nur ein einzelner Wert. Ein Zeitraum gehoert zur
    Beschriftung: Hinter "Bankdarlehen 2023-2026" kommt der Betrag erst noch.
    """
    fortsetzungen = sum(
        len(zeile) >= MIN_WOERTER and zeile[0].text[0].islower() for zeile in links
    )
    eigene_tabelle = sum(
        zeile[0].text[0].isalpha() and bool(_ZAHL.fullmatch(zeile[-1].text)) for zeile in links
    )
    return fortsetzungen >= MIN_FORTSETZUNGEN * len(links) or eigene_tabelle * 2 >= len(links)
