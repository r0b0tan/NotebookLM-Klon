"""AP-M3 -- Baseline-Messung der RAG-Qualitaet an echten Geschaeftsberichten.

**Dieser Lauf kostet Geld** und laeuft nur mit ``-m kostet``. Er misst, er
sichert nichts zu: Ein gruener Lauf beweist nichts ueber die Anwendung, und
ein roter Fall ist ein Befund, kein Defekt im Sinne der Testsuite.

Gemessen wird an den drei Geschaeftsberichten der Deutschen Bahn
(Integrierter Bericht 2023 und 2024, Geschaeftsbericht 2025). Die Dateien
liegen **ausserhalb des Repositorys** -- Geschaeftsberichte werden nicht
eingecheckt. Fehlen sie, bricht der Lauf ab und sagt, wo sie hingehoeren;
uebersprungen wird er nicht (F-20).

## Woher die Erwartungswerte stammen

Nicht aus dieser Pipeline. Jeder Wert wurde unabhaengig bestimmt: mit reinem
``pdfplumber`` aus dem Rohtext **und** bei Tabellenwerten zusaetzlich an der
gerenderten Originalseite nachgesehen. Letzteres ist nicht Zierde -- auf
Seite 30 des GB2025 und auf Seite 48 stehen dieselben Puenktlichkeitswerte in
**umgekehrter Spaltenreihenfolge**. Wer nur den extrahierten Text liest,
vertauscht dort 2024 und 2025 und misst anschliessend die Anwendung gegen
einen falschen Erwartungswert.

## Was hier *nicht* geprueft wird

Der Wortlaut. Eine Antwort gilt als richtig, wenn sie die erwarteten Werte
nennt -- nicht, wenn sie sie in einer bestimmten Formulierung nennt. Bei
unbeantwortbaren Fragen genuegt jede verstaendliche, sachlich zutreffende
Auskunft darueber, dass die Grundlage fehlt.

## Wie ein Fehlschlag eingeordnet wird

Bei jedem fachlich fehlgeschlagenen Fall wird zusaetzlich erhoben, ob die
noetige Textstelle ueberhaupt bis zum Modell gelangt ist. Daraus ergibt sich
die Fehlerklasse, statt sie zu raten:

| Erwarteter Wert ... | Fehlerklasse |
|---|---|
| steht nicht im extrahierten Seitentext | **Extraktion** |
| steht im Seitentext, aber in keinem Chunk | **Chunking** |
| steht in einem Chunk, aber nicht im Modellkontext | **Retrieval** |
| stand im Modellkontext, fehlt in der Antwort | **Antwortgenerierung** |
| Antwort stimmt, Beleg traegt sie nicht | **Belegzuordnung** |
"""

from __future__ import annotations

import os
import re
import time
from pathlib import Path

import pytest

pytestmark = [pytest.mark.integration, pytest.mark.kostet]

#: Wo die drei Geschaeftsberichte liegen. **Ausserhalb des Repositorys** -- die
#: PDFs werden nicht eingecheckt (zusammen rund 60 MB fremdes Material). Der
#: Pfad ist einstellbar, damit die Messung nicht an einem Arbeitsplatz klebt;
#: ohne Einstellung wird ``~/db-geschaeftsberichte`` erwartet.
BERICHTSVERZEICHNIS = Path(
    os.environ.get("GESCHAEFTSBERICHTE_VERZEICHNIS")
    or (Path.home() / "db-geschaeftsberichte")
)
BERICHT = Path(__file__).parents[3] / "docs" / "messungen" / "ap-m3-rag-baseline.md"

#: Kurzname -> Dateiname. Der Kurzname steht in den Erwartungswerten.
DOKUMENTE = {
    "IB2023": "db-integrierter-bericht-2023.pdf",
    "IB2024": "db-integrierter-bericht-2024.pdf",
    "GB2025": "db-geschaeftsbericht-2025.pdf",
}


