# AP-M5 — Hybrides Retrieval, gemessen

**Status:** Abgeschlossene Untersuchung. **Die hybride Suche wird vor der
Abgabe nicht in die produktive Anwendung uebernommen** — entschieden am
29.12.2026. Was hier steht, ist eine experimentell untersuchte
Weiterentwicklung samt ihren Einschraenkungen, keine Zusage und kein
Umsetzungsstand.

**An der produktiven Anwendung ist nichts geaendert**
— weder an Extraktion, Chunking, Prompt noch am Retrieval. Der lexikalische
Index entsteht im Arbeitsspeicher und verschwindet mit dem Prozess. Keine
Migration, kein zusaetzlicher Dienst, keine neue Abhaengigkeit.

Anlass ist die lexikalische Gegenprobe aus `ap-m3-ursachenanalyse.md`: Dort lagen
alle drei Retrieval-Ausfaelle der Baseline lexikalisch innerhalb des Budgets,
waehrend BM25 dort zurueckfiel, wo die Vektorsuche traf.

## Was vor der Messung festgelegt wurde

Damit die Messung nicht nachtraeglich auf ihr Ergebnis zugeschnitten werden
kann, stand Folgendes vorher fest:

* **Anfrage ist ausschliesslich der Fragetext** — genau das, was zur Fragezeit
  vorliegt. Erwartungswerte, Zielseiten und Belegstellen aus der Evaluation
  gehen **nicht** in die Suche und nicht in die Gewichtung ein. Sie werden erst
  *nach* der Suche verwendet, um abzulesen, auf welchem Platz die benoetigte
  Stelle gelandet ist.
* **Stoppwoerter sind die veroeffentlichte deutsche Snowball-Liste** (239
  Woerter), woertlich uebernommen, nicht gekuerzt und nicht ergaenzt.
  *Eine fruehere Fassung dieser Messung benutzte eine selbst zusammengestellte
  Liste, die Woerter aus der Formulierung der Evaluationsfragen enthielt —*
  `nennt`, `weist`, `anhand`, `beide`, `unterscheidet` *und sogar das
  Inhaltswort* `werte`. *Das war Anpassung an den Datensatz und ist entfernt.*
  **Nachtrag vom 29.12.2026:** *Die Aussage „das Ergebnis aendert sich dadurch
  nicht" galt fuer die Variantenwertung (6 von 9 und so fort) und war fuer die
  Raenge einzelner Werte* **falsch** — *siehe „Wie belastbar sind diese Raenge?"
  weiter unten.*
* **BM25** mit k1=1,5 und b=0,75. Tokens sind Folgen aus Buchstaben und
  Ziffern, kleingeschrieben, ohne Stammformreduktion.
* **Auffuellregel fuer D und E:** erst das Kontingent jeder Liste in Rangfolge,
  Dubletten nach Chunk-Kennung uebersprungen; bleiben Plaetze frei, wird aus der
  **Vektorliste** in Rangfolge aufgefuellt, danach aus der lexikalischen.
  Begruendung: Die Vektorsuche ist der Bestand, freie Plaetze fallen an sie
  zurueck.
* **Budget sind in allen Varianten acht Chunks.**

## Die Varianten

| | Aufbau |
|---|---|
| **A** | Bestehende Vektorsuche, Top 8, Mindestaehnlichkeit 0,25 — der Bestand |
| **B** | Rein lexikalische Suche, Top 8 |
| **C** | Bestehende `fuse_rrf` ueber die beiden Top-8-Listen, Budget 8 |
| **D** | 4 Vektortreffer + 4 lexikalische, dedupliziert, aufgefuellt |
| **E** | 6 Vektortreffer + 2 lexikalische, dedupliziert, aufgefuellt |
| **F** | *Nachtrag, nicht verlangt:* dieselbe `fuse_rrf` ueber **tiefe** Listen (je 64) |

