"""Die Retrieval-Strategien der Evaluation - als reine Funktionen.

Fuenf Varianten, alle mit **demselben** Trefferbudget. Das ist keine
Nebensaechlichkeit: Wuerde die Vereinigung zweier Suchen am Ende mehr Chunks in
den Prompt geben duerfen als die einfache Suche, waere jeder Vorteil womoeglich
nur der groesseren Menge geschuldet und nicht der besseren Auswahl.

* ``S0``  nur der Wortlaut der Frage. Der heutige Zustand.
* ``S1``  bedingungslose Anreicherung: Vorgeschichte vor die Frage.
* ``S2a`` zwei Suchen, Dubletten ueber die hoehere Aehnlichkeit.
* ``S2b`` zwei Suchen, zusammengefuehrt ueber Reciprocal Rank Fusion.
* ``S3``  Anreicherung nur, wenn der Wortlaut nichts ueber der Schwelle findet.

``S2b`` ist ausdruecklich ein Versuch, keine gesetzte Verbesserung. Der Grund,
es ueberhaupt zu messen: Bei ``S2a`` stehen in einer Rangfolge Aehnlichkeiten
aus zwei verschiedenen Anfragen nebeneinander, und die sind nicht vergleichbar
-- belegt durch Variante D der Vormessung, wo die ideale Umformulierung wegen
ihrer Kuerze unter der Schwelle blieb. RRF umgeht das, weil es nur Raenge
verwendet. Es wirft dafuer die Information weg, *wie gut* ein Treffer war.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol

# Der uebliche Wert aus der Literatur zu Reciprocal Rank Fusion. Er daempft den
# Einfluss der vordersten Raenge; mit k=0 entschiede allein Rang 1.
RRF_K = 60

STRATEGIEN = ("S0", "S1", "S2a", "S2b", "S3")
HISTORIEN = ("H0", "H1")

# Wie viele vorangegangene Wortmeldungen in die angereicherte Anfrage gehen.
# Eins, weil E-21 Moeglichkeit 1 so beschreibt: "die letzte Frage-Antwort-Runde
# an die Suchanfrage anhaengen". Unter H0 sind das zwei Wortmeldungen (Frage und
# Antwort), unter H1 nur eine (die Frage) - die Historienvariante wirkt also
# auch hier und nicht nur im Prompt.
ANREICHERUNG_RUNDEN = 1


class Treffer(Protocol):
    """Was die Zusammenfuehrung von einem Suchtreffer braucht."""

    id: str
    similarity: float


def verlauf_fuer(historie: str, runden: Sequence[tuple[str, str]]) -> tuple[tuple[str, str], ...]:
    """Die Vorgeschichte, wie ``_verlauf`` sie liefern wuerde.

    ``H0`` ist der heutige Zustand: beide Rollen. ``H1`` nimmt nur die
    Wortmeldungen des Nutzers - der Kandidat gegen das Konsistenzproblem, weil
    dann keine Tatsachenbehauptung aus einer frueheren Antwort mehr in den
    Prompt geht.
    """
    if historie == "H1":
        return tuple((rolle, inhalt) for rolle, inhalt in runden if rolle == "user")
    return tuple(runden)


def angereicherte_anfrage(
    frage: str,
    verlauf: Sequence[tuple[str, str]],
    runden: int = ANREICHERUNG_RUNDEN,
) -> str:
    """Vorgeschichte und Frage zu einer Suchanfrage verbinden.

    Angehaengt wird *vor* die Frage, nicht dahinter. Fuer die Einbettung ist die
    Reihenfolge gleichgueltig - beide Doubles wie auch echte Embeddings mitteln
    ueber den ganzen Text -, aber so bleibt die Frage am Ende lesbar, wenn man
    sich die Anfrage im Protokoll ansieht.
    """
    if runden <= 0 or not verlauf:
        return frage
    # Eine Runde sind unter H0 zwei Wortmeldungen, unter H1 eine. Gezaehlt wird
    # deshalb in Wortmeldungen, nicht in Runden: Sonst bekaeme H1 systematisch
    # weniger Zusammenhang, und der Vergleich mit H0 liefe schief.
    vorher = [inhalt for _, inhalt in verlauf][-(runden * 2) :]
    return "\n".join([*vorher, frage])


def zusammenfuehren_max(listen: Sequence[Sequence[Treffer]], budget: int) -> list[Treffer]:
    """Dubletten ueber die hoehere Aehnlichkeit aufloesen, dann kuerzen.

    Die bekannte Schwaeche steht im Modulkopf: Die Werte stammen aus zwei
    Anfragen und sind nicht streng vergleichbar.
    """
    beste: dict[str, Treffer] = {}
    for liste in listen:
        for t in liste:
            vorhanden = beste.get(t.id)
            if vorhanden is None or t.similarity > vorhanden.similarity:
                beste[t.id] = t
    geordnet = sorted(beste.values(), key=lambda t: t.similarity, reverse=True)
    return geordnet[:budget]


def zusammenfuehren_rrf(
    listen: Sequence[Sequence[Treffer]], budget: int, k: int = RRF_K
) -> list[Treffer]:
    """Reciprocal Rank Fusion: Summe von ``1/(k+Rang)`` ueber alle Listen.

    Verwendet nur Raenge, keine Aehnlichkeiten - damit entfaellt das
    Vergleichbarkeitsproblem. Ein Chunk, der in beiden Listen vorkommt, steigt
    gegenueber einem, der nur in einer steht, selbst wenn er dort weiter hinten
    liegt. Das ist der erhoffte Effekt und zugleich das Risiko: Ein Treffer, der
    in beiden Listen mittelmaessig ist, kann einen sehr guten aus nur einer
    Liste verdraengen.

    Bei Gleichstand entscheidet die hoehere Aehnlichkeit - sonst haenge die
    Reihenfolge an der Einfuegereihenfolge des Woerterbuchs und damit am Zufall.
    """
    punkte: dict[str, float] = {}
    objekte: dict[str, Treffer] = {}
    for liste in listen:
        for rang, t in enumerate(liste, start=1):
            punkte[t.id] = punkte.get(t.id, 0.0) + 1.0 / (k + rang)
            vorhanden = objekte.get(t.id)
            if vorhanden is None or t.similarity > vorhanden.similarity:
                objekte[t.id] = t
    geordnet = sorted(
        objekte.values(), key=lambda t: (punkte[t.id], t.similarity), reverse=True
    )
    return geordnet[:budget]
