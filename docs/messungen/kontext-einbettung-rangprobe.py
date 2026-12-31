"""Rangprobe zur Kontext-Einbettung -- gehoert zu ``kontext-einbettung.md``.

Misst, ob Tabellenzeilen besser gefunden werden, wenn vor dem **Einbetten**
Dateiname und Seitenkopf vor dem Text stehen. Der gespeicherte Inhalt bliebe
dabei woertlich, Offsets und Markierungen waeren nicht beruehrt. Gemessen werden
nur Raenge, kein Chatmodell, und nichts wird in die Datenbank geschrieben.

**Mit ``--kostet`` wird bezahlt** (rund 2 Mio. Token Einbettung). Ohne den
Schalter zaehlt das Skript nur und zeigt Beispiele. Fertige Vektoren liegen im
Arbeitsverzeichnis und werden wiederverwendet.

Vorher den Bestand samt Vektoren aus der lokalen Instanz ziehen::

    docker exec supabase_db_NotebookLM-Klon psql -U postgres -d postgres -Atc \
      "select json_build_object('datei', s.filename, 'seite', c.page_number,
         'index', c.chunk_index, 'start', c.char_start, 'content', c.content,
         'vektor', c.embedding::text)
       from chunks c join sources s on s.id = c.source_id
       where c.notebook_id = '<notizbuch>'
       order by s.filename, c.chunk_index" > bestand.jsonl

Dann im Projektverzeichnis, mit geladener ``.env``::

    LLM_PROVIDER=openai ./.venv/bin/python -I \
      docs/messungen/kontext-einbettung-rangprobe.py bestand.jsonl <verzeichnis> --kostet
"""
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "backend"))

BUDGET = 8
KOPF_ZEICHEN = 150
WIEDERKEHR = 0.10  # Zeilen auf mehr als jeder zehnten Seite sind Navigation
STAPEL = 100

IB23, IB24, GB25 = "bericht-2023", "bericht-2024", "geschaeftsbericht-2025"

# Kennung -> (Dokument, Wert, Beschriftung). Eine Stelle traegt den Wert nur, wenn
# alle drei passen: "60,1" steht auch neben einem Aktienkurs.
WERTE = {
    "F-01 45.191": (IB23, "45.191", "Umsatz"),
    "F-01 26.087": (IB24, "26.087", "Umsatz"),
    "F-02 1.273": (IB23, "1.273", r"Operatives Ergebnis \(EBIT\)"),
    "F-02 2.338": (IB24, "2.338", r"Operatives Ergebnis \(EBIT\)"),
    "F-03 26.985": (GB25, "26.985", "Umsatz"),
    "F-04 5.349": (GB25, "5.349", "Jahresergebnis"),
    "F-05 219.152": (GB25, "219.152", "VZP|Vollzeitpersonen|Mitarbeitende"),
    "F-06 60,1": (GB25, "60,1", "Pünktlichkeit"),
    "F-07 20.694": (GB25, "20.694", "Netto-Finanzschulden"),
    "F-08 11,3": (GB25, "11,3", "Equity Value|Kaufpreis"),
    "F-09 21.854": (GB25, "21.854", "Brutto-Investitionen"),
}
OFFEN = ("F-01 45.191", "F-04 5.349", "F-05 219.152", "F-07 20.694")
# Traegt die Veraenderung zum Vorjahr statt des Jahresergebnisses. Mit zwoelf
# Textstellen nannte das Modell diese Zahl in zehn von zehn Antworten (QA-23).
IRREFUEHREND = re.compile(r"Jahresergebnis \(Ergebnis nach Ertragsteuern; \+\s?6\.113")