**Warum F dazukam.** In C koennen lexikalische Treffer kaum gewinnen, und das
liegt an der vorhandenen Funktion selbst: `fuse_rrf` entscheidet Punktgleichstand
ueber die **Aehnlichkeit**, und ein nur lexikalisch gefundener Chunk hat keine
(0,0). Bei zwei Listen gleicher Laenge entstehen genau solche Gleichstaende —
Rang 3 hier gegen Rang 3 dort — und der lexikalische Treffer verliert jeden
davon. C ist deshalb strukturell naeher an A, als es aussieht. F prueft, ob
tiefere Listen das aufloesen.

## Ergebnis auf Retrieval-Ebene

Vollstaendigkeit heisst: **alle** zur Antwort noetigen Werte liegen in den acht
Stellen. F-10 ist unbeantwortbar und hat keine Erwartungswerte; es bleibt hier
aussen vor.

| Variante | Vollstaendig | Welche |
|---|---:|---|
| **A** | **6 von 9** | F-02, F-03, F-06, F-07, F-08, F-09 |
| B | 5 von 9 | F-03, F-04, F-05, F-08, F-09 |
| **C** | **6 von 9** | F-03, F-05, F-06, F-07, F-08, F-09 |
| **D** | **6 von 9** | F-03, F-05, F-06, F-07, F-08, F-09 |
| E | 5 von 9 | F-03, F-05, F-06, F-07, F-08 |
| F | 3 von 9 | F-04, F-07, F-08 |

Gegen den Bestand aufgeschluesselt:

| Variante | verliert | gewinnt |
|---|---|---|
| B | F-02, F-06, F-07 | F-04, F-05 |
| C | F-02 | F-05 |
| D | F-02 | F-05 |
| E | F-02, F-09 | F-05 |
| F | F-02, F-03, F-06, F-09 | F-04 |

**Keine Variante schlaegt den Bestand.** C und D tauschen F-02 gegen F-05, netto
sechs gegen sechs. Das ist kein Zufall und auch keine Feinheit der Gewichtung,
sondern eine Folge des festen Budgets:

* **F-02 braucht die Vektorraenge 7 und 8** — die beiden letzten Plaetze. Jede
  Variante, die Plaetze an die lexikalische Liste abgibt, verliert sie. Bei
  einem Budget von acht kostet jeder lexikalische Platz genau einen
  Vektorplatz.
* **F-01 erreicht in dieser Messung keine einzige Variante.** Der unangepasste
  Wert `45.191` liegt auf Vektorrang 10; von den beiden noetigen Werten ist
  durchgehend nur `26.087` im Kontext. Der lexikalische Rang dieses Chunks ist
  allerdings **nicht belastbar** — er haengt an der Vorverarbeitung, siehe
  naechsten Abschnitt.
* **F ist deutlich schlechter.** Das korrigiert meine eigene fruehere Aussage:
  In der Ursachenanalyse hatte ich aus einer Simulation geschlossen, eine
  Zusammenfuehrung „holte F-04 in den Kontext". Sie tut das — aber ueber tiefe
  Listen zieht sie zugleich so viel lexikalisches Rauschen herein, dass F-03,
  F-05, F-06 und F-09 herausfallen. Die Simulation hatte den **besten Rang unter
  Hunderten** gemessen, nicht die **Vollstaendigkeit unter acht**. Das ist ein
  anderer Massstab, und der falsche.

### Dokumentenuebergreifende Fragen

| Frage | Wert | A | B | C | D | E | F |
|---|---|---|---|---|---|---|---|
| F-01 | 45.191 | – | – | – | – | – | – |
| F-01 | 26.087 | Platz 4 | Platz 4 | Platz 1 | Platz 4 | Platz 4 | Platz 1 |
| F-02 | 1.273 | **Platz 7** | – | – | – | – | Platz 4 |
| F-02 | 2.338 | **Platz 8** | – | – | – | – | – |

Fuer F-01 ist in **keiner** Variante der vollstaendige Antwortkontext
vorhanden. Fuer F-02 nur im Bestand, und dort auf den letzten beiden Plaetzen.

