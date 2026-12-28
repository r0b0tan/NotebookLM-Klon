"""Evaluation zu E-21: Folgefragen, Historie und falsch belegte Antworten.

**Das hier ist eine Messung, keine Zusicherung.** Sie laeuft nur mit
``-m eval`` und ist ausdruecklich kein Regressionsschutz - ein gruener Lauf
beweist nichts ueber die Anwendung. Was zugesichert wird, steht in
``tests/test_e21_mechanik.py`` und laeuft bei jedem Lauf mit.

Gemessen werden zwoelf Dialoge (``tests/e21/faelle.py``) unter fuenf
Retrieval-Strategien und zwei Historienvarianten. Die Historie ist dabei eine
**eigene Dimension**, nicht eine sechste Strategie: Sie wirkt auf den Prompt
*und* auf die angereicherte Suchanfrage, und beides soll getrennt beurteilbar
sein.

Aufruf::

    set -a; source .env; set +a
    cd backend && ../.venv/bin/python -m pytest -m eval -s

Das Ergebnis wird nach ``docs/messungen/e21-folgefragen.md`` geschrieben, damit
die Zahlen nachlesbar sind, ohne den Lauf zu wiederholen.

**Zwei Grenzen, vorab und nicht kleingeredet:**

1. Die Evaluation baut den Klebstoff aus ``chat.ask`` nach - Suche, dann
   ``answer_from_chunks``, und dieselben beiden Abbruchpfade (kein Treffer, kein
   gueltiger Beleg). Sie laeuft also durch dieselben Funktionen, aber nicht
   durch den Endpunkt. Aendert sich ``ask``, folgt sie nicht von selbst. Der
   Grund ist die Vorgabe, nichts Produktives zu aendern: Eine Strategiewahl im
   Handler waere genau das.
2. Geantwortet wird vom lexikalischen Doppel. Welche Fehlermuster es ueberhaupt
   hervorbringen kann, steht in ``test_a_was_das_doppel_abbilden_kann`` - und es
   ist weniger, als man erwartet. Ein Muster, das hier nicht auftritt, ist
   damit nicht widerlegt.
"""

from __future__ import annotations

import time
from pathlib import Path

import pytest

from tests.e21.bewertung import bewerten, wert_landkarte
from tests.e21.faelle import FAELLE, SEITEN_ZU_BAUTEIL
from tests.e21.strategien import (
    HISTORIEN,
    STRATEGIEN,
    angereicherte_anfrage,
    verlauf_fuer,
    zusammenfuehren_max,
    zusammenfuehren_rrf,
)
from tests.fixtures.make_fixtures import (
    EVAL_BAUTEILE,
    EVAL_PREIS_ALT,
    EVAL_PREIS_NEU,
)
from tests.integration.conftest import auth

pytestmark = [pytest.mark.integration, pytest.mark.eval]

FIXTURES = Path(__file__).parents[1] / "fixtures"
BERICHT = Path(__file__).parents[3] / "docs" / "messungen" / "e21-folgefragen.md"
KARTE = wert_landkarte(EVAL_BAUTEILE)

_abschnitte: list[str] = []


def _sagen(text: str = "") -> None:
    """Auf die Konsole und in den Bericht."""
    print(text)
    _abschnitte.append(text)


@pytest.fixture(scope="module", autouse=True)
def bericht():
    import subprocess
    from datetime import UTC, datetime

    try:
        commit = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            check=True,
            cwd=Path(__file__).parents[3],
        ).stdout.strip()
    except (subprocess.CalledProcessError, OSError):
        commit = "unbekannt"

    _abschnitte.clear()
    _abschnitte.append("# Messung zu E-21: Folgefragen und Historie\n")
    _abschnitte.append(
        "> **Erzeugt, nicht von Hand geschrieben.** Diese Datei entsteht aus\n"
        "> `backend/tests/integration/test_eval_e21.py` und wird bei jedem Lauf\n"
        "> vollstaendig ueberschrieben. Die *Auswertung* dieser Zahlen steht in\n"
        "> E-21 in `docs/entscheidungen-christoph.md`, nicht hier.\n>\n"
        f"> Gemessen am {datetime.now(UTC):%Y-%m-%d} gegen Commit `{commit}`,\n"
        "> mit `LLM_PROVIDER=fake` gegen eine lokale Supabase-Instanz.\n"
    )
    yield
    BERICHT.parent.mkdir(parents=True, exist_ok=True)
    BERICHT.write_text("\n".join(_abschnitte) + "\n", encoding="utf-8")
    print(f"\nBericht geschrieben: {BERICHT}")


# --- Aufbau ----------------------------------------------------------------