# Zuerst der Wortlaut aus AP-M3, dann vier Umformulierungen. Alle standen vor dem
# ersten Lauf fest.
FRAGEN = {
    "F-01": [
        "Warum unterscheidet sich der fuer das Geschaeftsjahr 2023 ausgewiesene "
        "Umsatz zwischen den Geschaeftsberichten 2023 und 2024? Nenne beide Werte "
        "und erklaere die Abweichung anhand der jeweiligen Quellen.",
        "Warum unterscheidet sich der für das Geschäftsjahr 2023 ausgewiesene "
        "Umsatz zwischen den Geschäftsberichten 2023 und 2024? Nenne beide Werte "
        "und erkläre die Abweichung anhand der jeweiligen Quellen.",
        "Der Umsatz für 2023 ist im Bericht 2023 ein anderer als im Bericht 2024. "
        "Welche Werte stehen dort und woran liegt das?",
        "Welchen Umsatz für 2023 nennen der Integrierte Bericht 2023 und der "
        "Integrierte Bericht 2024?",
        "Umsatz 2023 laut Bericht 2023 und laut Bericht 2024",
    ],
    "F-02": [
        "Welches operative Ergebnis (EBIT) weist der Integrierte Bericht 2023 fuer "
        "das Geschaeftsjahr 2023 aus, und welchen Wert nennt der Integrierte "
        "Bericht 2024 fuer dasselbe Geschaeftsjahr?",
        "Welches operative Ergebnis (EBIT) weist der Integrierte Bericht 2023 für "
        "das Geschäftsjahr 2023 aus, und welchen Wert nennt der Integrierte "
        "Bericht 2024 für dasselbe Geschäftsjahr?",
        "Wie hoch war das EBIT 2023 laut Bericht 2023 und laut Bericht 2024?",
        "Welches operative Ergebnis für 2023 steht im Bericht 2023, welches im "
        "Bericht 2024?",
        "Operatives Ergebnis (EBIT) 2023 im Vergleich der Berichte 2023 und 2024",
    ],
    "F-03": [
        "Wie hoch war der Umsatz des DB-Konzerns im Geschaeftsjahr 2025?",
        "Wie hoch war der Umsatz des DB-Konzerns im Geschäftsjahr 2025?",
        "Welchen Umsatz hat die Deutsche Bahn 2025 gemacht?",
        "Wie viel Umsatz erzielte der DB-Konzern im Jahr 2025?",
        "Konzernumsatz 2025",
    ],
    "F-04": [
        "Wie hoch war das Jahresergebnis des DB-Konzerns 2025?",
        "Hat die Deutsche Bahn 2025 Gewinn oder Verlust gemacht, und wie viel?",
        "Welches Jahresergebnis weist der DB-Konzern für 2025 aus?",
        "Wie hoch war das Ergebnis nach Ertragsteuern im Geschäftsjahr 2025?",
        "Jahresergebnis 2025 DB-Konzern",
    ],
    "F-05": [
        "Wie viele Mitarbeitende hatte der DB-Konzern zum 31. Dezember 2025 "
        "in Vollzeitpersonen?",
        "Wie viele Vollzeitpersonen beschäftigte der DB-Konzern Ende 2025?",
        "Wie viele Mitarbeitende hatte die Deutsche Bahn Ende 2025, umgerechnet in "
        "Vollzeitstellen?",
        "Wie groß war die Belegschaft des DB-Konzerns zum Jahresende 2025 in "
        "Vollzeitpersonen?",
        "Mitarbeitende des DB-Konzerns per 31.12.2025 in VZP",
    ],
    "F-06": [
        "Wie puenktlich war DB Fernverkehr im Jahr 2025?",
        "Wie pünktlich war DB Fernverkehr im Jahr 2025?",
        "Wie viel Prozent der Fernverkehrszüge waren 2025 pünktlich?",
        "Welche Pünktlichkeit erreichte der Fernverkehr der Deutschen Bahn 2025?",
        "Pünktlichkeit DB Fernverkehr 2025 in Prozent",
    ],
    "F-07": [
        "Wie hoch waren die Netto-Finanzschulden des DB-Konzerns zum 31. Dezember 2025?",
        "Wie hoch waren die Netto-Finanzschulden der Deutschen Bahn Ende 2025?",
        "Wie viele Schulden hatte der DB-Konzern zum Jahresende 2025?",
        "Welche Netto-Finanzschulden weist der DB-Konzern per 31.12.2025 aus?",
        "Netto-Finanzschulden 2025 DB-Konzern",
    ],
    "F-08": [
        "An wen wurde DB Schenker verkauft, und wie hoch war der Kaufpreis "
        "(Equity Value)?",
        "An wen wurde DB Schenker verkauft, und wie hoch war der Kaufpreis?",
        "Wer hat DB Schenker gekauft und wie viel wurde dafür bezahlt?",
        "Welcher Equity Value wurde beim Verkauf von DB Schenker vereinbart?",
        "Kaufpreis DB Schenker",
    ],
    "F-09": [
        "Wie hoch waren die Brutto-Investitionen des DB-Konzerns im Jahr 2025?",
        "Wie hoch waren die Brutto-Investitionen der Deutschen Bahn 2025?",
        "Wie viel hat der DB-Konzern 2025 brutto investiert?",
        "Welche Brutto-Investitionen weist der DB-Konzern für das Geschäftsjahr "
        "2025 aus?",
        "Brutto-Investitionen 2025",
    ],
}