### Wie belastbar sind diese Raenge? — Nachtrag vom 29.12.2026

Zwischen diesem Bericht und `ap-m3-ursachenanalyse.md` steht ein **Widerspruch**,
der aufgefallen ist und hier aufgeloest wird. Die Ursachenanalyse nennt fuer
`45.191` den BM25-Rang **2**. Ein Rang 2 muesste in Variante B (rein lexikalisch,
Top 8) zwingend im Kontext liegen; oben steht dort „–". Beides kann nicht
gleichzeitig stimmen.

Nachgerechnet wurde es auf demselben Datenbestand (8920 Chunks, unveraendert in
der Datenbank), mit derselben Frage und ohne jeden Modellaufruf. Das Skript dazu
liegt als `f01-rangprobe.py` daneben und laesst sich erneut fahren; der noetige
Dump-Befehl steht in seinem Kopf. Gemessen wurde
der Rang des bestplatzierten Chunks, der den Wert enthaelt — variiert wurden
ausschliesslich zwei Entscheidungen der Vorverarbeitung:

| Stoppwoerter | Umlaute | Rang `45.191` | Rang `26.087` |
|---|---|---:|---:|
| keine | gefaltet | **30** | 44 |
| keine | roh | 9 | 16 |
| generische Funktionswoerter | gefaltet | 12 | 8 |
| generische Funktionswoerter | roh | 7 | 3 |
| + die verseuchten Woerter | gefaltet | 5 | 4 |
| **+ die verseuchten Woerter** | **roh** | **2** | **1** |

**Die letzte Zeile trifft die Zahlen der Ursachenanalyse genau** — Rang 2 und
Rang 1. Damit ist die Abweichung erklaert und keine der beiden Zahlen erfunden:
*Derselbe Chunk wandert allein ueber zwei Vorverarbeitungsentscheidungen
zwischen Rang 2 und Rang 30.*

**Einschraenkung, die dazugehoert:** Das urspruengliche Messskript lag in einem
Sitzungsverzeichnis und existiert nicht mehr. Die Nachrechnung ist deshalb eine
**Rekonstruktion** mit eigener, im Skript offengelegter Funktionswortliste, die
auf dieselben Zahlen faellt — nicht ein erneuter Lauf desselben Codes. Dass die
Rekonstruktion unter der verseuchten Bedingung genau Rang 2 und Rang 1 trifft
und sonst nicht, ist ein starkes Indiz und kein Beweis. Was unabhaengig davon
feststeht, ist die **Spannweite**: Sie ist an diesem Datenbestand gemessen und
haengt an keiner Annahme ueber den alten Code.

Zwei Dinge folgen daraus, beide unangenehm:

1. **Der Rang 2 hing an der verseuchten Stoppwortliste.** Sie entfernte mit
   `unterscheidet`, `nennt`, `beide`, `anhand` und `werte` **fuenf Woerter, die
   genau in der F-01-Frage stehen**, und schnitt die Anfrage damit auf
   Inhaltsbegriffe zu. Das ist kein Zufallseffekt, sondern die Verseuchung, die
   oben bereits eingeraeumt ist — sie wirkte auf F-01 am staerksten, weil die
   Liste aus der Formulierung dieser Fragen stammte.
2. **Die Evaluationsfragen stehen ASCII-transliteriert** (`Geschaeftsjahr`,
   `fuer`), die PDF-Texte haben echte Umlaute. Faltet die Vorverarbeitung die
   Umlaute, trifft `geschaeftsjahr` ploetzlich tausende Chunks und verwaessert
   das Ranking; faltet sie nicht, faellt der Term ersatzlos weg. **Echte
   Nutzerfragen haetten Umlaute.** Die lexikalische Messung haengt damit an einer
   Eigenheit der Fragedatei und bildet das Produktionsverhalten nicht sauber ab.