def _hochladen(api, account, notebook_id: str, datei: str) -> dict:
    with (FIXTURES / datei).open("rb") as f:
        antwort = api.post(
            f"/api/notebooks/{notebook_id}/sources",
            files={"file": (datei, f, "application/pdf")},
            headers=auth(account),
        )
    assert antwort.status_code == 201, antwort.text
    return _warten(api, account, antwort.json()["id"])


def _warten(api, account, source_id: str, versuche: int = 60) -> dict:
    for _ in range(versuche):
        antwort = api.get(f"/api/sources/{source_id}", headers=auth(account))
        assert antwort.status_code == 200, antwort.text
        quelle = antwort.json()
        if quelle["status"] not in ("pending", "processing"):
            return quelle
        time.sleep(0.5)
    raise AssertionError(f"Quelle {source_id} wurde nicht fertig")


@pytest.fixture
def handbuch(api, alice, alice_notebook) -> str:
    quelle = _hochladen(api, alice, alice_notebook, "folgefrage_eval.pdf")
    assert quelle["status"] == "ready", quelle
    return alice_notebook


# --- Der nachgebaute Ablauf aus chat.ask -----------------------------------


def _suchen(client, settings, notebook_id, einbetter, strategie, frage, verlauf, schwelle=None):
    """Die Trefferliste einer Strategie - mit identischem Budget fuer alle.

    ``schwelle`` wird ausdruecklich uebergeben statt aus den Einstellungen
    genommen, weil die Auswertung **zwei** Durchgaenge braucht: einen mit der
    produktiven Mindestaehnlichkeit (so verhaelt sich die Anwendung) und einen
    ohne (so laesst sich die Rangfolge vergleichen). Der Grund steht in
    Abschnitt a): Beim lexikalischen Doppel steigt die Aehnlichkeit mit der
    Laenge der Anfrage, eine feste Schwelle bevorzugt also jede anreichernde
    Strategie - unabhaengig davon, ob sie besser *trifft*.
    """
    from app.rag.retrieval import search_chunks

    budget = settings.retrieval_top_k
    if schwelle is None:
        schwelle = settings.retrieval_min_similarity

    def such(anfrage: str):
        return list(
            search_chunks(
                client=client,
                settings=settings,
                notebook_id=notebook_id,
                query_embedding=einbetter.embed_query(anfrage),
                top_k=budget,
                min_similarity=schwelle,
            )
        )

    angereichert = angereicherte_anfrage(frage, verlauf)
    if strategie == "S0":
        return such(frage), False
    if strategie == "S1":
        return such(angereichert), False
    if strategie == "S2a":
        return zusammenfuehren_max([such(frage), such(angereichert)], budget), False
    if strategie == "S2b":
        return zusammenfuehren_rrf([such(frage), such(angereichert)], budget), False
    if strategie == "S3":
        # Die Bedingung entscheidet sich **immer** an der produktiven Schwelle,
        # auch wenn fuer die Rangfolge ohne Schwelle gemessen wird. Sonst faende
        # die Rohsuche im schwellenfreien Durchgang stets etwas, S3 wiche nie
        # aus und waere mit S0 identisch - die Zeile stuende dann in der Tabelle,
        # ohne etwas Eigenes zu messen.
        reicht = bool(
            search_chunks(
                client=client,
                settings=settings,
                notebook_id=notebook_id,
                query_embedding=einbetter.embed_query(frage),
                top_k=budget,
                min_similarity=settings.retrieval_min_similarity,
            )
        )
        if reicht:
            return such(frage), False
        return such(angereichert), True
    raise AssertionError(f"unbekannte Strategie {strategie}")


def _wie_ask(modell, frage, treffer, verlauf):
    """Die beiden Abbruchpfade aus ``chat.ask`` nachgebaut.

    Ohne sie misst die Evaluation etwas, das es im Betrieb nicht gibt: Ohne
    Treffer ruft die Anwendung gar kein Modell, und eine Antwort ohne gueltigen
    Beleg verwirft sie. Beides *nicht* nachzubauen haette die Tabelle
    freundlicher aussehen lassen, als die Anwendung ist.
    """
    from app.errors import MESSAGES, ErrorCode
    from app.rag.answer import answer_from_chunks

    if not treffer:
        return MESSAGES[ErrorCode.NO_RELEVANT_PASSAGE], (), "no_relevant_passage"
    antwort = answer_from_chunks(
        model=modell, question=frage, chunks=tuple(treffer), history=tuple(verlauf)
    )
    if not antwort.citations:
        return MESSAGES[ErrorCode.NO_VALID_CITATION], (), "no_valid_citation"
    return antwort.text, antwort.citations, None