def seitenkoepfe(stellen):
    """Oberste Zeilen je Seite ohne das, was sich durch das Dokument zieht."""
    erste = {}
    for s in stellen:
        k = (s["datei"], s["seite"])
        if k not in erste or s["index"] < erste[k]["index"]:
            erste[k] = s
    seiten = Counter(d for d, _ in erste)
    haeufig = Counter()
    for (d, _), s in erste.items():
        for zeile in {z.strip() for z in s["content"].split("\n")}:
            haeufig[d, zeile] += 1

    koepfe = {}
    for (d, seite), s in erste.items():
        kopf = []
        for zeile in (z.strip() for z in s["content"].split("\n")):
            if not zeile or haeufig[d, zeile] > WIEDERKEHR * seiten[d]:
                continue
            if len("\n".join([*kopf, zeile])) > KOPF_ZEICHEN:
                break
            kopf.append(zeile)
        koepfe[d, seite] = "\n".join(kopf)
    return koepfe


def mit_kontext(s, koepfe):
    # Die erste Stelle einer Seite enthaelt den Kopf schon.
    kopf = "" if s["start"] == 0 else koepfe[s["datei"], s["seite"]]
    return "\n".join(t for t in (Path(s["datei"]).stem, kopf, s["content"]) if t)


def einbetten(texte, ablage, bezahlen):
    """Vektoren aus der Ablage, fehlende vom Anbieter. Bricht der Lauf ab, geht nur
    der letzte Stapel verloren."""
    fertig = [json.loads(z) for z in ablage.open()] if ablage.exists() else []
    if len(fertig) < len(texte):
        if not bezahlen:
            sys.exit(f"{ablage.name}: {len(texte) - len(fertig)} Vektoren fehlen. "
                     "Sie kosten Geld, dafuer --kostet angeben.")
        from app.config import Settings
        from app.rag.llm import get_embeddings

        einstellungen = Settings()
        assert not einstellungen.use_fake_models, "LLM_PROVIDER=openai setzen"
        modell = get_embeddings(einstellungen)
        with ablage.open("a") as f:
            for i in range(len(fertig), len(texte), STAPEL):
                for v in modell.embed_documents(texte[i : i + STAPEL]):
                    f.write(json.dumps(v) + "\n")
                    fertig.append(v)
                f.flush()
    assert len(fertig) == len(texte), "Ablage passt nicht zum Bestand"
    return fertig


def normiert(v):
    laenge = math.sqrt(math.sumprod(v, v))
    return [x / laenge for x in v]