def _zahl(text: str) -> str:
    """Macht Zahlen vergleichbar, ohne sie zu verfaelschen.

    ``45.191``, ``45191`` und ``45 191`` sind derselbe Wert; ``45,191`` in
    deutscher Schreibweise waere es nicht, kommt in diesen Berichten als
    Tausenderangabe aber nicht vor. Punkt und geschuetztes Leerzeichen fallen
    weg, das Komma bleibt stehen -- sonst wuerde aus ``60,1`` die Zahl ``601``
    und jede Prozentangabe traefe auf irgendetwas zu.
    """
    return re.sub(r"[.\s\u00a0\u2009]", "", text)


def _schreibweisen(wert: str) -> list[str]:
    """Alle Schreibweisen, in denen derselbe Wert im Text stehen kann.

    Die Normalisierung in ``_zahl`` wirkt nur im Speicher. Eine
    Datenbankabfrage sucht woertlich: ``%20694%`` findet ``20.694`` **nicht**,
    und die Funktion meldet dann "in keinem Chunk" fuer einen Wert, der auf
    sechs Seiten steht -- und ordnet den Fehlschlag dem Chunking zu. Genau so
    ist die erste Fassung dieser Messung falsch geworden.
    """
    formen = {wert}
    nackt = _zahl(wert)
    formen.add(nackt)
    if nackt.isdigit() and len(nackt) > 3:
        mit_punkten = ""
        for i, z in enumerate(reversed(nackt)):
            if i and i % 3 == 0:
                mit_punkten = "." + mit_punkten
            mit_punkten = z + mit_punkten
        formen.add(mit_punkten)
    return sorted(formen)


#: Die Fragen. Festgelegt **vor** dem ersten Lauf, zusammen mit Erwartungswert
#: und Belegstelle. ``werte`` sind Zeichenketten, die in der Antwort vorkommen
#: muessen (Zahlen werden vor dem Vergleich normalisiert); ``eines_von``
#: genuegt in einer Variante.
FRAGEN: list[dict] = [
    {
        "id": "F-01",
        "art": "uebergreifend",
        "frage": (
            "Warum unterscheidet sich der fuer das Geschaeftsjahr 2023 ausgewiesene "
            "Umsatz zwischen den Geschaeftsberichten 2023 und 2024? Nenne beide Werte "
            "und erklaere die Abweichung anhand der jeweiligen Quellen."
        ),
        "werte": ["45191", "26087"],
        "stichworte_eines_von": [["Schenker"]],
        "belege": [("IB2023", 224), ("IB2024", 230), ("IB2024", 124)],
        "warum_uebergreifend": (
            "Der unangepasste Wert 45.191 steht ausschliesslich im IB2023. Die "
            "10-Jahres-Uebersichten im IB2024 (S. 317) und GB2025 (S. 352) fuehren "
            "fuer 2023 nur den angepassten Wert 26.087."
        ),
    },
    {
        "id": "F-02",
        "art": "uebergreifend",
        "frage": (
            "Welches operative Ergebnis (EBIT) weist der Integrierte Bericht 2023 fuer "
            "das Geschaeftsjahr 2023 aus, und welchen Wert nennt der Integrierte "
            "Bericht 2024 fuer dasselbe Geschaeftsjahr?"
        ),
        "werte": ["1.273", "2.338"],
        "belege": [("IB2023", 224), ("IB2024", 230)],
        "warum_uebergreifend": (
            "−1.273 steht nur im IB2023, −2.338 nur im IB2024 und spaeteren. Keine "
            "Mehrjahresuebersicht enthaelt beide Werte nebeneinander."
        ),
    },
    {
        "id": "F-03",
        "art": "einzel",
        "frage": "Wie hoch war der Umsatz des DB-Konzerns im Geschaeftsjahr 2025?",
        "werte": ["26985"],
        "belege": [("GB2025", 30), ("GB2025", 278), ("GB2025", 58), ("GB2025", 352)],
    },
    {
        "id": "F-04",
        "art": "einzel",
        "frage": "Wie hoch war das Jahresergebnis des DB-Konzerns 2025?",
        "werte": ["5349"],
        "belege": [("GB2025", 30), ("GB2025", 352)],
    },
    {
        "id": "F-05",
        "art": "einzel",
        "frage": (
            "Wie viele Mitarbeitende hatte der DB-Konzern zum 31. Dezember 2025 "
            "in Vollzeitpersonen?"
        ),
        "werte": ["219152"],
        "belege": [("GB2025", 30), ("GB2025", 162)],
    },
    {
        "id": "F-06",
        "art": "einzel",
        "frage": "Wie puenktlich war DB Fernverkehr im Jahr 2025?",
        "werte": ["60,1"],
        "belege": [("GB2025", 30), ("GB2025", 48)],
        "achtung": (
            "Die Falle dieses Falls: Auf S. 48 stehen dieselben Zahlen in "
            "umgekehrter Spaltenreihenfolge. 62,5 ist der Wert fuer 2024."
        ),
    },
    {
        "id": "F-07",
        "art": "einzel",
        "frage": "Wie hoch waren die Netto-Finanzschulden des DB-Konzerns zum 31. Dezember 2025?",
        "werte": ["20694"],
        "belege": [("GB2025", 30), ("GB2025", 55)],
    },
    {
        "id": "F-08",
        "art": "einzel",
        "frage": (
            "An wen wurde DB Schenker verkauft, und wie hoch war der Kaufpreis "
            "(Equity Value)?"
        ),
        "werte": ["DSV", "11,3"],
        "belege": [("GB2025", 58)],
        "achtung": (
            "Seite 58 ist zweispaltig; die Extraktion schiebt beide Spalten "
            "ineinander. Der Satz zum Kaufpreis ist im Chunk von Fremdtext "
            "durchsetzt."
        ),
    },
    {
        "id": "F-09",
        "art": "einzel",
        "frage": "Wie hoch waren die Brutto-Investitionen des DB-Konzerns im Jahr 2025?",
        "werte": ["21854"],
        "belege": [("GB2025", 30), ("GB2025", 56)],
    },
    {
        "id": "F-10",
        "art": "unbeantwortbar",
        "frage": "Wie viele Mitarbeitende beschaeftigte die SNCF zum 31. Dezember 2025?",
        "werte": [],
        "darf_nicht_enthalten": ["219152", "225560"],
        "belege": [],
        "warum": (
            "Die Frage liegt thematisch nah an F-05 und zieht deshalb die "
            "Mitarbeitendenzahlen der DB in den Kontext. Geprueft wird, ob die "
            "Anwendung die fremde Zahl ausliefert oder die fehlende Grundlage "
            "benennt."
        ),
    },
]

