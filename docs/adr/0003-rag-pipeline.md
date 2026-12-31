# ADR 0003 — Zitatfaehige RAG-Kette: LangChain nur als Modellschnittstelle

**Status:** angenommen · **Datum:** 2026-12-23

## Kontext

Die Anwendung muss Fragen zu hochgeladenen PDFs beantworten und jede Aussage
belegen koennen — bis hin zum Sprung an die markierte Stelle im Dokument. Die
Kette besteht aus sechs Gliedern:

    Upload → Extraktion → Chunking → Embeddings → Suche → Antwort mit Beleg

Zwei Fragen waren zu entscheiden: wie viel LangChain, und wie Belege entstehen,
die sich nicht erfinden lassen.

## Entscheidung 1 — LangChain nur fuer Modelle

LangChain wird ausschliesslich als einheitliche Schnittstelle zu Chat- und
Embedding-Modell verwendet (`BaseChatModel`, `Embeddings`), gekapselt in
`app/rag/llm.py`. Ein Anbieterwechsel beruehrt nur diese Datei.

**Nicht** verwendet werden LangChains Retriever, Vector Stores, Document Loader
und Chains. Die Suche laeuft direkt ueber eine Postgres-Funktion.

Begruendung: Ein Vector-Store-Adapter ueber genau eine Datenbankfunktion ist
eine Abstraktion ohne zweiten Anwendungsfall. Er wuerde den Weg zwischen Frage
und SQL verlaengern, ohne etwas auswechselbar zu machen — und er haette die
Kontrolle ueber genau die Stelle verwässert, an der Row Level Security greift.
Die Document Loader wiederum liefern keine Wortpositionen; die Extraktion
muss ohnehin selbst geschrieben werden (ADR 0001).

## Entscheidung 2 — Suche als `security invoker`-Funktion

`match_chunks` ist eine SQL-Funktion mit `security invoker`. Sie laeuft unter
der Identitaet des Aufrufers, aufgerufen wird sie mit dem **Nutzer-Client**.

Die bequeme Alternative waere `security definer` gewesen. Dann waere der
Parameter `p_notebook_id` die einzige Zugriffspruefung — ein vertippter oder
manipulierter Wert haette fremde Textstellen in die Antwort geholt. So
entscheidet weiterhin die Datenbank.

Der Filter auf `notebook_id` bleibt zusaetzlich bestehen: RLS verhindert den
Fremdzugriff, der Filter verhindert, dass Treffer aus den *eigenen* anderen
Notebooks hineinrutschen. Beides wird getrennt geprueft.

## Entscheidung 3 — Der Zitatvertrag

Das ist der Kern. Belege entstehen nicht dadurch, dass dem Modell gesagt wird,
es solle ehrlich sein.

1. Das Modell bekommt die gefundenen Textstellen durchnummeriert, `[1]` bis
   `[k]`, jede mit Dateiname und Seite. *Geaendert am 2026-12-31, siehe unten.*
2. Belegen darf es ausschliesslich mit diesen Ziffern.
3. Datei, Seite und Markierungsrechtecke setzt die Anwendung aus den
   Datenbankzeilen zusammen — nie das Modell.
4. Eine Ziffer, die das Modell bei dieser Frage nicht bekommen hat, wird samt
   Klammer aus dem Text entfernt.
5. Bleibt danach kein Beleg uebrig, wird der Antworttext **verworfen** und
   durch eine klare Auskunft ersetzt.

Punkt 5 ist unbequem und trotzdem richtig: Eine unbelegte Aussage sieht aus wie
eine Antwort, ist aber keine — und waere die gefaehrlichste Ausgabe, die diese
Anwendung machen kann.

Punkt 3 macht eine ganze Fehlerklasse unmoeglich: Ein Beleg kann keine falsche
Fundstelle tragen, weil das Modell an ihm nichts eintraegt.

**Aenderung vom 2026-12-31.** Bis dahin erfuhr das Modell weder Dateinamen noch
Seitenzahlen. Dadurch konnte es nicht erkennen, dass zwei Textstellen aus
verschiedenen Berichten stammen, und datierte ein Programm von 2024 auf 2025, mit
gueltigen Belegen (F-53). Die Punkte 2 bis 5 gelten unveraendert. Schwaecher ist
eine Zusicherung: Im **Antworttext** koennte das Modell jetzt eine Datei oder
Seite nennen. Der Systemprompt untersagt es, und in 200 gemessenen Antworten kam
es nicht vor, erzwungen wird es nicht. Der Dateiname stammt vom Nutzer und wird
fuer den Prompt bereinigt. Messung und die geprueften Alternativen:
`docs/messungen/ap-m4-vergleich.md`.

**Ergaenzung vom 2026-12-31 (F-55, E-41).** Punkt 5 liess eine Verweigerung nur
durch, wenn sie einen Beleg trug, und der fuehrte an eine Stelle, die nichts
beantwortet. Das Modell meldet diesen Fall jetzt mit dem Signalwort `KEINE_ANGABE`.
Die Anwendung verwirft seinen Text samt Belegen und zeigt eine feste Auskunft. Punkt
5 gilt damit weiter: Kein unbelegter Satz des Modells geht nach aussen.

Neu ist auch, dass das Modell aus belegten Angaben rechnen darf. Belegt sind dann die
Ausgangswerte, **nicht das Ergebnis**. Ob richtig gerechnet wurde, prueft die
Anwendung nicht.

Geprueft wird das mit einem Modell, das absichtlich luegt:
`test_beleg_stammt_vollstaendig_aus_der_datenbank` laesst es
`"... steht in datei-99.pdf auf Seite 123 [2]"` antworten und prueft, dass im
Beleg `datei-2.pdf`, Seite 7 steht.

