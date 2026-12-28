"""Dieselbe Messung wie in ``test_eval_e21.py`` -- mit dem echten Embedding.

**Dieser Lauf kostet Geld.** Er ruft ``text-embedding-3-small`` bei OpenAI auf
und ist deshalb doppelt abgewaehlt: Der Marker ``kostet`` steht in
``addopts`` ausgeschlossen, und zwar getrennt von ``eval``, damit auch
``-m eval`` nichts bezahlt. Aufruf ausdruecklich::

    set -a; source .env; set +a
    cd backend && ../.venv/bin/python -m pytest -m kostet -s

Umfang der Kosten: rund 60 Chunk-Einbettungen beim Einlesen und, dank
``_GemerkterEinbetter``, etwa 60 verschiedene Suchanfragen statt der sonst
noetigen knapp 200 -- zusammen deutlich unter einem Cent. Teuer ist daran
nichts; die Trennung schuetzt nicht vor dem Betrag, sondern davor, dass ein
Routinelauf unbemerkt eine externe API anfaesst.

**Warum es diesen Lauf gibt.** Die Zahlen in E-21 stammen vom lexikalischen
Doppel. ``HashingEmbeddings`` ist Bag-of-Words und kennt keine Bedeutung: Wo das
echte Modell „Was kostet der Austausch?" und „Preis des Druckventils" in
dieselbe Gegend legt, verbindet das Doppel nur gemeinsame Woerter. Eine
Empfehlung, die auf zwoelf Faellen unter einem solchen Doppel beruht, ist eine
Vermutung ueber das Produkt, keine Aussage darueber. Dieser Lauf prueft die
eine Zahl nach, auf der die Empfehlung steht: wie oft die erwartete Seite auf
Rang 1 liegt.

**Was er nicht tut.** Geantwortet wird weiterhin vom Doppel. Das Chatmodell
bleibt ``LexicalChatModel``, auch wenn der Anbieter fuer die Einbettung auf
``openai`` steht -- gemessen wird das Retrieval, und ein echtes Chatmodell
brachte Nichtdeterminismus und echte Kosten in eine Messung, die beides nicht
braucht. Die A-Spalten aus Abschnitt b) sind deshalb hier nicht wiederholt;
vergleichbar ist R2, und A4 nur insoweit, als es den Beleg der Doppel-Antwort
auf der erwarteten Seite zaehlt.

**Die Logik ist nicht nachgebaut, sondern importiert.** ``_dialog``, ``_suchen``
und das Hochladen kommen aus ``test_eval_e21``. Zwei Fassungen derselben
Strategie waeren der sicherste Weg, einen Unterschied zu messen, der nur im
Messwerkzeug steckt.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from tests.e21.bewertung import bewerten, wert_landkarte
from tests.e21.faelle import FAELLE, SEITEN_ZU_BAUTEIL
from tests.e21.strategien import HISTORIEN, STRATEGIEN
from tests.fixtures.make_fixtures import EVAL_BAUTEILE, EVAL_SEITEN
from tests.integration.test_eval_e21 import _dialog, _hochladen, _suchen

pytestmark = [pytest.mark.integration, pytest.mark.kostet]

BERICHT = Path(__file__).parents[3] / "docs" / "messungen" / "e21-echtes-embedding.md"
KARTE = wert_landkarte(EVAL_BAUTEILE)

_abschnitte: list[str] = []


def _sagen(text: str = "") -> None:
    print(text)
    _abschnitte.append(text)


class _GemerkterEinbetter:
    """Legt sich die Einbettung je Anfragetext ab.

    Ueber zwoelf Faelle, fuenf Strategien und zwei Historien kommt derselbe
    Anfragetext vielfach vor -- ``S0``, ``S2a``, ``S2b`` und ``S3`` betten alle
    die blanke Frage ein. Ohne diesen Zwischenspeicher bezahlt der Lauf
    dieselbe Zeichenkette ein Dutzend Mal, und weil das Modell deterministisch
    ist, bekaeme er dafuer jedes Mal dasselbe zurueck.
    """

    def __init__(self, echt) -> None:
        self._echt = echt
        self._bekannt: dict[str, list[float]] = {}
        self.aufrufe = 0

    def embed_query(self, text: str) -> list[float]:
        if text not in self._bekannt:
            self.aufrufe += 1
            self._bekannt[text] = self._echt.embed_query(text)
        return self._bekannt[text]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self.embed_query(t) for t in texts]


@pytest.fixture(scope="module")
def echte_einstellungen():
    """Hebt die Sperre gegen bezahlte Aufrufe auf -- fuer dieses Modul allein.

    ``_keine_bezahlten_aufrufe`` in ``conftest.py`` setzt ``LLM_PROVIDER=fake``
    fuer die ganze Sitzung, damit kein Test versehentlich Geld kostet. Hier
    wird sie absichtlich umgangen, und nur hier: Der Marker ``kostet`` sorgt
    dafuer, dass dieses Modul ueberhaupt nur auf ausdruecklichen Zuruf laeuft.
    Danach wird der Ausgangszustand wiederhergestellt, damit ein gemeinsamer
    Lauf mit anderen Tests diese nicht auf echte Modelle umstellt.
    """
    from app.config import Settings, get_settings

    vorher = os.environ.get("LLM_PROVIDER")
    os.environ["LLM_PROVIDER"] = "openai"
    get_settings.cache_clear()
    einstellungen = Settings()  # type: ignore[call-arg]

    if not einstellungen.openai_api_key:
        os.environ["LLM_PROVIDER"] = vorher or "fake"
        get_settings.cache_clear()
        pytest.fail(
            "OPENAI_API_KEY fehlt. Dieser Lauf misst ausdruecklich mit dem "
            "echten Modell; ohne Schluessel gibt es nichts zu messen. Kein "
            "Ueberspringen -- ein stiller Durchlauf waere genau der Fehler aus "
            "F-20."
        )
    assert not einstellungen.use_fake_models, "Die Umstellung hat nicht gegriffen."

    yield einstellungen

    os.environ["LLM_PROVIDER"] = vorher or "fake"
    get_settings.cache_clear()


@pytest.fixture
def echtes_handbuch(api, alice, alice_notebook, echte_einstellungen) -> str:
    """Die Fixture, eingelesen mit echten Embeddings.

    Das Einlesen laeuft durch denselben Endpunkt wie sonst; weil
    ``LLM_PROVIDER`` jetzt auf ``openai`` steht, bekommen die Chunks echte
    Vektoren und die Kennung ``openai:text-embedding-3-small:1536``. Das ist
    noetig, nicht nur sauber: ``search_chunks`` verlangt die Kennung, und
    Vektoren aus zwei Modellen im selben Index ergeben Abstaende, die wie
    Aehnlichkeit aussehen und keine sind.
    """
    quelle = _hochladen(api, alice, alice_notebook, "folgefrage_eval.pdf")
    assert quelle["status"] == "ready", quelle
    return alice_notebook


DOPPEL_BERICHT = BERICHT.parent / "e21-folgefragen.md"


def _doppel_r2_lesen() -> dict[tuple[str, str], int]:
    """Liest die Vergleichszahlen aus dem eingecheckten Doppel-Bericht.

    Erst standen sie hier als Literal. Das war falsch, und zwar auf eine Art,
    die genau zum Thema gehoert: **Die Zahlen des Doppels sind nicht
    reproduzierbar.** Zwei Laeufe desselben Codes gegen dieselbe Fixture
    ergaben in acht Zellen Unterschiede von einem Fall. Ein Literal haette
    schweigend veraltet und eine Abweichung gemeldet, die keine ist.

    Der Grund steht in F-32: Bei einer Bag-of-Words-Einbettung haben viele
    Chunks die Aehnlichkeit **exakt** 0,0 -- bei der Pronomenfrage 13 von 16 --,
    und ``match_chunks`` sortiert ohne zweites Ordnungskriterium. Welche dieser
    gleichwertigen Zeilen in die Trefferliste geraet, entscheidet dann die
    physische Zeilenreihenfolge der Datenbank.

    Gelesen statt festgeschrieben heisst: Die Gegenueberstellung zeigt immer
    den Stand, der im Repository liegt, und kann nicht leise auseinanderlaufen.
    """
    import re

    if not DOPPEL_BERICHT.exists():
        return {}
    muster = re.compile(r"^\|\s*(H[01])\s*\|\s*(S[0-9a-b]+)\s*\|\s*(\d+)/12\s*\|")
    gefunden: dict[tuple[str, str], int] = {}
    for zeile in DOPPEL_BERICHT.read_text(encoding="utf-8").splitlines():
        if (treffer := muster.match(zeile)) is not None:
            gefunden[(treffer.group(1), treffer.group(2))] = int(treffer.group(3))
    return gefunden


def _vorbedingung_pruefen(alice, einstellungen, notebook_id, sagen=lambda _t: None):
    """Nachsehen, ob ueberhaupt etwas Echtes im Index liegt.

    Ohne diese Probe ist jede folgende Null zweideutig: Sie hiesse entweder
    „das Modell trifft nicht" oder „es wurde nie etwas gefunden, weil die
    Kennung nicht passt". Eine eindeutige Frage, deren Bauteil nur auf einer
    Seite vorkommt, muss diese Seite auf Rang 1 liefern -- sonst ist der Lauf
    nicht auswertbar und bricht ab, statt eine Tabelle voller Nullen zu
    erzeugen (F-29).

    Steht absichtlich als Funktion da und nicht nur als eigener Test: Das
    Notizbuch ist funktionsweit, ein eigener Test haette also ein **anderes**
    geprueft als die Messung - eine Wache, die woanders steht als das, was sie
    bewachen soll.
    """
    from app.db import service_client, user_client
    from app.rag.llm import embedding_kennung, get_embeddings

    kennung = embedding_kennung(einstellungen)
    assert kennung == "openai:text-embedding-3-small:1536", kennung

    service = service_client(einstellungen)
    quellen = (
        service.table("sources")
        .select("id")
        .eq("notebook_id", notebook_id)
        .execute()
        .data
    )
    ids = [q["id"] for q in quellen]
    chunks = (
        service.table("chunks")
        .select("id,embedding_model")
        .in_("source_id", ids)
        .execute()
        .data
    )
    assert chunks, "Keine Chunks eingelesen."
    fremde = {c["embedding_model"] for c in chunks} - {kennung}
    assert not fremde, f"Chunks mit fremder Kennung im Index: {fremde}"
    sagen(f"Chunks im Index: {len(chunks)}, alle mit Kennung `{kennung}`.\n")

    einbetter = get_embeddings(einstellungen)
    client = user_client(einstellungen, alice.token)
    treffer, _ = _suchen(
        client, einstellungen, notebook_id, einbetter,
        "S0", "Wie oft muss die Steuerplatine gewartet werden?", [], 0.0,
    )
    assert treffer, "Die Rohsuche findet nichts - der Lauf waere nicht auswertbar."
    assert treffer[0].page_number == EVAL_SEITEN["Steuerplatine"], (
        "Schon die eindeutige Kontrollfrage landet auf der falschen Seite: "
        f"{treffer[0].page_number} statt {EVAL_SEITEN['Steuerplatine']}. "
        "Dann misst der Lauf nicht das Modell, sondern einen Aufbaufehler."
    )
    sagen(
        "Kontrollfrage (eindeutig, Bauteil nur auf einer Seite): Rang 1 ist "
        f"Seite {treffer[0].page_number}, Aehnlichkeit "
        f"{treffer[0].similarity:.4f}.\n"
    )


def test_r2_mit_echtem_embedding(api, alice, echte_einstellungen, echtes_handbuch):
    """Die Rangfolge, gemessen mit ``text-embedding-3-small``.

    Gemessen wird dieselbe Kennzahl wie in Abschnitt b) der Doppel-Messung: R2,
    die erwartete Seite auf Rang 1. Zwei Durchgaenge wie dort -- ohne Schwelle
    (Rangfolge) und mit der produktiven Mindestaehnlichkeit (Verhalten).

    Der Grund fuer die Trennung ist beim echten Modell ein anderer als beim
    Doppel: Dort verfaelschte die Schwelle den Vergleich, weil die Aehnlichkeit
    an der Laenge der Anfrage hing. Hier ist gerade interessant, **ob** dieser
    Laengeneffekt verschwindet. Der Durchgang mit Schwelle sagt das.
    """
    from app.db import user_client
    from app.rag.fakes import LexicalChatModel
    from app.rag.llm import get_embeddings

    _vorbedingung_pruefen(alice, echte_einstellungen, echtes_handbuch, _sagen)

    client = user_client(echte_einstellungen, alice.token)
    einbetter = _GemerkterEinbetter(get_embeddings(echte_einstellungen))
    # Bewusst das Doppel: gemessen wird das Retrieval. Ein echtes Chatmodell
    # brachte Kosten und Nichtdeterminismus in eine Messung, die von der Antwort
    # nur wissen muss, welchen Beleg sie traegt.
    modell = LexicalChatModel()

    def messen(schwelle):
        gesammelt = {}
        for fall in FAELLE:
            for historie in HISTORIEN:
                for strategie in STRATEGIEN:
                    treffer, text, belege, code, ausweich = _dialog(
                        client, echte_einstellungen, echtes_handbuch, einbetter,
                        modell, fall, strategie, historie, schwelle,
                    )
                    gesammelt[(fall.schluessel, historie, strategie)] = bewerten(
                        text=text,
                        belege=belege,
                        treffer_seiten=tuple(t.page_number for t in treffer),
                        ueber_schwelle=len(treffer),
                        erwartete_seiten=fall.erwartete_seiten,
                        verbotene_seiten=fall.verbotene_seiten,
                        erwartete_werte=fall.erwartete_werte,
                        karte=KARTE,
                        seiten_zu_bauteil=SEITEN_ZU_BAUTEIL,
                    )
        return gesammelt

    rang = messen(0.0)
    echt = messen(echte_einstellungen.retrieval_min_similarity)

    _sagen("\n## R2: erwartete Seite auf Rang 1\n")
    doppel = _doppel_r2_lesen()
    _sagen(
        "Zwoelf Faelle je Feld. Links das echte Modell, in Klammern das "
        "lexikalische Doppel -- **gelesen** aus `e21-folgefragen.md`, nicht "
        "festgeschrieben. Dessen Zahlen schwanken zwischen Laeufen um bis zu "
        "einen Fall je Zelle, weil bei Bag-of-Words viele Chunks exakt "
        "gleich aehnlich sind und `match_chunks` ohne zweites "
        "Ordnungskriterium sortiert (F-32). Die Klammerwerte sind deshalb "
        "eine Groessenordnung, kein Messwert.\n"
    )
    _sagen("| Historie | " + " | ".join(STRATEGIEN) + " |")
    _sagen("|---" * (len(STRATEGIEN) + 1) + "|")

    abweichungen: list[str] = []
    for historie in HISTORIEN:
        felder = []
        for strategie in STRATEGIEN:
            echt_zahl = sum(
                1
                for fall in FAELLE
                if rang[(fall.schluessel, historie, strategie)].r2_seite_auf_rang_1
            )
            vergleich = doppel.get((historie, strategie))
            if vergleich is None:
                felder.append(f"{echt_zahl} *(?)*")
                continue
            felder.append(f"{echt_zahl} *({vergleich})*")
            # Nur Unterschiede ab zwei Faellen gelten als Abweichung: einer
            # liegt innerhalb der gemessenen Schwankung des Doppels.
            if abs(echt_zahl - vergleich) >= 2:
                abweichungen.append(
                    f"{historie}/{strategie}: echt {echt_zahl}, Doppel {vergleich}"
                )
        _sagen(f"| {historie} | " + " | ".join(felder) + " |")

    _sagen("\n### Mit der produktiven Schwelle "
           f"`{echte_einstellungen.retrieval_min_similarity}`\n")
    _sagen("| Historie | " + " | ".join(STRATEGIEN) + " |")
    _sagen("|---" * (len(STRATEGIEN) + 1) + "|")
    for historie in HISTORIEN:
        felder = []
        for strategie in STRATEGIEN:
            r2 = sum(
                1
                for fall in FAELLE
                if echt[(fall.schluessel, historie, strategie)].r2_seite_auf_rang_1
            )
            leer = sum(
                1
                for fall in FAELLE
                if echt[(fall.schluessel, historie, strategie)].r4_ueber_schwelle == 0
            )
            felder.append(f"{r2} (leer: {leer})")
        _sagen(f"| {historie} | " + " | ".join(felder) + " |")

    _sagen("\n### Je Fall, Historie H0, ohne Schwelle\n")
    _sagen("| Fall | Klasse | " + " | ".join(STRATEGIEN) + " |")
    _sagen("|---|---" + "|---" * len(STRATEGIEN) + "|")
    for fall in FAELLE:
        spalten = [
            "ja" if rang[(fall.schluessel, "H0", s)].r2_seite_auf_rang_1 else "–"
            for s in STRATEGIEN
        ]
        _sagen(f"| {fall.schluessel} | {fall.klasse} | " + " | ".join(spalten) + " |")

    # Warum S3 hier mit S0 zusammenfaellt, nicht gefolgert, sondern gemessen:
    # Die Bedingung von S3 lautet "die Rohsuche findet nichts ueber der
    # Schwelle". Ob sie jemals zutrifft, haengt am Abstand zwischen der
    # Aehnlichkeit echter Vektoren und `retrieval_min_similarity` - und genau
    # den zeigt diese Tabelle.
    _sagen("\n### Wie weit die Rohsuche ueber der Schwelle liegt\n")
    _sagen(
        "Beste Aehnlichkeit der **blanken** letzten Frage je Fall, ohne "
        "Historie und ohne Anreicherung. Die Spalte rechts sagt, ob S3 "
        "ausweichen wuerde.\n"
    )
    _sagen("| Fall | beste Aehnlichkeit | ueber `0.25`? | S3 weicht aus? |")
    _sagen("|---|---|---|---|")
    schwelle_echt = echte_einstellungen.retrieval_min_similarity
    kleinste = 1.0
    ausweichungen = 0
    for fall in FAELLE:
        treffer, _ = _suchen(
            client, echte_einstellungen, echtes_handbuch, einbetter,
            "S0", fall.runden[-1], [], 0.0,
        )
        beste = treffer[0].similarity if treffer else 0.0
        kleinste = min(kleinste, beste)
        reicht = beste >= schwelle_echt
        if not reicht:
            ausweichungen += 1
        _sagen(
            f"| {fall.schluessel} | {beste:.4f} | "
            f"{'ja' if reicht else 'nein'} | {'ja' if not reicht else 'nein'} |"
        )
    _sagen(
        f"\nNiedrigster Wert ueber alle zwoelf Faelle: **{kleinste:.4f}**, "
        f"Schwelle **{schwelle_echt}**. S3 weicht in **{ausweichungen} von "
        f"{len(FAELLE)}** Faellen aus.\n"
    )

    _sagen(f"\nBezahlte Einbettungen in diesem Lauf: {einbetter.aufrufe}.\n")
    if abweichungen:
        _sagen("\n**Abweichungen von mindestens zwei Faellen gegenueber dem "
               "Doppel:** " + "; ".join(abweichungen) + "\n")
    else:
        _sagen("\nKeine Abweichung von mehr als einem Fall gegenueber dem "
               "Doppel.\n")

    # Keine Zusicherung ueber die Zahlen - das hier ist eine Messung. Geprueft
    # wird nur, dass ueberhaupt gemessen wurde.
    assert len(rang) == len(FAELLE) * len(HISTORIEN) * len(STRATEGIEN)
    assert einbetter.aufrufe > 0, "Es wurde nichts eingebettet."


@pytest.fixture(scope="module", autouse=True)
def bericht():
    yield
    if not _abschnitte:
        return
    from datetime import UTC, datetime

    kopf = [
        "# E-21 mit dem echten Embedding-Modell",
        "",
        "**Erzeugt** von `backend/tests/integration/test_eval_e21_echt.py` am "
        f"{datetime.now(UTC).strftime('%Y-%m-%d %H:%M UTC')}. "
        "Wird bei jedem Lauf ueberschrieben.",
        "",
        "Modell: `text-embedding-3-small`, 1536 Dimensionen. Geantwortet hat "
        "weiterhin das lexikalische Doppel -- gemessen ist das Retrieval, nicht "
        "die Antwort.",
        "",
    ]
    BERICHT.parent.mkdir(parents=True, exist_ok=True)
    BERICHT.write_text("\n".join(kopf + _abschnitte) + "\n", encoding="utf-8")
    print(f"\nBericht geschrieben: {BERICHT}")