def main():
    stellen = [json.loads(z) for z in open(sys.argv[1])]
    ablage = Path(sys.argv[2])
    bezahlen = "--kostet" in sys.argv
    koepfe = seitenkoepfe(stellen)
    texte = [mit_kontext(s, koepfe) for s in stellen]

    import tiktoken

    zaehler = tiktoken.get_encoding("cl100k_base")
    for name, liste in (("ohne", [s["content"] for s in stellen]), ("mit", texte)):
        summe = sum(len(zaehler.encode(t, disallowed_special=())) for t in liste)
        print(f"Token {name} Kontext: {summe}")
    print(f"{len(stellen)} Stellen, {sum(not k for k in koepfe.values())} Seiten ohne Kopf")

    traegt = {}
    for k, (dokument, wert, wort) in WERTE.items():
        zahl = re.compile(rf"(?<![\d.,]){re.escape(wert)}(?!\d|[.,]\d)")
        traegt[k] = {i for i, s in enumerate(stellen) if dokument in s["datei"]
                     and zahl.search(s["content"]) and re.search(wort, s["content"])}
        traegt[k, "irgendwo"] = {i for i, s in enumerate(stellen) if zahl.search(s["content"])}
        assert traegt[k], f"{k}: keine tragende Stelle, die Pruefung waere leer"
        print(f"{k}: {len(traegt[k])} tragende von {len(traegt[k, 'irgendwo'])} Stellen")
    irre = {i for i, s in enumerate(stellen)
            if IRREFUEHREND.search(s["content"].replace("\n", " "))}
    assert irre, "Die irrefuehrende Stelle zu F-04 fehlt"
    print(f"irrefuehrend zu F-04: {[(stellen[i]['seite'], stellen[i]['index']) for i in irre]}")

    if not bezahlen and not (ablage / "mit.jsonl").exists():
        for i in (next(iter(traegt["F-05 219.152"])), next(iter(traegt["F-07 20.694"]))):
            print("---", stellen[i]["seite"], stellen[i]["index"], "\n" + texte[i][:260])
        return

    liste = [(f, n, t) for f, ts in FRAGEN.items() for n, t in enumerate(ts)]
    anfragen = einbetten([t for *_, t in liste], ablage / "fragen.jsonl", bezahlen)
    bestaende = {
        "ohne": [normiert(json.loads(s["vektor"])) for s in stellen],
        "mit": [normiert(v) for v in einbetten(texte, ablage / "mit.jsonl", bezahlen)],
    }

    zeilen = []
    for (frage, n, _), a in zip(liste, map(normiert, anfragen), strict=True):
        for name, vektoren in bestaende.items():
            werte = [math.sumprod(a, v) for v in vektoren]
            folge = sorted(range(len(werte)), key=werte.__getitem__, reverse=True)
            rang = {i: r for r, i in enumerate(folge, start=1)}
            for k in (k for k in WERTE if k.startswith(frage)):
                bester = min(traegt[k], key=rang.__getitem__)
                zeilen.append({
                    "wert": k, "n": n, "bestand": name, "rang": rang[bester],
                    "stelle": (stellen[bester]["seite"], stellen[bester]["index"]),
                    "irgendwo": min(rang[i] for i in traegt[k, "irgendwo"]),
                    "abstand": round(werte[bester] - werte[folge[BUDGET - 1]], 4),
                    "irre": min(rang[i] for i in irre) if frage == "F-04" else None,
                    "acht": [(stellen[i]["datei"], stellen[i]["index"]) for i in folge[:BUDGET]],
                })
    (ablage / "raenge.json").write_text(json.dumps(zeilen, ensure_ascii=False, indent=1))

    r = {(z["wert"], z["n"], z["bestand"]): z for z in zeilen}
    print("\nWortlaut aus AP-M3 (Rang tragend / Rang irgendwo / Stelle / Abstand zu Rang 8)")
    for k in WERTE:
        teile = [r[k, 0, b] for b in bestaende]
        print(f"{k:14}", *(f"{z['rang']:5} /{z['irgendwo']:5} {z['stelle']!s:13}"
                           f"{z['abstand']:+.4f} |" for z in teile), "offen" if k in OFFEN else "")
    print("\nAlle Formulierungen, Rang tragend ohne -> mit")
    for k in WERTE:
        print(f"{k:14}", "  ".join(f"{r[k, n, 'ohne']['rang']:>4}->{r[k, n, 'mit']['rang']:<4}"
                                   for n in range(5)))
    print("F-04 irrefuehrend", "  ".join(
        f"{r['F-04 5.349', n, 'ohne']['irre']:>4}->{r['F-04 5.349', n, 'mit']['irre']:<4}"
        for n in range(5)))

    print("\nKontexte, in denen alle Werte der Frage unter den ersten acht sind (von 5)")
    summen = defaultdict(int)
    for f in FRAGEN:
        for b in bestaende:
            voll = sum(all(r[k, n, b]["rang"] <= BUDGET for k in WERTE if k.startswith(f))
                       for n in range(5))
            summen[b] += voll
            print(f"{f} {b:5}{voll}", end="   ")
        print()
    print("Summe", dict(summen))
    neu = [k for k in OFFEN if r[k, 0, "ohne"]["rang"] > BUDGET >= r[k, 0, "mit"]["rang"]]
    weg = [k for k in WERTE if r[k, 0, "ohne"]["rang"] <= BUDGET < r[k, 0, "mit"]["rang"]]
    print(f"\nneu unter den ersten acht: {neu}\nherausgefallen: {weg}")
    print("Regel erfuellt:", len(neu) >= 2 and not weg and summen["mit"] > summen["ohne"])


if __name__ == "__main__":
    main()
