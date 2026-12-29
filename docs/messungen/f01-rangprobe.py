"""Rangprobe zu F-01 — gehoert zu ``ap-m5-hybrides-retrieval.md``.

Rechnet den BM25-Rang des Chunks nach, der den Wert ``45.191`` traegt, und zeigt,
wie weit er allein ueber Stoppwortliste und Umlautbehandlung wandert. **Kein
Modellaufruf, keine Kosten.** Zweck ist die Aufloesung des Widerspruchs zwischen
dem Rang 2 in ``ap-m3-ursachenanalyse.md`` und dem Befund in AP-M5.

Das Skript ist bewusst eigenstaendig und haengt an keiner Anwendungsfunktion --
es soll pruefbar bleiben, auch wenn sich das Retrieval aendert.

Vorher den Chunk-Text aus der laufenden lokalen Instanz ziehen (eine Zeile je
Chunk, Spalten durch Tabulator getrennt)::

    docker exec supabase_db_NotebookLM-Klon psql -U postgres -d postgres \
      -c "\\copy (select c.id, s.filename, c.page_number,
                   replace(replace(c.content, E'\\t',' '), E'\\n',' ')
            from chunks c join sources s on s.id = c.source_id
            where s.notebook_id = '<notizbuch>'
            order by s.filename, c.chunk_index) to stdout" > chunks.tsv

Dann::

    CHUNKS=chunks.tsv ./.venv/bin/python -I docs/messungen/f01-rangprobe.py

Erwartet werden die 8920 Chunks der drei Geschaeftsberichte aus AP-M3. Mit einem
anderen Bestand sind die Raenge andere -- die Aussage ist die Spannweite, nicht
die einzelne Zahl.
"""
import math
import os
import re
import sys
from collections import Counter

PFAD = os.environ.get("CHUNKS", "chunks.tsv")

FRAGE = ("Warum unterscheidet sich der fuer das Geschaeftsjahr 2023 ausgewiesene "
         "Umsatz zwischen den Geschaeftsberichten 2023 und 2024? Nenne beide Werte "
         "und erklaere die Abweichung anhand der jeweiligen Quellen.")

# Kleine, unstrittig generische Funktionswortliste.
KERN = {"aber","alle","als","also","am","an","auch","auf","aus","bei","beim","bis",
        "da","dass","der","die","das","dem","den","des","dann","durch","ein","eine",
        "einem","einen","einer","eines","er","es","fuer","für","hat","haben","ich",
        "im","in","ist","ja","kann","man","mit","nach","nicht","noch","nur","ob",
        "oder","ohne","sich","sie","sind","so","ueber","über","um","und","van","von",
        "vor","war","was","wenn","werden","wie","wird","wo","zu","zum","zur","zwischen",
        "warum","welche","welches","welcher","dieser","diese","dieses","jeweiligen",
        "jeweils","sowie","wurde","wurden"}

# Die Woerter, mit denen meine fruehere Liste verseucht war -- sie stammen aus
# der Formulierung der Evaluationsfragen, fuenf davon aus genau dieser Frage.
VERSEUCHUNG = {"nennt","nenne","weist","anhand","beide","unterscheidet","werte",
               "erklaere","erklaert"}

def falte(t: str) -> str:
    return (t.replace("ä","ae").replace("ö","oe").replace("ü","ue")
             .replace("Ä","ae").replace("Ö","oe").replace("Ü","ue")
             .replace("ß","ss"))

def tokens(text, *, umlaut_falten):
    t = text.lower()
    if umlaut_falten:
        t = falte(t)
    return re.findall(r"[a-zaeoeuss0-9]+" if umlaut_falten else r"[a-zäöüß0-9]+", t)

def laden():
    zeilen = []
    with open(PFAD, encoding="utf-8") as f:
        for z in f:
            teile = z.rstrip("\n").split("\t")
            if len(teile) < 4:
                continue
            zeilen.append(teile)
    return zeilen

def bm25_raenge(docs, frage, *, stopp, umlaut_falten, k1=1.5, b=0.75):
    doktoken = [[w for w in tokens(d, umlaut_falten=umlaut_falten) if w not in stopp]
                for d in docs]
    N = len(doktoken)
    laengen = [len(d) for d in doktoken]
    avg = sum(laengen) / N
    df = Counter()
    for d in doktoken:
        df.update(set(d))
    anfrage = [w for w in tokens(frage, umlaut_falten=umlaut_falten) if w not in stopp]
    anfrage = [w for w in anfrage if df[w] > 0]
    idf = {w: math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5)) for w in set(anfrage)}
    punkte = []
    for i, d in enumerate(doktoken):
        tf = Counter(d)
        s = 0.0
        for w in anfrage:
            f = tf.get(w, 0)
            if f:
                s += idf[w] * f * (k1 + 1) / (f + k1 * (1 - b + b * laengen[i] / avg))
        punkte.append(s)
    return punkte, anfrage

def rang_von(punkte, treffer_idx):
    """Rang (1-basiert) des bestplatzierten Chunks aus treffer_idx."""
    ordnung = sorted(range(len(punkte)), key=lambda i: -punkte[i])
    for rang, i in enumerate(ordnung, start=1):
        if i in treffer_idx:
            return rang, i
    return None, None

if not os.path.exists(PFAD):
    sys.exit(f"Chunk-Datei nicht gefunden: {PFAD}\nSiehe den Dump-Befehl im Kopf dieser Datei.")

zeilen = laden()
docs = [z[3] for z in zeilen]
print(f"Chunks geladen: {len(docs)}")

def finde(wert_schreibweisen):
    s = set()
    for i, d in enumerate(docs):
        if any(w in d for w in wert_schreibweisen):
            s.add(i)
    return s

ziele = {
    "45.191": finde(["45.191", "45191", "45 191"]),
    "26.087": finde(["26.087", "26087", "26 087"]),
}
for name, idx in ziele.items():
    print(f"Chunks, die {name} enthalten: {len(idx)}")

print()
print(f"{'Stoppwoerter':<28} {'Umlaute':<10} {'45.191':>8} {'26.087':>8}  Anfrageterme")
print("-" * 95)
for sname, stopp in [("keine", set()), ("Kern", KERN),
                     ("Kern + Verseuchung", KERN | VERSEUCHUNG)]:
    for uname, falten in [("gefaltet", True), ("roh", False)]:
        punkte, anfrage = bm25_raenge(docs, FRAGE, stopp=stopp, umlaut_falten=falten)
        r1, _ = rang_von(punkte, ziele["45.191"])
        r2, _ = rang_von(punkte, ziele["26.087"])
        print(f"{sname:<28} {uname:<10} {str(r1):>8} {str(r2):>8}  {' '.join(anfrage)}")