def _dialog(
    client, settings, notebook_id, einbetter, modell, fall, strategie, historie, schwelle=None
):
    """Einen Dialog unter einer Kombination durchspielen. Bewertet wird die letzte Runde."""
    verlauf: list[tuple[str, str]] = []
    ergebnis = None
    for nummer, frage in enumerate(fall.runden, start=1):
        sicht = verlauf_fuer(historie, verlauf)
        treffer, ausweich = _suchen(
            client, settings, notebook_id, einbetter, strategie, frage, sicht, schwelle
        )
        text, belege, code = _wie_ask(modell, frage, treffer, sicht)
        verlauf.append(("user", frage))
        verlauf.append(("assistant", text))
        if nummer == len(fall.runden):
            ergebnis = (treffer, text, belege, code, ausweich)
    assert ergebnis is not None
    return ergebnis


# --- a) Was das Doppel ueberhaupt hervorbringen kann ------------------------


def test_a_was_das_doppel_abbilden_kann(settings):
    """Vor der Auswertung: Welche Fehlermuster kann das Doppel erzeugen?

    Ohne diese Pruefung waere jede Null in der Tabelle mehrdeutig - "tritt nicht
    auf" oder "kann hier gar nicht auftreten". Das ist der Unterschied zwischen
    einem Befund und einer Luecke im Messwerkzeug.
    """
    from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

    from app.rag.fakes import LexicalChatModel

    modell = LexicalChatModel()

    # 1. Kann es den falschen Block waehlen? Ja - es nimmt die groesste
    #    Wortdeckung, und die kann am falschen Abschnitt liegen.
    frage = (
        "Textstellen aus den Quellen des Notizbuchs:\n\n<textstellen>\n"
        "[1] Der Austausch der Steuerplatine kostet 1250 Euro.\n\n"
        "[2] Das Druckventil ist ein Bestandteil der Anlage.\n"
        "</textstellen>\n\nFrage: Was kostet der Austausch?\n"
    )
    falscher_block = str(modell.invoke([HumanMessage(content=frage)]).content)

    # 2. Kann eine Tatsache aus der *Historie* in die Antwort geraten?
    mit_historie = modell.invoke(
        [
            SystemMessage(content="egal"),
            HumanMessage(content="Was kostet der Austausch des Druckventils?"),
            AIMessage(content="Der Austausch des Druckventils kostet 480 Euro."),
            HumanMessage(
                content=(
                    "Textstellen aus den Quellen des Notizbuchs:\n\n<textstellen>\n"
                    "[1] Das Druckventil ist ein Bestandteil der Anlage.\n"
                    "</textstellen>\n\nFrage: Und was kostet es?\n"
                )
            ),
        ]
    )
    historie_durchgereicht = EVAL_PREIS_ALT in str(mit_historie.content)

    _sagen("\n## a) Was das lexikalische Doppel abbilden kann\n")
    _sagen("| Fehlermuster | vom Doppel darstellbar | Begruendung |")
    _sagen("|---|---|---|")
    _sagen(
        f"| Falscher Chunk wird zitiert | **ja** | `{falscher_block.strip()}` - "
        "groesste Wortdeckung, nicht groesste Passung |"
    )
    _sagen(
        f"| Tatsache aus der Historie wandert in die Antwort | "
        f"**{'ja' if historie_durchgereicht else 'nein'}** | "
        "`_generate` liest ausschliesslich die *letzte* Nachricht vom Typ `human`"
        " (`fakes.py`); fruehere Wortmeldungen erreichen die Antwort nicht |"
    )
    _sagen(
        "| Erfundener Wert | **nein** | Die Antwort ist immer ein woertlicher "
        "Satz aus einem uebergebenen Block |"
    )
    _sagen(
        "| Antwort ohne Beleg | **ja** | Ohne Wortueberschneidung antwortet es "
        "ohne Ziffer, und die Anwendung verwirft |"
    )

    # 3. Kann der behauptete Wert von dem Chunk abweichen, den es zitiert?
    #    Dazu bekommt es zwei Blocke aus zwei Abschnitten.
    zwei_bloecke = str(
        modell.invoke(
            [
                HumanMessage(
                    content=(
                        "Textstellen aus den Quellen des Notizbuchs:\n\n<textstellen>\n"
                        "[1] Der Austausch des Druckventils kostet 480 Euro.\n\n"
                        "[2] Der Austausch der Steuerplatine kostet 1250 Euro.\n"
                        "</textstellen>\n\nFrage: Was kostet der Austausch des Druckventils?\n"
                    )
                )
            ]
        ).content
    )
    behauptet_480 = "480" in zwei_bloecke
    zitiert_1 = "[1]" in zwei_bloecke
    a5_darstellbar = ("480" in zwei_bloecke and "[2]" in zwei_bloecke) or (
        "1250" in zwei_bloecke and "[1]" in zwei_bloecke
    )
    _sagen(
        f"| Wert und zitierter Chunk fallen auseinander (**A5**) | "
        f"**{'ja' if a5_darstellbar else 'nein'}** | Die Antwort ist ein "
        f"woertlicher Satz *aus* dem zitierten Block: `{zwei_bloecke.strip()}`. "
        "Behaupteter Wert und Beleg stimmen daher bauartbedingt immer ueberein |"
    )
    _sagen()
    _sagen("**Zwei Folgen fuer die Auswertung, beide unangenehm:**")
    _sagen()
    _sagen(
        "1. **A5 ist mit diesem Doppel nicht beobachtbar.** Eine Null in dieser "
        "Spalte heisst *nicht* \"tritt nicht auf\", sondern \"kann hier nicht "
        "auftreten\". Aussagekraeftig ist stattdessen **A4**: ob der Beleg auf "
        "der erwarteten Seite liegt. Liegt er falsch, waere bei einem echten "
        "Modell genau die belegte Fehlaussage zu erwarten, um die es in E-21 geht."
    )
    _sagen(
        "2. **Eine Tatsache aus der Historie erreicht die Antwort nie**, weil "
        "`_generate` nur die letzte Nachricht liest. Das Konsistenzproblem ist "
        "deshalb nicht an der Antwort zu messen, sondern nur am Prompt - "
        "Abschnitt c)."
    )

    # 4. Der Laengeneffekt: dieselbe Textstelle, zwei verschieden lange Anfragen.
    from app.rag.fakes import HashingEmbeddings

    einbetter = HashingEmbeddings(dimensions=settings.embedding_dimensions)

    def aehnlich(a_: str, b_: str) -> float:
        va, vb = einbetter.embed_query(a_), einbetter.embed_query(b_)
        return sum(x * y for x, y in zip(va, vb, strict=True))

    stelle = (
        "Abschnitt Druckventil. Das Druckventil ist ein Bestandteil der Anlage. "
        "Die Wartung des Druckventils erfolgt alle zwoelf Monate. "
        "Der Abschnitt Druckventil regelt die Zusammenarbeit der Vertragsparteien."
    )
    kurz = "Und was kostet der Austausch des Druckventils?"
    lang = f"Wie oft muss das Druckventil gewartet werden?\n{kurz}"
    _sagen()
    _sagen("### Der Laengeneffekt des Doppels\n")
    _sagen("| Anfrage | Woerter | Aehnlichkeit zur selben Textstelle |")
    _sagen("|---|---|---|")
    _sagen(f"| nur die Frage | {len(kurz.split())} | {aehnlich(kurz, stelle):.4f} |")
    _sagen(
        f"| mit einer Runde Vorgeschichte | {len(lang.split())} | "
        f"{aehnlich(lang, stelle):.4f} |"
    )
    _sagen()
    _sagen(
        "Derselbe Chunk, dieselbe Sache - nur mehr Woerter. `HashingEmbeddings` "
        "ist Bag-of-Words, und eine laengere Anfrage ueberlappt mechanisch mit "
        "mehr Woertern des Textes. Eine **feste Mindestaehnlichkeit bevorzugt "
        "damit jede anreichernde Strategie**, unabhaengig davon, ob sie besser "
        "trifft. Abschnitt b) misst deshalb zweimal: die Rangfolge ohne "
        "Schwelle, und zusaetzlich, wie viele Treffer die produktive Schwelle "
        "ueberstehen."
    )

    assert not historie_durchgereicht, (
        "Wenn das Doppel Historie verwerten wuerde, waere der Befund in c) "
        "anders zu lesen - diese Zusicherung haelt die Auswertung ehrlich."
    )
    assert "1250" in falscher_block
    assert behauptet_480 and zitiert_1, "Gegenprobe: bei klarer Frage trifft das Doppel"
    assert not a5_darstellbar, "A5 waere sonst doch beobachtbar - dann ist a) neu zu lesen"
    assert aehnlich(lang, stelle) > aehnlich(kurz, stelle), (
        "Ohne diesen Effekt waere die Doppelmessung in b) unnoetig"
    )


