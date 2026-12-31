"""Die Mechanik aus E-21: Anreicherung und Zusammenfuehrung ueber RRF.

Ohne Datenbank und ohne Modell -- beides sind reine Funktionen. Sie sind die
Stelle, an der eine falsche Rechnung eine plausibel aussehende Trefferliste
erzeugen wuerde, und gehoeren deshalb einzeln geprueft (F-09: ein Testdouble
ist Produktionscode fuer die Aussagekraft der Tests -- fuer eine
Sortierfunktion, die ueber die Antwort entscheidet, gilt dasselbe).
"""

from __future__ import annotations

from app.rag.retrieval import (
    ANREICHERUNG_RUNDEN,
    RRF_K,
    RetrievedChunk,
    angereicherte_anfrage,
    auswaehlen,
    fuse_rrf,
)


def chunk(kennung: str, *, seite: int = 1, aehnlichkeit: float = 0.5) -> RetrievedChunk:
    return RetrievedChunk(
        id=kennung,
        source_id="q1",
        filename="handbuch.pdf",
        page_number=seite,
        chunk_index=0,
        content=f"Inhalt {kennung}",
        char_start=0,
        char_end=10,
        rects=(),
        similarity=aehnlichkeit,
    )


# --- angereicherte_anfrage -------------------------------------------------


def test_ohne_verlauf_bleibt_die_frage_unveraendert():
    """Der Rueckgabewert ist **identisch**, nicht nur gleich lang.

    Der Handler entscheidet an genau diesem Vergleich, ob er ein zweites
    Embedding bezahlt. Kaeme hier eine veraenderte Zeichenkette heraus, zahlte
    die erste Frage jedes Notizbuchs fuer eine zweite, identische Suche.
    """
    assert angereicherte_anfrage("Was kostet das?", ()) == "Was kostet das?"


def test_eine_runde_wandert_vor_die_frage():
    verlauf = (
        ("user", "Wie oft wird das Druckventil gewartet?"),
        ("assistant", "Alle zwoelf Monate."),
    )
    assert angereicherte_anfrage("Und was kostet der Austausch?", verlauf) == (
        "Wie oft wird das Druckventil gewartet?\n"
        "Alle zwoelf Monate.\n"
        "Und was kostet der Austausch?"
    )


def test_aeltere_runden_bleiben_draussen():
    """Nur die letzte Runde, auch wenn der Verlauf laenger ist.

    Sonst zieht jeder weitere Satz das Embedding vom eigentlichen Gegenstand
    weg -- und der Verlauf ist mit `history_turns` sechs Wortmeldungen lang.
    """
    verlauf = (
        ("user", "Was macht die Steuerplatine?"),
        ("assistant", "Sie steuert die Anlage."),
        ("user", "Wie oft wird das Druckventil gewartet?"),
        ("assistant", "Alle zwoelf Monate."),
    )
    ergebnis = angereicherte_anfrage("Und der Preis?", verlauf)
    assert "Druckventil" in ergebnis
    assert "Steuerplatine" not in ergebnis


def test_null_runden_schaltet_die_anreicherung_ab():
    verlauf = (("user", "Frage"), ("assistant", "Antwort"))
    assert angereicherte_anfrage("Jetzt", verlauf, runden=0) == "Jetzt"


def test_die_voreinstellung_ist_eine_runde():
    assert ANREICHERUNG_RUNDEN == 1


# --- fuse_rrf --------------------------------------------------------------


def test_ein_treffer_aus_beiden_listen_steigt():
    """Der eigentliche Zweck des Verfahrens.

    `b` liegt in keiner Liste vorn, steht aber in beiden. `a` und `c` sind
    jeweils Erster, aber nur in einer. Die Summe von 1/(k+Rang) hebt `b` ueber
    beide -- 2/(60+2) gegen 1/(60+1).
    """
    liste1 = [chunk("a"), chunk("b")]
    liste2 = [chunk("c"), chunk("b")]
    ergebnis = fuse_rrf([liste1, liste2], budget=5)
    assert [t.id for t in ergebnis][0] == "b"