**Was das fuer den Bericht bedeutet.** Die Aussagen auf **Antwortebene** sind
davon nicht beruehrt: Dort wurden die tatsaechlich zusammengestellten Kontexte an
das Modell gegeben, und was darin lag, lag darin. Betroffen sind die
**Rangtabellen einzelner Werte** — sie zeigen eine Richtung und sind keine
Messgroesse mit zwei gueltigen Stellen. Und es ist ein dritter, eigenstaendiger
Grund, die hybride Suche nicht vor der Abgabe umzusetzen: *Wir kennen die
Empfindlichkeit des lexikalischen Teils gegenueber seiner eigenen
Vorverarbeitung nicht.*

### Dubletten, Quellenvielfalt, Laufzeit, Ressourcen

| | Dubletten nach Chunk-Kennung | mehrere Stellen derselben Seite | verschiedene Quellen (Mittel) |
|---|---:|---:|---:|
| A | **0** | 4 | 2,7 |
| B | **0** | 8 | 2,6 |
| C | **0** | 8 | 2,8 |
| D | **0** | 8 | 2,8 |
| E | **0** | 8 | 2,8 |
| F | **0** | 12 | 2,5 |

Die Deduplizierung nach Chunk-Kennung greift ueberall; doppelte Chunks gibt es
in keiner Variante. Die hybriden Varianten holen allerdings **haeufiger mehrere
Stellen derselben Seite** (8 statt 4 ueber alle zehn Fragen) — der Kontext wird
etwas enger, nicht breiter. Die Zahl verschiedener Quellen bleibt praktisch
gleich.

| Groesse | Messwert |
|---|---|
| Vektorsuche je Frage (inkl. Einbettung ueber das Netz) | **358 ms** im Mittel |
| Lexikalische Suche je Frage | **14 ms** im Mittel |
| Aufbau des lexikalischen Index ueber 8920 Chunks | **0,89 s** |
| Speicherspitze beim Aufbau | **53 MB** (rund 6 KB je Chunk) |
| Laden der Chunks aus der Datenbank | 0,2 s |

Die Suche selbst ist praktisch kostenlos — ein Fuenfundzwanzigstel der
Vektorsuche. Der Preis steckt im Index: 53 MB fuer ein einziges Notizbuch, bei
jedem Prozessstart neu aufzubauen. Ein Server mit vielen Notizbuechern kann ihn
nicht einfach im Speicher halten.

## Ergebnis auf Antwortebene

400 Durchgaenge: vier Varianten x zehn Fragen x **zehn Wiederholungen**. Modell
`gpt-6-luna`, Denkaufwand `low`, **unveraenderter Systemprompt**, unveraenderter
Weg durch `answer_from_chunks`.

| Variante | korrekt beantwortet | nicht beantwortet | **falsch beantwortet** |
|---|---:|---:|---:|
| **A** (Bestand) | 38 | 26 | **36** |
| B (nur lexikalisch) | 48 | 27 | 25 |
| **C** (`fuse_rrf`) | **66** | 15 | **19** |
| D (4+4) | 60 | 14 | 26 |

Je Frage, korrekt / nicht beantwortet / falsch:

| Frage | A | B | C | D |
|---|---|---|---|---|
| F-01 Umsatz 2023, zwei Berichte | 0/0/10 | 0/6/4 | 0/1/9 | 0/0/10 |
| F-02 EBIT 2023, zwei Berichte | 0/4/6 | 0/10/0 | **0/10/0** | 0/8/2 |
| F-03 Umsatz 2025 | 10/0/0 | 10/0/0 | 10/0/0 | 10/0/0 |
| F-04 Jahresergebnis 2025 | 0/0/10 | **4/0/6** | 0/0/10 | 0/0/10 |
| F-05 Mitarbeitende 31.12.2025 | 0/10/0 | **10/0/0** | **10/0/0** | **10/0/0** |
| F-06 Puenktlichkeit 2025 | **10/0/0** | 0/5/5 | 6/4/0 | 0/6/4 |
| F-07 Netto-Finanzschulden | 0/10/0 | 0/0/10 | **10/0/0** | **10/0/0** |
| F-08 Verkauf DB Schenker | 0/2/8 | 4/6/0 | **10/0/0** | **10/0/0** |
| F-09 Brutto-Investitionen | 8/0/2 | 10/0/0 | **10/0/0** | **10/0/0** |
| F-10 unbeantwortbar | 10/0/0 | 10/0/0 | 10/0/0 | 10/0/0 |

