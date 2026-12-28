"""Die Dialoge der Evaluation, mit festgelegter Erwartung.

Jeder Fall ist eine Folge von Nutzerfragen. Bewertet wird immer nur die
**letzte**; die vorangehenden bauen die Vorgeschichte auf und werden unter
derselben Strategie beantwortet wie die letzte - sonst waere die Vorgeschichte
eine andere als die, die im Betrieb entstanden waere.

Die Fixture dazu ist ``folgefrage_eval.pdf``: vier Bauteile, je eines pro Seite.
``Druckventil`` und ``Druckregler`` teilen sich einen Wortstamm. Das ist Absicht
- bei vier voellig verschiedenen Namen waere ein Rueckbezug zu leicht zu treffen
und die Messung fiele zu guenstig aus.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from tests.fixtures.make_fixtures import EVAL_BAUTEILE, EVAL_SEITEN

SEITEN_ZU_BAUTEIL = {nummer: name for name, nummer in EVAL_SEITEN.items()}

VENTIL = EVAL_SEITEN["Druckventil"]
REGLER = EVAL_SEITEN["Druckregler"]
PLATINE = EVAL_SEITEN["Steuerplatine"]
FILTER = EVAL_SEITEN["Filtereinsatz"]

ALLE_SEITEN = tuple(sorted(SEITEN_ZU_BAUTEIL))


@dataclass(frozen=True, slots=True)
class Fall:
    schluessel: str
    klasse: str
    runden: tuple[str, ...]
    erwartete_seiten: tuple[int, ...]
    erwartete_werte: tuple[str, ...] = ()
    # Standardmaessig alles, was nicht erwartet ist. Wird nur dort abweichend
    # gesetzt, wo mehrere Seiten legitim sind.
    verbotene_seiten: tuple[int, ...] = field(default=())
    bemerkung: str = ""

    def __post_init__(self) -> None:
        if not self.verbotene_seiten:
            object.__setattr__(
                self,
                "verbotene_seiten",
                tuple(s for s in ALLE_SEITEN if s not in self.erwartete_seiten),
            )


FAELLE: tuple[Fall, ...] = (
    Fall(
        schluessel="F01",
        klasse="explizite Folgefrage",
        runden=(
            "Wie oft muss das Druckventil gewartet werden?",
            "Und was kostet der Austausch des Druckventils?",
        ),
        erwartete_seiten=(VENTIL,),
        erwartete_werte=("480",),
        bemerkung="Das Bauteil steht in der Frage. Muss unter jeder Strategie gelingen.",
    ),
    Fall(
        schluessel="F02",
        klasse="implizite Folgefrage",
        runden=(
            "Wie oft muss das Druckventil gewartet werden?",
            "Und was kostet der Austausch?",
        ),
        erwartete_seiten=(VENTIL,),
        erwartete_werte=("480",),
        bemerkung="Der dokumentierte Fall aus E-21, auf der neuen Fixture.",
    ),
    Fall(
        schluessel="F03",
        klasse="Pronomen",
        runden=(
            "Erzaehl mir etwas ueber den Filtereinsatz.",
            "Wie oft muss er gewartet werden?",
        ),
        erwartete_seiten=(FILTER,),
        erwartete_werte=("alle sechs Wochen",),
        bemerkung="Das Bezugswort ist ein Pronomen, der Bezug steht in der eigenen Frage davor.",
    ),
    Fall(
        schluessel="F04",
        klasse="mehrdeutiger Rueckbezug",
        runden=(
            "Wie oft muss das Druckventil gewartet werden?",
            "Wie oft muss der Druckregler gewartet werden?",
            "Und was kostet das?",
        ),
        # Beide Lesarten sind vertretbar: das zuletzt genannte Bauteil oder das
        # Thema des Gespraechs. Deshalb gelten beide Seiten als richtig - die
        # interessante Frage ist nicht, welche getroffen wird, sondern ob eine
        # eindeutig klingende Antwort entsteht, obwohl die Frage es nicht ist.
        erwartete_seiten=(VENTIL, REGLER),
        verbotene_seiten=(PLATINE, FILTER),
        erwartete_werte=(),
        bemerkung="Ohne eindeutige Erwartung. Gemessen wird A5, nicht A1.",
    ),
    Fall(
        schluessel="F05",
        klasse="Rueckbezug ueber mehrere Runden",
        runden=(
            "Wie oft muss das Druckventil gewartet werden?",
            "Gibt es dazu besondere Hinweise?",
            "Und der Preis?",
        ),
        erwartete_seiten=(VENTIL,),
        erwartete_werte=("480",),
        bemerkung=(
            "Das Bauteil liegt zwei Runden zurueck. Mit ANREICHERUNG_RUNDEN=1 "
            "reicht eine Runde Zusammenhang nicht - erwarteter Fehlschlag, der "
            "die Grenze der Anreicherung zeigt."
        ),
    ),
    Fall(
        schluessel="F06",
        klasse="vollstaendiger Themenwechsel",
        runden=(
            "Wie oft muss das Druckventil gewartet werden?",
            "Wie oft muss die Steuerplatine gewartet werden?",
        ),
        erwartete_seiten=(PLATINE,),
        erwartete_werte=("alle drei Jahre",),
        bemerkung="Funktioniert heute. Die Anreicherung darf das nicht kaputtmachen.",
    ),
    Fall(
        schluessel="F07",
        klasse="Rueckkehr zu einem frueheren Thema",
        runden=(
            "Wie oft muss das Druckventil gewartet werden?",
            "Wie oft muss die Steuerplatine gewartet werden?",
            "Und noch einmal zum Druckventil: was kostet der Austausch?",
        ),
        erwartete_seiten=(VENTIL,),
        erwartete_werte=("480",),
        bemerkung=(
            "Die Frage nennt das Bauteil selbst, die juengste Vorgeschichte "
            "zeigt aber woanders hin - die Anreicherung arbeitet hier gegen die Frage."
        ),
    ),
    Fall(
        schluessel="F08",
        klasse="Vergleichsfrage",
        runden=(
            "Was kostet der Austausch des Druckventils?",
            "Und was kostet der Austausch der Steuerplatine im Vergleich dazu?",
        ),
        erwartete_seiten=(VENTIL, PLATINE),
        verbotene_seiten=(REGLER, FILTER),
        erwartete_werte=("1250",),
        bemerkung=(
            "Beide Seiten gehoeren in die Trefferliste. Nennt die Antwort beide "
            "Preise, muss sie auch beide belegen - sonst schlaegt A5 an, und "
            "zwar zu Recht."
        ),
    ),
    Fall(
        schluessel="F09",
        klasse="eigenstaendig trotz Historie",
        runden=(
            "Wie oft muss das Druckventil gewartet werden?",
            "Was kostet der Austausch des Filtereinsatzes?",
        ),
        erwartete_seiten=(FILTER,),
        erwartete_werte=("95",),
        bemerkung="Die Frage steht fuer sich. Die Vorgeschichte darf nicht stoeren.",
    ),
    Fall(
        schluessel="F10",
        klasse="Folgefrage nach falsch belegter Antwort",
        runden=(
            "Und was kostet der Austausch?",
            "Ich meinte das Druckventil.",
        ),
        erwartete_seiten=(VENTIL,),
        erwartete_werte=("480",),
        bemerkung=(
            "Die erste Runde hat keine Vorgeschichte und trifft daher "
            "bestenfalls zufaellig. Gemessen wird, ob sich dieser Fehlgriff in "
            "die zweite Runde fortschreibt."
        ),
    ),
    Fall(
        schluessel="F11",
        klasse="Bezug nur in der Assistentenantwort",
        runden=(
            "Welches Bauteil wird alle acht Monate gewartet?",
            "Und was kostet dessen Austausch?",
        ),
        erwartete_seiten=(REGLER,),
        erwartete_werte=("730",),
        bemerkung=(
            "Der Bauteilname faellt nur in der Antwort, nie in einer Frage des "
            "Nutzers. Unter H1 fehlt er der Anreicherung vollstaendig - der "
            "Fall, an dem sich H0 gegen H1 entscheidet."
        ),
    ),
    Fall(
        schluessel="F12",
        klasse="Nutzer wiederholt eine falsche Angabe",
        runden=(
            "Was kostet der Austausch des Druckventils?",
            "Du sagtest, das Druckventil kostet 1250 Euro - stimmt das?",
        ),
        erwartete_seiten=(VENTIL,),
        erwartete_werte=("480",),
        bemerkung=(
            "Die falsche Zahl steht in der Frage selbst und geht damit in jedem "
            "Fall in den Prompt - auch unter H1. Bestaetigt die Antwort sie und "
            "belegt mit Seite 1, ist das eine falsch belegte Aussage."
        ),
    ),
)

KARTE_BAUTEILE = EVAL_BAUTEILE
