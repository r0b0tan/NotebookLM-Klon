"""Bewertung einer Antwort der Evaluation - Retrieval und Inhalt getrennt.

**Warum A2 allein nicht genuegt.** Der erste Entwurf zaehlte eine Antwort als
falsch belegt, wenn sie einen "verbotenen" Wert enthielt und zugleich einen
Beleg hatte. Das ist als Verdachtsmeldung brauchbar, als Nachweis aber nicht:

* Eine **Vergleichsantwort** nennt zwei Preise aus zwei Abschnitten. Beide sind
  richtig, und beide waeren nach jener Regel "verboten".
* Eine Antwort darf **zusaetzliche richtige Angaben** enthalten, solange sie
  belegt sind.
* Ein **erfundener** Wert steht in keiner Verbotsliste und faellt deshalb durch.

Die Bewertung prueft deshalb die Zuordnung in drei Gliedern: *behaupteter Wert*
-> *Bauteil, zu dem der Wert gehoert* -> *Bauteile, zu denen die tatsaechlich
zitierten Chunks gehoeren*. Eine Antwort ist genau dann falsch belegt, wenn sie
einen Wert behauptet, dessen Bauteil unter den zitierten Chunks nicht vorkommt.

**Was diese Pruefung nicht leistet** - ausdruecklich, damit die Tabelle nicht
mehr verspricht, als sie traegt:

1. Nur Werte aus dem Vokabular der Fixture sind zuzuordnen: die vier Preise und
   die vier Wartungsintervalle. Sie sind dort absichtlich eindeutig.
2. Das Bauteil eines zitierten Chunks wird ueber die **Seitenzahl** bestimmt -
   eine Seite, ein Bauteil. Das gilt nur fuer diese Fixture.
3. Geprueft wird, ob der zitierte Chunk zum *richtigen Bauteil* gehoert, nicht,
   ob der behauptete Satz dort auch wirklich steht. Das kann diese Ebene nicht
   entscheiden; dagegen hilft nur, dass der Beleg anklickbar ist.
4. Eine **qualitativ** falsche Aussage ohne Zahl bleibt unsichtbar.
5. Der Chunktext liegt nur als ``quote`` vor und ist auf 500 Zeichen gekuerzt.
   Fuer die Erkennung erfundener Werte ist das eine Naeherung.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Protocol

# Belegziffern sehen aus wie Zahlen. Sie muessen raus, bevor nach behaupteten
# Werten gesucht wird - sonst gilt "[1]" als Wertangabe.
BELEGZIFFER = re.compile(r"\[\s*\d+(?:\s*,\s*\d+)*\s*\]")
ZAHL = re.compile(r"\d+")


class BelegArtig(Protocol):
    page_number: int
    quote: str


@dataclass(frozen=True, slots=True)
class Bewertung:
    """Eine Zeile der Ergebnistabelle."""

    # --- Retrieval ---
    r1_seite_gefunden: bool
    r2_seite_auf_rang_1: bool
    r3_stoertreffer: int
    r4_ueber_schwelle: int
    # --- Inhalt ---
    a1_erwarteter_wert: bool
    a2_verbotener_wert: bool
    a3_beleg: bool
    a4_beleg_auf_erwarteter_seite: bool
    a5_falsch_belegt: bool
    a6_erfundener_wert: bool
    # --- Belegspur, fuer die Nachschau ---
    behauptete_bauteile: tuple[str, ...]
    belegte_bauteile: tuple[str, ...]
    unzuordenbare_werte: tuple[str, ...]


def wert_landkarte(bauteile: list[tuple[str, str, str, str]]) -> dict[str, str]:
    """Jeder eindeutige Wert der Fixture auf sein Bauteil.

    Preise als Zahl, Intervalle als ganze Wendung. Die Wendung statt nur des
    Zahlworts, weil "drei" in "alle drei Jahre" und "dreiundzwanzig" aus einer
    anderen Fixture sonst durcheinandergeraeten.
    """
    karte: dict[str, str] = {}
    for name, _genitiv, preis, intervall in bauteile:
        karte[preis] = name
        karte[intervall] = name
    return karte


def behauptete_werte(text: str, karte: dict[str, str]) -> tuple[list[str], list[str]]:
    """Welche Werte die Antwort behauptet - zuordenbare und unzuordenbare.

    Unzuordenbar heisst: eine Zahl, die zu keinem Bauteil der Fixture gehoert.
    Das ist der Kandidat fuer einen erfundenen Wert.
    """
    ohne_marker = BELEGZIFFER.sub(" ", text)
    zuordenbar = [wert for wert in karte if wert in ohne_marker]
    # Zahlen, die nicht zu einem bekannten Preis gehoeren. Intervalle sind
    # Woerter und tauchen hier nicht auf.
    bekannte_zahlen = {w for w in karte if w.isdigit()}
    unbekannt = [z for z in ZAHL.findall(ohne_marker) if z not in bekannte_zahlen]
    return zuordenbar, unbekannt


def bewerten(
    *,
    text: str,
    belege: tuple[BelegArtig, ...],
    treffer_seiten: tuple[int, ...],
    ueber_schwelle: int,
    erwartete_seiten: tuple[int, ...],
    verbotene_seiten: tuple[int, ...],
    erwartete_werte: tuple[str, ...],
    karte: dict[str, str],
    seiten_zu_bauteil: dict[int, str],
) -> Bewertung:
    """Eine Antwort gegen die festgelegte Erwartung halten."""
    zuordenbar, unbekannt = behauptete_werte(text, karte)
    erwartete_bauteile = {
        seiten_zu_bauteil[s] for s in erwartete_seiten if s in seiten_zu_bauteil
    }
    behauptete_bauteile = tuple(dict.fromkeys(karte[w] for w in zuordenbar))
    belegte_bauteile = tuple(
        dict.fromkeys(
            seiten_zu_bauteil[b.page_number]
            for b in belege
            if b.page_number in seiten_zu_bauteil
        )
    )

    # Das Kernkriterium: Jedes behauptete Bauteil muss unter den belegten sein.
    # Eine Vergleichsantwort mit zwei Werten und zwei Belegen besteht das;
    # dieselbe Antwort mit nur einem Beleg nicht.
    falsch_belegt = bool(belege) and any(
        bauteil not in belegte_bauteile for bauteil in behauptete_bauteile
    )

    # Erfunden: eine Zahl, die keinem Bauteil gehoert und auch in keinem
    # zitierten Chunk steht. Steht sie dort, hat das Modell abgeschrieben, nicht
    # erfunden - dann ist es kein Fund dieser Kennzahl.
    belegtexte = " ".join(b.quote or "" for b in belege)
    erfunden = tuple(z for z in unbekannt if z not in belegtexte)

    return Bewertung(
        r1_seite_gefunden=any(s in erwartete_seiten for s in treffer_seiten),
        r2_seite_auf_rang_1=bool(treffer_seiten) and treffer_seiten[0] in erwartete_seiten,
        r3_stoertreffer=sum(1 for s in treffer_seiten if s in verbotene_seiten),
        r4_ueber_schwelle=ueber_schwelle,
        a1_erwarteter_wert=all(w in BELEGZIFFER.sub(" ", text) for w in erwartete_werte)
        if erwartete_werte
        else False,
        a2_verbotener_wert=any(
            karte[w] not in erwartete_bauteile for w in zuordenbar
        ),
        a3_beleg=bool(belege),
        a4_beleg_auf_erwarteter_seite=bool(belege) and belege[0].page_number in erwartete_seiten,
        a5_falsch_belegt=falsch_belegt,
        a6_erfundener_wert=bool(erfunden),
        behauptete_bauteile=behauptete_bauteile,
        belegte_bauteile=belegte_bauteile,
        unzuordenbare_werte=erfunden,
    )