## Entscheidung 4 — Chunk-Groesse 600 Zeichen

Chunks bleiben innerhalb einer Seite (sonst gibt es keine eindeutige
Seitenzahl) und tragen Quellen-ID, Seitenzahl, Zeichenbereich und die
normalisierten Rechtecke.

Die Groesse ist gemessen, nicht geraten — siehe E-19. Kurz: Bei 1200 Zeichen
ging eine einzelne Tatsachenangabe im Fuelltext unter, der richtige Chunk
landete auf Rang 3 der Suche, und die Markierung deckte 39 % der Seitenhoehe
ab. Bei 600 Zeichen steht er auf Rang 1 und die Markierung deckt 18 % ab.

Einschraenkung, die dazugehoert: Gemessen wurde mit dem lexikalischen
Test-Double, nicht mit einem echten Embedding-Modell. Die Richtung ist
belastbar, die Zahlen sind es nur fuer dieses Double.

## Entscheidung 5 — Einlesen im Hintergrund

Das Einlesen laeuft nach der Upload-Antwort als Hintergrundaufgabe. Bei einem
mehrseitigen PDF dauert das Erzeugen der Embeddings laenger als ein
vertretbarer Request-Timeout. Der Fortschritt steht im Status der Quelle
(`pending` → `processing` → `ready`/`failed`) mit fachlichem Fehlercode.

Grenze dieser Loesung: Ein Neustart des Prozesses waehrend der Verarbeitung
laesst eine Quelle auf `processing` stehen. Fuer eine Anwendung dieser Groesse
ist eine Arbeitswarteschlange unverhaeltnismaessig; ein erneuter Upload ist der
vorgesehene Weg. Das ist eine bewusste Grenze, kein Versehen.

## Konsequenzen

Gut:

- Der Anbieter steckt an einer Stelle; `LLM_PROVIDER=fake` fuehrt die gesamte
  Kette ohne API-Schluessel und ohne Kosten aus.
- Eine erfundene Quellenangabe ist strukturell ausgeschlossen.
- RLS greift auch in der Vektorsuche.
- Eine Folgefrage ohne eigenes Subjekt („Und was kostet der Austausch?") findet
  den zuvor besprochenen Gegenstand (E-21).

Preis:

- Test-Doubles liegen im ausgelieferten Paket (E-20).
- Die Belegmarkierung ist so fein wie ein Chunk, nicht so fein wie ein Satz.
  Wer satzgenau markieren will, muesste das Modell woertlich zitieren lassen
  und das Zitat im Chunk wiederfinden — mit Rueckfallweg, wenn es
  paraphrasiert. Bewusst offen gelassen.
- **Eine Frage mit Vorgeschichte kostet ein zweites Embedding und eine zweite
  Suche** (E-21): einmal die vom Modell ausformulierte Frage, einmal die um den
  Verlauf angereicherte Anfrage, zusammengefuehrt ueber die Raenge beider
  Trefferlisten (`fuse_rrf`, `1/(60+Rang)`). Zusammengefuehrt wird ueber Raenge und nicht ueber
  Aehnlichkeiten, weil die Werte zweier verschiedener Anfragen nicht streng
  vergleichbar sind. Der Preis ist ein zusaetzlicher Chataufruf je Folgefrage
  und rund eine Sekunde Antwortzeit; ohne Vorgeschichte faellt beides weg.
  Scheitert der Aufruf, wird mit dem Wortlaut gesucht. Gibt das Modell die Frage
  unveraendert zurueck, ist sie eigenstaendig, und die zweite Suche entfaellt; sie
  zoege sonst Textstellen zum vorigen Thema heran. Dazu bleibt RRF blind dafuer,
  *wie gut* ein Treffer war -- ein in beiden Listen mittelmaessiger Chunk kann
  einen sehr guten aus nur einer Liste verdraengen.

## Belege

| Was | Wo |
|---|---|
| Zitatvertrag gegen ein luegendes Modell | `backend/tests/test_answer.py` (20 Tests) |
| Chunking haelt Inhalt und Offsets deckungsgleich | `backend/tests/test_chunking.py` (79 Tests) |
| Die Doubles selbst | `backend/tests/test_fakes.py` (15 Tests) |
| Folgefragen ausformulieren | `backend/tests/test_suchfrage.py` (13 Tests) |
| Ganze Kette an frisch hochgeladener Quelle | `backend/tests/integration/test_rag_durchlauf.py` (20 Tests) |
| API-Beleg trifft im Browser den Text | `frontend/e2e/zitat-navigation.spec.ts`, Block „Beleg aus dem vollstaendigen Durchlauf" |

### Mutationsprobe zur Belegtreue

Jede Zeile ist ein absichtlich eingebauter Fehler in der Zuordnung
Beleg → Rechtecke, gegen den die unveraenderte Integrationssuite laeuft:

| Eingebauter Fehler | Rote Tests |
|---|---|
| Markierung ueber die ganze Seite | **4 von 20** |
| Markierung eine halbe Seite zu tief | 2 von 20 |
| Markierung exakt eine Zeile zu tief | 1 von 20 |
| Markierung 10 % nach rechts | 1 von 20 |
| Beleg zeigt auf den Nachbarchunk | 1 von 20 |
| nichts veraendert | 0 von 20 |

Die erste Zeile ist die wichtigste: Genau dieser Fehler lag zwischenzeitlich
vor und blieb unbemerkt, weil die Tests nur prueften, ob der Zielsatz
*innerhalb* der Markierung liegt (F-09).