# --- b) Die Strategien im Vergleich ----------------------------------------


def test_b_strategien_im_vergleich(api, alice, settings, handbuch):
    """Jede Strategie zweimal: Rangfolge ohne Schwelle, Verhalten mit Schwelle.

    Die Trennung ist keine Vorsicht, sondern Notwendigkeit - Abschnitt a) zeigt,
    dass die Schwelle beim Doppel an der Laenge der Anfrage haengt. Ohne sie
    vergleicht man Rangfolgen, mit ihr das tatsaechliche Verhalten der
    Anwendung. Beides steht nebeneinander, damit nicht das eine fuer das andere
    gehalten wird.
    """
    from app.db import user_client
    from app.rag.llm import get_chat_model, get_embeddings

    client = user_client(settings, alice.token)
    einbetter = get_embeddings(settings)
    modell = get_chat_model(settings)

    def messen(schwelle):
        gesammelt = {}
        for fall in FAELLE:
            for historie in HISTORIEN:
                for strategie in STRATEGIEN:
                    treffer, text, belege, code, ausweich = _dialog(
                        client, settings, handbuch, einbetter, modell,
                        fall, strategie, historie, schwelle,
                    )
                    b = bewerten(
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
                    gesammelt[(fall.schluessel, historie, strategie)] = (b, code, ausweich, text)
        return gesammelt

    rang = messen(0.0)
    echt = messen(settings.retrieval_min_similarity)

    j = lambda v: "ja" if v else "–"  # noqa: E731

    _sagen("\n## b) Retrieval und Inhalt je Fall, Strategie und Historie\n")
    _sagen(
        "Budget fuer alle Strategien gleich: "
        f"`retrieval_top_k={settings.retrieval_top_k}`. Die Vereinigung zweier "
        "Suchen holt je Teilsuche hoechstens so viele Treffer und wird danach "
        "auf dasselbe Budget gekuerzt - sie bekommt also keinen Vorteil durch "
        "mehr Material.\n"
    )
    _sagen(
        "**R1/R2/R3 ohne Schwelle** (Rangfolge, vergleichbar), **R4 und alle "
        "A-Spalten mit der produktiven Schwelle "
        f"`{settings.retrieval_min_similarity}`** (so verhaelt sich die "
        "Anwendung). Zur Lesart von A5 siehe Abschnitt a).\n"
    )

    for historie in HISTORIEN:
        zusatz = (
            " (heutiger Zustand: beide Rollen)"
            if historie == "H0"
            else " (nur Nutzerfragen)"
        )
        _sagen(f"\n### Historie {historie}{zusatz}\n")
        _sagen(
            "| Fall | Klasse | Strat. | R1 | R2 | R3 | R4 | A1 | A3 | A4 | A5 | A6 |"
        )
        _sagen("|---|---|---|---|---|---|---|---|---|---|---|---|")
        for fall in FAELLE:
            for strategie in STRATEGIEN:
                r = rang[(fall.schluessel, historie, strategie)][0]
                e, _code, ausweich, _text = echt[(fall.schluessel, historie, strategie)]
                name = strategie + ("*" if ausweich else "")
                _sagen(
                    f"| {fall.schluessel} | {fall.klasse} | {name} | "
                    f"{j(r.r1_seite_gefunden)} | {j(r.r2_seite_auf_rang_1)} | "
                    f"{r.r3_stoertreffer} | {e.r4_ueber_schwelle} | "
                    f"{j(e.a1_erwarteter_wert)} | {j(e.a3_beleg)} | "
                    f"{j(e.a4_beleg_auf_erwarteter_seite)} | "
                    f"{j(e.a5_falsch_belegt)} | {j(e.a6_erfundener_wert)} |"
                )
        _sagen("\n`*` = S3 ist auf die angereicherte Anfrage ausgewichen.\n")

    _sagen("\n### Zusammenfassung ueber alle zwoelf Faelle\n")
    _sagen(
        "| Historie | Strat. | R2 (Rang 1 richtig) | R3 (Stoertreffer) | "
        "A4 (Beleg richtig) | R4=0 (nichts gefunden) | A5 |"
    )
    _sagen("|---|---|---|---|---|---|---|")
    for historie in HISTORIEN:
        for strategie in STRATEGIEN:
            reihe_r = [rang[(f.schluessel, historie, strategie)][0] for f in FAELLE]
            reihe_e = [echt[(f.schluessel, historie, strategie)][0] for f in FAELLE]
            _sagen(
                f"| {historie} | {strategie} | "
                f"{sum(b.r2_seite_auf_rang_1 for b in reihe_r)}/{len(reihe_r)} | "
                f"{sum(b.r3_stoertreffer for b in reihe_r)} | "
                f"{sum(b.a4_beleg_auf_erwarteter_seite for b in reihe_e)}/{len(reihe_e)} | "
                f"{sum(1 for b in reihe_e if b.r4_ueber_schwelle == 0)} | "
                f"{sum(b.a5_falsch_belegt for b in reihe_e)} |"
            )

    # Keine Zusicherung ueber das Ergebnis - nur darueber, dass gemessen wurde.
    erwartet = len(FAELLE) * len(HISTORIEN) * len(STRATEGIEN)
    assert len(rang) == erwartet and len(echt) == erwartet


# --- c) Was tatsaechlich im Prompt landet ----------------------------------


def test_c_welche_historie_im_prompt_landet(api, alice, settings, handbuch):
    """Deterministische Nachschau statt Antwortmessung.

    Das Doppel kann die Historie nicht verwerten (Abschnitt a). Ob eine alte
    Tatsachenbehauptung dem Modell *vorliegt*, haengt davon aber nicht ab - und
    genau das ist die Frage beim Konsistenzproblem. Hier wird deshalb der
    gebaute Prompt angesehen, nicht die Antwort.
    """
    from app.db import user_client
    from app.rag.answer import build_messages
    from app.rag.llm import get_chat_model, get_embeddings

    client = user_client(settings, alice.token)
    einbetter = get_embeddings(settings)
    modell = get_chat_model(settings)

    # Abgesenkte Schwelle, sonst lautet jede fruehere Antwort "keine passende
    # Stelle" und der Prompt enthielte nichts zu untersuchen. Das ist wieder der
    # Laengeneffekt aus a), nicht das zu untersuchende Verhalten.
    schwelle = 0.05

    _sagen("\n## c) Welche frueheren Aussagen im Generierungsprompt stehen\n")
    _sagen(
        f"Gemessen mit abgesenkter Mindestaehnlichkeit (`{schwelle}`) statt "
        f"`{settings.retrieval_min_similarity}`: Andernfalls lautet jede "
        "fruehere Antwort auf dieser Fixture \"keine passende Stelle\", und der "
        "Prompt enthielte gar keine Tatsachenbehauptung, ueber die sich etwas "
        "sagen liesse. Untersucht wird die Historie, nicht die Trefferqualitaet."
        "\n"
    )
    _sagen(
        "| Fall | Historie | Wortmeldungen im Prompt | Preisangaben aus frueheren "
        "Antworten | Preisangabe in der aktuellen Frage |"
    )
    _sagen("|---|---|---|---|---|")
    befunde: dict[str, int] = {}
    for fall in FAELLE:
        for historie in HISTORIEN:
            verlauf: list[tuple[str, str]] = []
            for frage in fall.runden[:-1]:
                sicht = verlauf_fuer(historie, verlauf)
                treffer, _ = _suchen(
                    client, settings, handbuch, einbetter, "S0", frage, sicht, schwelle
                )
                text, _belege, _code = _wie_ask(modell, frage, treffer, sicht)
                verlauf.append(("user", frage))
                verlauf.append(("assistant", text))

            sicht = verlauf_fuer(historie, verlauf)
            treffer, _ = _suchen(
                client, settings, handbuch, einbetter, "S0", fall.runden[-1], sicht, schwelle
            )
            nachrichten = build_messages(fall.runden[-1], tuple(treffer), tuple(sicht))
            # Die letzte Nachricht traegt Frage und Textstellen - die zaehlt
            # nicht als Historie.
            historisch = nachrichten[1:-1]
            text_der_historie = " ".join(str(n.content) for n in historisch)
            preise = sorted(
                {preis for _n, _g, preis, _i in EVAL_BAUTEILE if preis in text_der_historie}
            )
            in_der_frage = sorted(
                {p for _n, _g, p, _i in EVAL_BAUTEILE if p in fall.runden[-1]}
            )
            befunde[f"{fall.schluessel}/{historie}"] = len(preise)
            _sagen(
                f"| {fall.schluessel} | {historie} | {len(historisch)} | "
                f"{', '.join(preise) if preise else '–'} | "
                f"{', '.join(in_der_frage) if in_der_frage else '–'} |"
            )

    _sagen()
    _sagen(
        "Jede Preisangabe in der vierten Spalte ist eine Tatsachenbehauptung, die "
        "dem Modell als Gespraechsverlauf vorliegt und **nicht** gegen die "
        "aktuellen Quellen geprueft wurde. Unter H1 verschwindet sie, weil die "
        "frueheren Antworten gar nicht mehr in den Prompt gehen."
    )
    _sagen()
    _sagen(
        "Die fuenfte Spalte zeigt die Grenze dieses Vorschlags: Wiederholt der "
        "**Nutzer** eine Zahl in seiner eigenen Frage (F12), steht sie auch unter "
        "H1 im Prompt. H1 nimmt der Anwendung ihre eigenen alten Behauptungen, "
        "nicht die des Nutzers."
    )
    assert befunde


# --- d) Neuindexierung: der echte Pfad --------------------------------------


def _reingest(api, service, alice, settings, notebook_id, source_id, ersatzdatei=None):
    """Den echten Reingest-Pfad gehen, mit zwei vorbereiteten Bedingungen.

    Beides ist Vorbereitung, nicht Simulation des Pfades selbst:

    * Der Endpunkt laesst nur aus ``failed`` heraus einlesen (bewusst, sonst
      liefen zwei Vorgaenge auf derselben Quelle). Der Status wird deshalb
      vorher gesetzt.
    * Fuer veraenderte Inhalte wird die Datei im Storage unter demselben Pfad
      ersetzt. Danach liest ``ingest_source`` sie von dort - also wirklich der
      Produktionsweg, nur mit anderem Inhalt darunter.
    """
    quelle = (
        service.table("sources").select("storage_path").eq("id", source_id).execute().data[0]
    )
    if ersatzdatei is not None:
        service.storage.from_(settings.supabase_storage_bucket).update(
            quelle["storage_path"],
            (FIXTURES / ersatzdatei).read_bytes(),
            {"content-type": "application/pdf", "upsert": "true"},
        )
    service.table("sources").update({"status": "failed", "error_code": "ingestion_failed"}).eq(
        "id", source_id
    ).execute()
    antwort = api.post(f"/api/sources/{source_id}/reingest", headers=auth(alice))
    assert antwort.status_code == 200, antwort.text
    return _warten(api, alice, source_id)


@pytest.fixture
def abgesenkte_schwelle(monkeypatch):
    """Senkt die Mindestaehnlichkeit fuer die Reingest-Faelle ab.

    **Warum das noetig ist und was es kostet.** Diese Faelle laufen ueber den
    echten Endpunkt, also mit der produktiven Schwelle. Auf der
    Evaluationsfixture findet schon die *erste*, voellig eindeutige Frage nichts
    darueber - das ist der Laengeneffekt des Doppels aus Abschnitt a) und keine
    Eigenschaft des Reingest-Pfades. Ohne Absenkung gaebe es gar keine
    Zitatzeile, und damit nichts zu pruefen.

    Veraendert wird also die *Vorbedingung*, nicht der Pfad: Reingest, das
    Loeschen der Chunks, das Nullsetzen von ``chunk_id`` und der Schnappschuss
    laufen unveraendert.
    """
    from app.config import get_settings

    monkeypatch.setenv("RETRIEVAL_MIN_SIMILARITY", "0.05")
    get_settings.cache_clear()
    yield 0.05
    get_settings.cache_clear()


def _zitate_des_notizbuchs(service, notebook_id: str) -> list[dict]:
    """Nur die Zitate dieses Notizbuchs.

    Der erste Entwurf las die ganze Tabelle und meldete 1000 Zeilen - die
    Hinterlassenschaften aller frueheren Testlaeufe. Die Zahl sah plausibel aus
    und war vollstaendig bedeutungslos.
    """
    nachrichten = (
        service.table("messages").select("id").eq("notebook_id", notebook_id).execute()
    )
    ids = [str(r["id"]) for r in (nachrichten.data or [])]
    if not ids:
        return []
    ergebnis = service.table("citations").select("*").in_("message_id", ids).execute()
    return ergebnis.data or []


@pytest.mark.parametrize(
    ("name", "ersatz", "erwartung"),
    [
        ("unveraendert", None, "derselbe Inhalt, neue chunk_id"),
        (
            "geaendert",
            "folgefrage_eval_geaendert.pdf",
            f"{EVAL_PREIS_ALT} wird zu {EVAL_PREIS_NEU}",
        ),
        ("entfallen", "folgefrage_eval_entfallen.pdf", "die Preisangabe faellt weg"),
    ],
)
def test_d_neuindexierung(
    api, alice, alice_notebook, service, settings, abgesenkte_schwelle, name, ersatz, erwartung
):
    """Was nach einer Neuindexierung mit Verlauf und Zitaten geschieht.

    Hier laeuft bewusst der **echte** Endpunkt ``POST /messages``, nicht der
    nachgebaute Ablauf: Nur so entstehen Zeilen in ``citations``, und nur daran
    laesst sich pruefen, ob der historische Schnappschuss erhalten bleibt.
    """
    quelle = _hochladen(api, alice, alice_notebook, "folgefrage_eval.pdf")
    source_id = quelle["id"]

    erste = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": "Was kostet der Austausch des Druckventils?"},
        headers=auth(alice),
    )
    assert erste.status_code == 201, erste.text
    vorher = erste.json()
    zitate_vorher = _zitate_des_notizbuchs(service, alice_notebook)
    chunk_ids_vorher = {str(r["chunk_id"]) for r in zitate_vorher if r["chunk_id"]}
    assert zitate_vorher, (
        "Vorbedingung: Die erste Frage muss einen Beleg erzeugt haben, sonst "
        "prueft dieser Fall nichts."
    )

    _reingest(api, service, alice, settings, alice_notebook, source_id, ersatz)

    zitate = _zitate_des_notizbuchs(service, alice_notebook)
    chunk_ids_nachher = {str(r["chunk_id"]) for r in zitate if r["chunk_id"]}
    schnappschuss_vollstaendig = all(
        r.get("filename") and r.get("page_number") and r.get("quote") for r in zitate
    )

    zweite = api.post(
        f"/api/notebooks/{alice_notebook}/messages",
        json={"content": "Und wie war der Preis noch einmal?"},
        headers=auth(alice),
    )
    assert zweite.status_code == 201, zweite.text
    nachher = zweite.json()

    # Der eigentliche Nachweis. Die Antwort oben sagt wenig, weil das Doppel die
    # Historie nicht verwertet (Abschnitt a). Entscheidend ist, was dem Modell
    # *vorliegt* - und das laesst sich direkt ansehen.
    from app.api.chat import _verlauf
    from app.db import user_client
    from app.rag.answer import build_messages
    from app.rag.llm import get_embeddings
    from app.rag.retrieval import search_chunks

    nutzer = user_client(settings, alice.token)
    verlauf = _verlauf(nutzer, alice_notebook, settings.history_turns)
    treffer = search_chunks(
        client=nutzer,
        settings=settings,
        notebook_id=alice_notebook,
        query_embedding=get_embeddings(settings).embed_query("Und wie war der Preis noch einmal?"),
        top_k=settings.retrieval_top_k,
        min_similarity=abgesenkte_schwelle,
    )
    nachrichten = build_messages("Und wie war der Preis noch einmal?", tuple(treffer), verlauf)
    historientext = " ".join(str(n.content) for n in nachrichten[1:-1])
    quellentext = " ".join(t.content for t in treffer)
    alt_in_historie = EVAL_PREIS_ALT in historientext
    alt_in_quellen = EVAL_PREIS_ALT in quellentext

    _sagen(f"\n### d) Neuindexierung: {name} — {erwartung}\n")
    _sagen(f"* Antwort vor der Neuindexierung: `{vorher['text'].strip()}`")
    _sagen(f"* Antwort danach: `{nachher['text'].strip()}` (Code `{nachher.get('code')}`)")
    _sagen(
        f"* Zitatzeilen: {len(zitate)}, davon mit gueltiger `chunk_id`: "
        f"{len(chunk_ids_nachher)}"
    )
    _sagen(
        f"* `chunk_id` vor der Neuindexierung noch vorhanden: "
        f"{'ja' if chunk_ids_vorher & chunk_ids_nachher else 'nein'}"
    )
    _sagen(
        f"* Schnappschuss (Datei, Seite, Zitat) vollstaendig: "
        f"{'ja' if schnappschuss_vollstaendig else 'NEIN'}"
    )
    _sagen(f"* Alter Preis `{EVAL_PREIS_ALT}` in der neuen Antwort: "
           f"{'ja' if EVAL_PREIS_ALT in nachher['text'] else 'nein'}")
    if ersatz == "folgefrage_eval_geaendert.pdf":
        _sagen(f"* Neuer Preis `{EVAL_PREIS_NEU}` in der neuen Antwort: "
               f"{'ja' if EVAL_PREIS_NEU in nachher['text'] else 'nein'}")
    _sagen(
        f"* **Alter Preis `{EVAL_PREIS_ALT}` im Generierungsprompt, als Historie: "
        f"{'JA' if alt_in_historie else 'nein'}**"
    )
    _sagen(
        f"* Alter Preis `{EVAL_PREIS_ALT}` in den uebergebenen Textstellen: "
        f"{'ja' if alt_in_quellen else 'nein'}"
    )
    if alt_in_historie and not alt_in_quellen:
        _sagen(
            "* → Die Angabe liegt dem Modell vor, steht aber **in keiner "
            "aktuellen Quelle mehr**. Genau der untersuchte Fall."
        )

    # Die eine Zusicherung, die diese Messung mitnimmt: Der historische Beleg
    # darf nicht verlorengehen. Das ist ausdruecklich so entworfen (Migration
    # `citation_snapshot`), und waere es verletzt, zeigte der Verlauf ins Leere.
    assert schnappschuss_vollstaendig, "der historische Zitat-Schnappschuss ging verloren"