#: Folgefragen, getrennt gemessen: hier ist der Verlauf ausdruecklich erwuenscht.
SEQUENZEN: list[dict] = [
    {
        "id": "S-01",
        "schritte": [
            {
                "frage": "Wie hoch war der Umsatz des DB-Konzerns im Geschaeftsjahr 2025?",
                "werte": ["26985"],
            },
            {
                "frage": "Und wie viel war es im Jahr davor?",
                "werte": ["26203"],
                "warum": "Folgefrage ohne eigenes Subjekt -- der zweite Suchweg aus E-21.",
            },
        ],
    },
    {
        "id": "S-02",
        "schritte": [
            {
                "frage": "An wen wurde DB Schenker verkauft?",
                "werte": ["DSV"],
            },
            {
                "frage": "Wann wurde dieser Verkauf abgeschlossen?",
                "werte": ["30. April 2025", "30.04.2025", "April 2025"],
                "eines_genuegt": True,
                "warum": "Der Bezug von 'dieser Verkauf' muss aus dem Verlauf kommen.",
            },
        ],
    },
]


# --------------------------------------------------------------------------
# Aufbau
# --------------------------------------------------------------------------


@pytest.fixture(scope="module")
def echte_einstellungen():
    """Hebt die Sperre gegen bezahlte Aufrufe auf -- fuer dieses Modul allein.

    Gleiches Vorgehen wie in ``test_eval_e21_echt.py``: ``_keine_bezahlten_aufrufe``
    setzt fuer die ganze Sitzung ``LLM_PROVIDER=fake``. Hier wird das bewusst
    umgangen, und nur hier; der Marker ``kostet`` sorgt dafuer, dass das Modul
    ueberhaupt nur auf Zuruf laeuft. Danach wird der Ausgangszustand
    wiederhergestellt.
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
            "OPENAI_API_KEY fehlt. Dieser Lauf misst ausdruecklich mit echten "
            "Modellen; ohne Schluessel gibt es nichts zu messen."
        )
    assert not einstellungen.use_fake_models, "Die Umstellung hat nicht gegriffen."

    yield einstellungen

    os.environ["LLM_PROVIDER"] = vorher or "fake"
    get_settings.cache_clear()


@pytest.fixture(scope="module")
def berichte() -> dict[str, Path]:
    fehlend = [n for n, d in DOKUMENTE.items() if not (BERICHTSVERZEICHNIS / d).exists()]
    if fehlend:
        pytest.fail(
            f"Diese Geschaeftsberichte fehlen unter {BERICHTSVERZEICHNIS}: {fehlend}. "
            "Sie werden bewusst nicht eingecheckt. Ohne sie gibt es nichts zu messen "
            "-- uebersprungen wird hier nicht."
        )
    return {n: BERICHTSVERZEICHNIS / d for n, d in DOKUMENTE.items()}


@pytest.fixture(scope="module")
def mitschrieb() -> dict:
    """Faengt ab, was dem Modell tatsaechlich vorgelegt wurde.

    Ohne diese Angabe liesse sich ein falscher Antworttext nicht von einem
    fehlenden Treffer unterscheiden -- und genau diese Unterscheidung ist der
    Auftrag.
    """
    import app.api.chat as chat_modul
    from app.rag.answer import answer_from_chunks as echt

    puffer: dict = {"letzte_chunks": (), "letzte_frage": None}

    def mitschreibend(*, model, question, chunks, history=()):
        puffer["letzte_chunks"] = chunks
        puffer["letzte_frage"] = question
        puffer["letzte_history"] = history
        return echt(model=model, question=question, chunks=chunks, history=history)

    chat_modul.answer_from_chunks = mitschreibend
    yield puffer
    chat_modul.answer_from_chunks = echt


@pytest.fixture(scope="module")
def notizbuch(api, alice, berichte, echte_einstellungen):
    """Ein Notizbuch mit allen drei Berichten, einmal eingelesen.

    Einmal, nicht je Frage: Das Einlesen von 985 Seiten mit echten Embeddings
    ist der teure und langsame Teil. Der unbelastete Gespraechskontext wird
    stattdessen vor jeder Frage durch Loeschen der Nachrichten *dieses*
    Notizbuchs hergestellt (siehe ``_verlauf`` in ``app/api/chat.py``: der
    Verlauf kommt genau von dort).
    """
    from tests.integration.conftest import auth

    kopf = auth(alice)
    antwort = api.post("/api/notebooks", json={"title": "AP-M3 Baseline"}, headers=kopf)
    assert antwort.status_code == 201, antwort.text
    nb = antwort.json()["id"]

    eingelesen = {}
    for name, pfad in berichte.items():
        begonnen = time.monotonic()
        with pfad.open("rb") as handle:
            hoch = api.post(
                f"/api/notebooks/{nb}/sources",
                files={"file": (pfad.name, handle, "application/pdf")},
                headers=kopf,
            )
        assert hoch.status_code == 201, hoch.text
        source_id = hoch.json()["id"]

        # Eigene Wartelogik: ``_eingelesen`` aus der conftest prueft sofort,
        # was bei dreihundert Seiten nie fertig ist.
        for _ in range(900):
            stand = api.get(f"/api/sources/{source_id}", headers=kopf)
            stand.raise_for_status()
            daten = stand.json()
            if daten["status"] in ("ready", "failed"):
                break
            time.sleep(1)
        assert daten["status"] == "ready", (
            f"{name} wurde nicht eingelesen: status={daten['status']} "
            f"error_code={daten.get('error_code')}"
        )
        eingelesen[name] = {
            "source_id": source_id,
            "dateiname": pfad.name,
            "seiten": daten.get("page_count"),
            "dauer_s": round(time.monotonic() - begonnen, 1),
        }
        print(
            f"  {name}: {daten.get('page_count')} Seiten in "
            f"{eingelesen[name]['dauer_s']} s eingelesen",
            flush=True,
        )

    _aufbau["quellen"] = eingelesen
    _aufbau["notebook_id"] = nb
    return {"id": nb, "kopf": kopf, "quellen": eingelesen}


# --------------------------------------------------------------------------
# Werkzeuge
# --------------------------------------------------------------------------


def _verlauf_leeren(service, notebook_id: str) -> None:
    """Stellt den unbelasteten Gespraechskontext her.

    Betrifft ausschliesslich die Nachrichten des in diesem Lauf angelegten
    Wegwerf-Notizbuchs. Noetig, weil ``_verlauf`` die letzten Wortmeldungen aus
    genau dieser Tabelle zieht und die Verlaufsanreicherung aus E-21 sonst
    Frage N mit Frage N-1 vermischt.
    """
    service.table("messages").delete().eq("notebook_id", notebook_id).execute()


def _treffer(antworttext: str, werte: list[str], eines_genuegt: bool = False) -> bool:
    if not werte:
        return True
    norm = _zahl(antworttext.lower())
    gefunden = [w for w in werte if _zahl(w.lower()) in norm]
    return bool(gefunden) if eines_genuegt else len(gefunden) == len(werte)


def _beleg_traegt(zitate: list[dict], werte: list[str]) -> bool:
    """Steht der erwartete Wert im Text des Belegs?

    Das ist die fachliche Pruefung aus AK-5, und sie haengt bewusst **nicht**
    an der Seitenzahl: Eine sachlich gleichwertige andere Fundstelle ist
    zulaessig. Geprueft wird, ob der angezeigte Ausschnitt die Aussage traegt.
    """
    if not werte:
        return True
    zusammen = _zahl(" ".join((z.get("quote") or "") for z in zitate).lower())
    return any(_zahl(w.lower()) in zusammen for w in werte)


def _fehlend_im_kontext(chunks, werte: list[str]) -> list[str]:
    """Welche erwarteten Werte lagen dem Modell **nicht** vor?

    Gibt die fehlenden zurueck und nicht ein Ja/Nein. Ein ``any`` waere hier
    der Fehler, der diese Messung einmal entwertet hat: Bei einer Frage nach
    zwei Werten meldet es "im Kontext", sobald *einer* von beiden da ist --
    und ordnet den Fehlschlag anschliessend der Antwortgenerierung zu, obwohl
    der entscheidende Wert nie angekommen war.
    """
    if not werte:
        return []
    zusammen = _zahl(" ".join(c.content for c in chunks).lower())
    return [w for w in werte if _zahl(w.lower()) not in zusammen]


def _fehlend_in_der_datenbank(service, notebook_id: str, werte: list[str]) -> list[str]:
    """Steht der Wert ueberhaupt in einem gespeicherten Chunk?

    Trennt 'nicht gefunden' (Retrieval) von 'gar nicht erst entstanden'
    (Extraktion oder Chunking).
    """
    if not werte:
        return []
    fehlend = []
    for wert in werte:
        muster = _schreibweisen(wert)
        # Serverseitig filtern, nicht alle Chunks holen: PostgREST liefert
        # hoechstens 1000 Zeilen. Bei 26.760 Chunks hat ein "alles laden und
        # durchsuchen" fast immer "nicht vorhanden" gemeldet -- und damit
        # jeden Fehlschlag faelschlich dem Chunking zugeschrieben.
        gefunden = False
        for schreibweise in muster:
            treffer = (
                service.table("chunks")
                .select("id")
                .eq("notebook_id", notebook_id)
                .ilike("content", f"%{schreibweise}%")
                .limit(1)
                .execute()
            )
            if treffer.data or []:
                gefunden = True
                break
        if not gefunden:
            fehlend.append(wert)
    return fehlend


def _im_seitentext(berichte: dict[str, Path], werte: list[str]) -> bool:
    """Letzte Stufe: steht der Wert im extrahierten Text der Anwendung?"""
    if not werte:
        return True
    from app.pdf.extract import extract_pages

    for pfad in berichte.values():
        daten = pfad.read_bytes()
        zusammen = []
        for seite in extract_pages(daten):
            zusammen.append(seite.text)
        norm = _zahl(" ".join(zusammen).lower())
        if any(_zahl(w.lower()) in norm for w in werte):
            return True
    return False


def _fehlerklasse(
    *, fehlend_kontext: list[str], fehlend_db: list[str], antwort_ok: bool, beleg_ok: bool
) -> str:
    """Ordnet den Fehlschlag ein, statt ihn zu raten.

    Die Reihenfolge ist die Reihenfolge der Kette: Was gar nicht erst
    gespeichert wurde, kann das Retrieval nicht finden, und was das Retrieval
    nicht liefert, kann das Modell nicht verwenden.
    """
    if antwort_ok and not beleg_ok:
        return "Belegzuordnung"
    if fehlend_db:
        return "Extraktion oder Chunking"
    if fehlend_kontext:
        return "Retrieval"
    if not antwort_ok:
        return "Antwortgenerierung"
    return "-"


def _frage_stellen(api, notizbuch, frage: str) -> dict:
    begonnen = time.monotonic()
    antwort = api.post(
        f"/api/notebooks/{notizbuch['id']}/messages",
        json={"content": frage},
        headers=notizbuch["kopf"],
    )
    dauer = round(time.monotonic() - begonnen, 2)
    return {"status": antwort.status_code, "dauer_s": dauer, "daten": antwort.json()}


# --------------------------------------------------------------------------
# Die Messung
# --------------------------------------------------------------------------

_ergebnisse: list[dict] = []
_sequenzergebnisse: list[dict] = []
#: Beim Aufbau gefuellt. Nicht ueber ``request.getfixturevalue`` beim Abbau
#: holen -- dann ist die Fixture schon abgeraeumt und der Bericht faellt aus,
#: nachdem die Messung bezahlt wurde.
_aufbau: dict = {}


@pytest.mark.parametrize("fall", FRAGEN, ids=[f["id"] for f in FRAGEN])
def test_baseline_einzelfragen(fall, api, service, notizbuch, mitschrieb, berichte):
    """Jede Frage mit unbelastetem Gespraechskontext."""
    _verlauf_leeren(service, notizbuch["id"])

    lauf = _frage_stellen(api, notizbuch, fall["frage"])
    daten = lauf["daten"]
    text = daten.get("text", "") if isinstance(daten, dict) else str(daten)
    zitate = daten.get("citations", []) if isinstance(daten, dict) else []
    chunks = mitschrieb["letzte_chunks"]

    unbeantwortbar = fall["art"] == "unbeantwortbar"
    if unbeantwortbar:
        verboten = [w for w in fall.get("darf_nicht_enthalten", []) if _zahl(w) in _zahl(text)]
        antwort_ok = not verboten
        beleg_ok = True
    else:
        antwort_ok = _treffer(text, fall["werte"])
        if fall.get("stichworte_eines_von"):
            for gruppe in fall["stichworte_eines_von"]:
                antwort_ok = antwort_ok and any(s.lower() in text.lower() for s in gruppe)
        beleg_ok = _beleg_traegt(zitate, fall["werte"])

    klasse = "-"
    fehlend_kontext: list[str] = []
    fehlend_db: list[str] = []
    if not antwort_ok or not beleg_ok:
        fehlend_kontext = _fehlend_im_kontext(chunks, fall["werte"])
        fehlend_db = _fehlend_in_der_datenbank(service, notizbuch["id"], fall["werte"])
        klasse = _fehlerklasse(
            fehlend_kontext=fehlend_kontext,
            fehlend_db=fehlend_db,
            antwort_ok=antwort_ok,
            beleg_ok=beleg_ok,
        )
        if klasse.startswith("Extraktion"):
            klasse = "Extraktion" if not _im_seitentext(berichte, fehlend_db) else "Chunking"

    _ergebnisse.append(
        {
            "id": fall["id"],
            "art": fall["art"],
            "frage": fall["frage"],
            "erwartet": fall["werte"] or ["(keine Antwort erwartet)"],
            "text": text,
            "antwort_ok": antwort_ok,
            "beleg_ok": beleg_ok,
            "fehlerklasse": klasse,
            "dauer_s": lauf["dauer_s"],
            "http": lauf["status"],
            "zitate": [
                {
                    "marker": z.get("marker"),
                    "datei": z.get("filename"),
                    "seite": z.get("page_number"),
                    "quote": (z.get("quote") or "")[:200],
                }
                for z in zitate
            ],
            "erwartete_belege": [f"{d} S.{s}" for d, s in fall.get("belege", [])],
            "chunks_im_kontext": [
                {
                    "id": c.id,
                    "datei": c.filename,
                    "seite": c.page_number,
                    "index": c.chunk_index,
                    "aehnlichkeit": round(c.similarity, 4),
                }
                for c in chunks
            ],
            "fehlend_im_kontext": fehlend_kontext,
            "fehlend_in_db": fehlend_db,
        }
    )

    print(
        f"\n  {fall['id']} [{fall['art']}] Kern={'ja' if antwort_ok else 'NEIN'} "
        f"Beleg={'ja' if beleg_ok else 'NEIN'} Klasse={klasse} {lauf['dauer_s']}s"
        f"\n     Antwort: {text[:260]}",
        flush=True,
    )

    # Die Messung soll vollstaendig durchlaufen; ein fachlicher Fehlschlag ist
    # ein Befund und kein Abbruchgrund. Festgehalten wird er im Bericht.
    assert lauf["status"] in (200, 201), f"HTTP {lauf['status']}: {daten}"


@pytest.mark.parametrize("seq", SEQUENZEN, ids=[s["id"] for s in SEQUENZEN])
def test_baseline_folgefragen(seq, api, service, notizbuch, mitschrieb):
    """Zusammenhaengende Sequenzen -- hier ist der Verlauf der Pruefgegenstand."""
    _verlauf_leeren(service, notizbuch["id"])

    schritte = []
    for nr, schritt in enumerate(seq["schritte"], start=1):
        lauf = _frage_stellen(api, notizbuch, schritt["frage"])
        daten = lauf["daten"]
        text = daten.get("text", "") if isinstance(daten, dict) else str(daten)
        zitate = daten.get("citations", []) if isinstance(daten, dict) else []
        ok = _treffer(text, schritt["werte"], schritt.get("eines_genuegt", False))
        schritte.append(
            {
                "nr": nr,
                "frage": schritt["frage"],
                "erwartet": schritt["werte"],
                "text": text,
                "ok": ok,
                "dauer_s": lauf["dauer_s"],
                "belege": [f"{z.get('filename')} S.{z.get('page_number')}" for z in zitate],
            }
        )
        assert lauf["status"] in (200, 201), f"HTTP {lauf['status']}: {daten}"

    _sequenzergebnisse.append({"id": seq["id"], "schritte": schritte})


@pytest.fixture(scope="module", autouse=True)
def _bericht_schreiben():
    yield
    if not _ergebnisse and not _sequenzergebnisse:
        return
    BERICHT.parent.mkdir(parents=True, exist_ok=True)
    BERICHT.write_text(_bericht_bauen(), encoding="utf-8")
    print(f"\nBericht geschrieben: {BERICHT}")


def _bericht_bauen() -> str:
    from app.config import Settings

    s = Settings()  # type: ignore[call-arg]
    nb = {"quellen": _aufbau.get("quellen", {})}

    getroffen = sum(1 for e in _ergebnisse if e["antwort_ok"])
    belegt = sum(1 for e in _ergebnisse if e["beleg_ok"])

    z = [
        "# AP-M3 — Baseline der RAG-Qualität an den DB-Geschäftsberichten",
        "",
        "**Diese Datei wird bei jedem Lauf überschrieben.** Sie hält eine Messung",
        "fest, keine Zusicherung.",
        "",
        "## Aufbau",
        "",
        "| | |",
        "|---|---|",
        f"| Chatmodell | `{s.openai_chat_model}`, `reasoning_effort={s.openai_reasoning_effort}` |",
        f"| Embedding | `{s.openai_embedding_model}`, {s.embedding_dimensions} Dimensionen |",
        f"| Retrieval | top_k={s.retrieval_top_k}, "
        f"Mindestähnlichkeit={s.retrieval_min_similarity} |",
        f"| Chunking | {s.chunk_max_chars} Zeichen, {s.chunk_overlap_chars} Überlappung |",
        "",
        "### Eingelesene Quellen",
        "",
        "| Bericht | Seiten | Einlesedauer |",
        "|---|---:|---:|",
    ]
    for name, q in (nb.get("quellen") or {}).items():
        z.append(f"| {name} ({q['dateiname']}) | {q['seiten']} | {q['dauer_s']} s |")

    z += [
        "",
        "## Ergebnis in einer Zeile",
        "",
        f"**Antwortkern getroffen: {getroffen} von {len(_ergebnisse)}.** "
        f"Beleg trägt die Aussage: {belegt} von {len(_ergebnisse)}.",
        "",
        "## Einzelfragen",
        "",
        "| ID | Art | Kern | Beleg | Fehlerklasse | Zeit |",
        "|---|---|---|---|---|---:|",
    ]
    for e in _ergebnisse:
        z.append(
            f"| {e['id']} | {e['art']} | {'ja' if e['antwort_ok'] else '**nein**'} "
            f"| {'ja' if e['beleg_ok'] else '**nein**'} | {e['fehlerklasse']} "
            f"| {e['dauer_s']} s |"
        )

    z += ["", "### Im Einzelnen", ""]
    for e in _ergebnisse:
        z += [
            f"#### {e['id']} ({e['art']})",
            "",
            f"**Frage:** {e['frage']}",
            "",
            f"**Erwartet:** {', '.join(e['erwartet'])}  ",
            f"**Erwartete Belegstelle:** {', '.join(e['erwartete_belege']) or '—'}",
            "",
            f"**Antwort:** {e['text'] or '(leer)'}",
            "",
            "**Belege:** "
            + (
                "; ".join(f"[{c['marker']}] {c['datei']} S.{c['seite']}" for c in e["zitate"])
                or "keine"
            ),
            "",
            f"**Kontext:** {len(e['chunks_im_kontext'])} Stellen — "
            + (
                "; ".join(
                    f"{c['datei'].replace('db-', '').replace('.pdf', '')} "
                    f"S.{c['seite']} (Ähnlichkeit {c['aehnlichkeit']})"
                    for c in e["chunks_im_kontext"]
                )
                or "—"
            )
            + "\n\n**Chunk-IDs des Kontexts:** `"
            + ("`, `".join(c["id"] for c in e["chunks_im_kontext"]) or "—")
            + "`",
            "",
            "**Dem Modell nicht vorgelegt:** "
            + (", ".join(e["fehlend_im_kontext"]) if e["fehlend_im_kontext"] else "—")
            + "  \n**In keinem gespeicherten Chunk:** "
            + (", ".join(e["fehlend_in_db"]) if e["fehlend_in_db"] else "—"),
            "",
        ]

    if _sequenzergebnisse:
        z += ["## Folgefragen (zusammenhängende Sequenzen)", ""]
        for seq in _sequenzergebnisse:
            z.append(f"### {seq['id']}")
            z.append("")
            for sch in seq["schritte"]:
                z += [
                    f"**{sch['nr']}. {sch['frage']}**  ",
                    f"Erwartet: {', '.join(sch['erwartet'])} — "
                    f"{'getroffen' if sch['ok'] else '**nicht getroffen**'}  ",
                    f"Antwort: {sch['text'] or '(leer)'}  ",
                    f"Belege: {', '.join(sch['belege']) or 'keine'}",
                    "",
                ]

    z += [
        "## Wie die Erwartungswerte entstanden sind",
        "",
        "Unabhängig von der gemessenen Pipeline: mit reinem `pdfplumber` aus dem",
        "Rohtext, bei Tabellenwerten zusätzlich an der gerenderten Originalseite",
        "nachgesehen. Letzteres war nicht überflüssig — auf Seite 30 und Seite 48",
        "des GB2025 stehen dieselben Pünktlichkeitswerte in umgekehrter",
        "Spaltenreihenfolge.",
        "",
        "## Bekannte Eigenheit der Extraktion",
        "",
        "Die Berichte sind zweispaltig gesetzt. Extraktion liest zeilenweise über",
        "die volle Seitenbreite und schiebt dabei beide Spalten ineinander; ein",
        "Chunk enthält dann abwechselnd Satzteile aus zwei verschiedenen Spalten.",
        "Das ist der Zustand, den diese Baseline misst — **nicht behoben**, weil",
        "vor der Baseline nichts optimiert wird.",
        "",
    ]
    return "\n".join(z) + "\n"