def test_bei_punktgleichstand_entscheidet_die_aehnlichkeit():
    """Ohne dieses zweite Kriterium entschiede die Reihenfolge im Woerterbuch.

    Beide Treffer stehen auf Rang 1 je einer Liste, haben also dieselbe
    Punktzahl. Dann muss die hoehere Aehnlichkeit vorn liegen -- und zwar
    verlaesslich, sonst ist dieselbe Frage zweimal verschieden beantwortet.
    """
    liste1 = [chunk("schwach", aehnlichkeit=0.30)]
    liste2 = [chunk("stark", aehnlichkeit=0.80)]
    assert [t.id for t in fuse_rrf([liste1, liste2], budget=5)] == ["stark", "schwach"]
    # Und andersherum eingereicht dasselbe Ergebnis.
    assert [t.id for t in fuse_rrf([liste2, liste1], budget=5)] == ["stark", "schwach"]


def test_das_budget_wird_eingehalten():
    """Die Vereinigung darf nicht mehr Material in den Prompt bringen.

    Sonst bekaeme die zweite Suche einen Vorteil, der nichts mit besseren
    Treffern zu tun haette, sondern nur mit mehr Platz.
    """
    liste1 = [chunk(f"a{i}") for i in range(8)]
    liste2 = [chunk(f"b{i}") for i in range(8)]
    assert len(fuse_rrf([liste1, liste2], budget=8)) == 8


def test_budget_null_liefert_nichts():
    assert fuse_rrf([[chunk("a")]], budget=0) == ()


def test_eine_einzelne_liste_behaelt_ihre_reihenfolge():
    """Eine Liste mit sich selbst zusammengefuehrt ist dieselbe Liste.

    Das ist die Zusicherung hinter dem Sonderfall im Handler: Wer keinen
    Verlauf hat, bekommt genau das Ergebnis von frueher.
    """
    liste = [
        chunk("a", aehnlichkeit=0.9),
        chunk("b", aehnlichkeit=0.5),
        chunk("c", aehnlichkeit=0.1),
    ]
    assert [t.id for t in fuse_rrf([liste], budget=8)] == ["a", "b", "c"]


def test_dubletten_behalten_die_hoehere_aehnlichkeit():
    """Derselbe Chunk aus zwei Suchen: Die Oberflaeche zeigt spaeter einen Wert.

    Der hoehere ist der ehrlichere -- er sagt, wie gut die Stelle zur *besten*
    der beiden Anfragen passte.
    """
    liste1 = [chunk("a", aehnlichkeit=0.42)]
    liste2 = [chunk("a", aehnlichkeit=0.77)]
    ergebnis = fuse_rrf([liste1, liste2], budget=5)
    assert len(ergebnis) == 1
    assert ergebnis[0].similarity == 0.77


def test_leere_listen_stoeren_nicht():
    """Die zweite Suche kann nichts finden. Dann bleibt die erste uebrig."""
    assert [t.id for t in fuse_rrf([[chunk("a")], []], budget=5)] == ["a"]
    assert fuse_rrf([[], []], budget=5) == ()


def test_k_entscheidet_ab_wann_einigkeit_mehr_wiegt_als_rang():
    """Warum k=60 und nicht k=1 -- nachgerechnet, nicht behauptet.

    ``k`` bestimmt, wie stark Rangunterschiede *innerhalb* einer Liste
    durchschlagen. Mit k=1 liegen Rang 1 und Rang 2 um ein Drittel auseinander,
    mit k=60 um 1,6 Prozent. Je flacher diese Abstufung, desto mehr zaehlt, dass
    ein Chunk in **beiden** Listen vorkommt.

    Gemessen am Grenzfall: Ein Chunk auf Rang 4 beider Listen gegen einen auf
    Rang 1 nur einer Liste.

    * k=1:  2/5 = 0,400 gegen 1/2 = 0,500 -- der Einzeltreffer bleibt vorn.
    * k=60: 2/64 = 0,031 gegen 1/61 = 0,016 -- die Einigkeit gewinnt.

    Ein Treffer auf Rang 2 beider Listen gewinnt uebrigens auch mit k=1
    (2/3 gegen 1/2). Der Unterschied zeigt sich erst weiter hinten -- deshalb
    steht hier Rang 4 und nicht Rang 2.
    """
    assert RRF_K == 60
    liste1 = [chunk("einzel"), chunk("f1"), chunk("f2"), chunk("doppel")]
    liste2 = [chunk("anderer"), chunk("f3"), chunk("f4"), chunk("doppel")]

    mit_60 = [t.id for t in fuse_rrf([liste1, liste2], budget=8, k=60)]
    mit_1 = [t.id for t in fuse_rrf([liste1, liste2], budget=8, k=1)]
    assert mit_60[0] == "doppel", "mit k=60 soll Einigkeit vorgehen"
    assert mit_1[0] != "doppel", "mit k=1 soll der erste Rang vorgehen"