**C ist in jeder der vier Groessen die beste Variante**: die meisten korrekten
Antworten, die wenigsten falschen, und seine einzige Verschlechterung erzeugt
Verweigerungen statt Falschantworten.

### Verschlechterungen bislang erfolgreicher Faelle

**F-06 ist der einzige Fall, der verliert**, und er verliert ueberall ausser im
Bestand: A 10/10 richtig, C 6/10, D 0/10, B 0/10. Bemerkenswert dabei: Auf
Retrieval-Ebene ist F-06 in C und D **vollstaendig** — der Wert 60,1 liegt im
Kontext und wird trotzdem nicht genutzt. In C bleiben die vier Fehlversuche
Verweigerungen („ein konkreter Jahreswert ist in den Textstellen nicht
angegeben"), in D entstehen vier Falschantworten. **Der Unterschied zwischen C
und D ist an dieser Stelle der zwischen einem Ausfall und einem Schaden.**

### Inhaltliche Belegtreue, getrennt bewertet

| Variante | Beleg traegt den Erwartungswert | darunter bei korrekten Antworten | Durchgaenge ohne jeden Beleg |
|---|---:|---:|---:|
| A | 51 von 89 (57 %) | **28 von 28** | 5 |
| B | 50 von 87 (57 %) | 34 von 38 | 7 |
| **C** | **66 von 90 (73 %)** | **56 von 56** | 8 |
| D | 64 von 90 (71 %) | **50 von 50** | 9 |

In A, C und D traegt der Beleg bei **jeder** korrekt beantworteten Frage den
genannten Wert. Formal hat der Zitatvertrag in allen 400 Durchgaengen gehalten:
keine verworfene Fremdziffer. Die Durchgaenge ohne Beleg sind durchweg
Verweigerungen; in der Anwendung wuerden sie durch `NO_VALID_CITATION` ersetzt.

### Antwortzeit

A 1,55 s · B 1,48 s · C 1,45 s · D 1,49 s im Mittel. Kein messbarer Unterschied;
die lexikalische Suche (14 ms) faellt daneben nicht ins Gewicht.

## Der eigentliche Befund — und was an ihm unerklaert ist

**Der Gewinn kommt nicht aus der Vollstaendigkeit des Kontexts.** A und C sind
auf Retrieval-Ebene gleichauf (6 von 9), und trotzdem beantwortet C 66 statt 38
Durchgaenge richtig. Bei F-07, F-08 und F-09 war der entscheidende Chunk **in A
bereits enthalten** — nachgesehen, nicht vermutet: Fuer F-07 liegt Chunk `#2520`
in beiden Kontexten, in A sogar auf einem frueheren Platz (4 statt 6).

Der Unterschied liegt also in den **uebrigen** Stellen. Eine Erklaerung bietet
sich an: BM25 trifft den woertlichen Fragetext, holt also Stellen herein, die
die Formulierung der Frage selbst enthalten — etwa „per 31. Dezember 2025" —
und diese Stellen loesen die Mehrdeutigkeit auf, die der rein semantische
Kontext offenlaesst. Gezaehlt, wie viele der acht Stellen das Jahr `2025`
ausdruecklich nennen:

| Frage | A | C | C antwortet |
|---|---:|---:|---|
| F-07 | 1 von 8 | **3 von 8** | richtig |
| F-09 | 4 von 8 | 5 von 8 | richtig |
| F-08 | 4 von 8 | **3 von 8** | richtig |
| F-06 | 7 von 8 | 5 von 8 | schlechter |

**Die Erklaerung traegt bei F-07 und F-09, bei F-08 nicht.** Sie ist damit eine
Teilerklaerung und kein Nachweis. Fuer F-06 passt die Richtung, aber ein Fall
beweist nichts.

Was daraus folgt, ist unangenehm und gehoert gesagt: **Wir messen eine deutliche
Verbesserung, ohne ihren Mechanismus zu kennen.** Zehn Fragen an drei Dokumenten
eines Konzerns sind zu wenig, um zu wissen, ob C in dieser Hoehe traegt oder ob
ein Teil davon daran haengt, wie diese zehn Fragen formuliert sind. Die Zahlen
sind belastbar fuer diesen Fragensatz; sie sind keine Zusicherung fuer beliebige
Fragen.

## Drei eigene Messfehler, offengelegt

**Alle Tabellen auf Antwortebene in diesem Bericht zeigen den Stand *nach*
diesen Korrekturen.** Die ersten beiden Fehler hatten zusammen **48 von 400
Durchgaengen** falsch eingeordnet, durchweg zuungunsten der Varianten; die
Zahlen der Rohauswertung sind damit ueberholt und stehen hier bewusst nicht
mehr. Gegenprobe: Jede Zeile der Variantentabelle summiert auf 100, und die
Spalten der Fragetabelle summieren auf 38/26/36, 48/27/25, 66/15/19 und
60/14/26.

1. **Die Trefferpruefung verglich wieder Zeichenfolgen statt Betraege.**
   `21,854 Mrd. €` ist derselbe Wert wie `21.854 Mio. €`, wurde aber als
   Fehlschlag gewertet. **23 von 400 Durchgaengen** waren dadurch falsch
   eingeordnet, alle zuungunsten der Varianten. Derselbe Fehler war in der
   Ursachenanalyse schon einmal unterlaufen. Die Bewertung vergleicht jetzt
   Betraege mit 0,5 % Toleranz.
2. **Die Verweigerungserkennung war zu eng.** „Die Textstellen nennen weder X
   noch Y" galt als Falschantwort. **25 weitere Durchgaenge** waren dadurch
   falsch eingeordnet. Das Muster ist aus den tatsaechlich aufgetretenen
   Antworten aufgebaut, nicht erraten.
3. **F-01 ist von Hand eingeordnet.** Dort scheitert jede automatische Regel:
   Die Antworten nennen einen Wert *und* schraenken ihn ein. Vorab festgelegte
   Regel: Der Bericht 2023 weist 45.191 aus; nennt eine Antwort fuer den Bericht
   2023 einen anderen Wert, ist das eine falsche Zuschreibung, auch wenn sie an
   anderer Stelle einschraenkt. Als „nicht beantwortet" zaehlt nur, wer
   ausdruecklich sagt, dass die Vergleichsgrundlage fehlt.

## Umsetzungsvorschlag

Falls die Wirkung bestaetigt werden soll, ist **C** der Vorschlag — und zwar aus
einem Grund, der ueber die Messwerte hinausgeht: C braucht **keine neue
Mechanik**. `fuse_rrf` liegt seit E-21 im Code, wird dort bereits mit zwei
Trefferlisten aufgerufen und ist getestet. Der Eingriff waere, eine zweite
Liste beizusteuern.

Zwei Dinge sind dafuer aber zu klaeren, und beide sprechen gegen eine Umsetzung
vor der Abgabe:

1. **Der lexikalische Index gehoert nicht in den Arbeitsspeicher.** Gemessen:
   53 MB und 0,89 s Aufbau fuer **ein** Notizbuch mit 8920 Chunks, bei jedem
   Prozessstart neu. Der naheliegende Ort ist die Volltextsuche von Postgres —
   eine `tsvector`-Spalte mit GIN-Index und eine zweite Datenbankfunktion neben
   `match_chunks`. Das ist **keine zusaetzliche Infrastruktur** (Postgres bringt
   es mit), aber es ist eine Migration und ein Nachtrag ueber 8920 Zeilen.

   **Und es ist nicht dasselbe Verfahren.** Die hier gemessene Verbesserung ist
   mit **BM25** gemessen (k1=1,5, b=0,75, ohne Stammformreduktion, Snowball-
   Stoppwoerter). Die Volltextsuche von Postgres rangiert mit `ts_rank` oder
   `ts_rank_cd` und ist **kein BM25**: Sie kennt keine
   Dokumentlaengennormalisierung ueber b, keine Saettigung ueber k1 und
   gewichtet ueber Wortgewichte und Abdeckung; die deutsche Konfiguration
   stemmt ausserdem und wirft Stoppwoerter nach eigener Liste weg — und gerade
   gegenueber Stoppwortbehandlung und Wortformen ist der lexikalische Teil
   nachweislich empfindlich (siehe „Wie belastbar sind diese Raenge?").
   **Die Zahlen dieses Berichts uebertragen sich deshalb nicht auf eine
   tsvector-Umsetzung.** Wer diesen Weg geht, braucht eine **erneute
   Evaluation** auf Antwortebene; die hier gemessenen 66 gegen 38 sind dafuer
   kein Vorschuss, sondern nur der Anlass, es zu versuchen.
2. **`fuse_rrf` entscheidet Gleichstand ueber die Aehnlichkeit**, und ein nur
   lexikalisch gefundener Chunk hat keine. Das hat in dieser Messung *zugunsten*
   der Vektorliste gewirkt und C nahe an A gehalten — die Verbesserung kam also
   zustande, **obwohl** die lexikalischen Treffer benachteiligt waren. Vor einer
   Umsetzung muesste entschieden werden, was dort das zweite Kriterium sein soll.
   Das ist eine Architekturfrage und keine Stellschraube.

**Empfehlung:** nicht vor der Abgabe umsetzen. Die Messung ist das Ergebnis; sie
benennt eine klare Richtung, einen nicht verstandenen Mechanismus und zwei
offene Entwurfsfragen. Eine Aenderung am Retrieval am Abgabetag, mit einem
Index im Arbeitsspeicher und einer ungeklaerten Gleichstandsregel, waere das
Gegenteil dessen, was diese Untersuchung nahelegt.

## Geltungsbereich dieser Zahlen

Damit aus diesem Bericht nichts gelesen wird, was er nicht hergibt:

* **Gemessen wurden zehn Fragen an drei Geschaeftsberichten eines einzigen
  Konzerns.** Das ist ein Fragensatz, keine Stichprobe. Aus „66 von 100
  Durchgaengen korrekt" folgt **keine Trefferquote der Anwendung** und keine
  Aussage darueber, wie gut sie beliebige PDFs beantwortet.
* **Die zehn Fragen sind absichtlich schwer.** Sie wurden fuer die
  Ursachenanalyse danach ausgesucht, dass sie Tabellen, Mehrjahresuebersichten
  und dokumentenuebergreifende Zusammenhaenge treffen — also genau die Stellen,
  an denen die Baseline versagt hat. Ein Fragensatz aus Fliesstext derselben
  Dokumente faellt anders aus, in beide Richtungen unbekannt weit.
* **Die Varianten sind untereinander vergleichbar, die Absolutwerte nicht
  uebertragbar.** Gleiche Fragen, gleiches Modell, gleicher Prompt, gleiche
  Wiederholungszahl: Der Vergleich A gegen C traegt. Die Zahl 66 traegt nur fuer
  diesen Satz.
* **Nichtdeterministik ist nicht wegmessbar.** Zehn Wiederholungen je Frage
  zeigen, dass dieselbe Frage bei identischem Kontext in beide Richtungen
  ausgehen kann (F-06 in C: 6 von 10). Einzelne Zellen sind entsprechend
  unscharf; die Spaltensummen sind es weniger.
* **Ueber einspaltige, gewoehnliche PDFs sagt diese Messung nichts.** Alle drei
  Dokumente sind mehrspaltige Geschaeftsberichte mit Zahlentabellen. Die
  Funktionsfaehigkeit bei gewoehnlichen Dokumenten ist ein eigener, offener
  Pruefpunkt.