# --- auswaehlen: Schwelle als Tor, nicht als Filter (F-55) -----------------


def _liste(werte: dict[str, float]) -> list[RetrievedChunk]:
    """Eine Trefferliste, wie die Suche sie liefert: nach Aehnlichkeit geordnet."""
    return [
        chunk(kennung, aehnlichkeit=wert)
        for kennung, wert in sorted(werte.items(), key=lambda p: p[1], reverse=True)
    ]


#: Gemessen am 2026-12-31 mit dem echten Embedding, "Wieviele Arbeitserfahrung hat
#: Herr Bauer insgesamt?" an einem Lebenslauf mit acht Textstellen: der blosse
#: Wortlaut und die um die Vorfrage angereicherte Anfrage.
WORTLAUT = {
    "profil": 0.4144, "trainee": 0.3095, "freiberuflich": 0.2686, "festanstellung": 0.2380,
    "evaluator": 0.2132, "kenntnisse": 0.0916, "browser": 0.0823, "projekte": 0.0587,
}
ANGEREICHERT = {
    "profil": 0.4033, "trainee": 0.2737, "freiberuflich": 0.2349, "festanstellung": 0.1906,
    "evaluator": 0.1752, "browser": 0.0844, "kenntnisse": 0.0820, "projekte": 0.0690,
}


def _kennungen(treffer) -> list[str]:
    return [t.id for t in treffer]


def test_kleines_dokument_kommt_vollstaendig_an():
    """Der gemeldete Fall. Zwei Jahre Festanstellung lagen mit 0,238 knapp unter
    0,25 und fehlten der Antwort, obwohl fuenf Plaetze frei waren."""
    treffer = auswaehlen(
        [_liste(WORTLAUT), _liste(ANGEREICHERT)], budget=8, min_similarity=0.25
    )
    assert _kennungen(treffer)[:3] == ["profil", "trainee", "freiberuflich"]
    assert sorted(_kennungen(treffer)) == sorted(WORTLAUT)


def test_was_ueber_der_schwelle_liegt_behaelt_platz_und_reihenfolge():
    """Aufgefuellt wird **dahinter**. Zwei Stellen unter der Schwelle, auf die
    sich beide Suchen einigen, verdraengen keine einzige sichere."""
    eine = _liste({"a": 0.9, "x": 0.20, "y": 0.19})
    andere = _liste({"b": 0.8, "x": 0.20, "y": 0.19})
    # Gegenprobe: Blosses Zusammenfuehren ohne Schwelle zoege x nach vorn.
    assert _kennungen(fuse_rrf([eine, andere], 2))[0] == "x"

    treffer = auswaehlen([eine, andere], budget=3, min_similarity=0.25)
    assert _kennungen(treffer) == ["a", "b", "x"]


def test_volles_kontingent_ueber_der_schwelle_aendert_nichts():
    """Grosse Dokumente: Das Ergebnis ist genau das der bisherigen Suche."""
    eine = _liste({f"a{i}": 0.9 - i / 100 for i in range(8)})
    andere = _liste({f"a{i}": 0.5 + i / 100 for i in range(4, 8)} | {"tief": 0.1})
    bisher = fuse_rrf([eine, [t for t in andere if t.similarity >= 0.25]], 8)

    assert auswaehlen([eine, andere], budget=8, min_similarity=0.25) == bisher
    assert len(bisher) == 8


def test_ohne_einen_einzigen_sicheren_treffer_bleibt_es_leer():
    """Das Tor: Leer heisst, es wird kein Modell gefragt."""
    knapp = _liste({"a": 0.2499, "b": 0.24})
    assert auswaehlen([knapp, knapp], budget=8, min_similarity=0.25) == ()
    assert auswaehlen([], budget=8, min_similarity=0.25) == ()


def test_genau_auf_der_schwelle_zaehlt_als_treffer():
    """Wie bisher in ``match_chunks``: groesser **oder gleich**."""
    treffer = auswaehlen([_liste({"a": 0.25, "b": 0.1})], budget=8, min_similarity=0.25)
    assert _kennungen(treffer) == ["a", "b"]


def test_die_erste_frage_mit_nur_einer_suche_behaelt_die_reihenfolge():
    """Die erste Frage eines Notizbuchs: eine Suche, nichts zusammenzufuehren."""
    liste = _liste(WORTLAUT)
    assert auswaehlen([liste], budget=5, min_similarity=0.25) == tuple(liste[:5])
