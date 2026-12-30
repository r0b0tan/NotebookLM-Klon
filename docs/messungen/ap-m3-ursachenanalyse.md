# AP-M3 — Ursachenanalyse zu den Fehlschlaegen der Baseline

**Diese Datei haelt eine Untersuchung fest, keine Zusicherung.** Grundlage ist
der Baseline-Lauf in `ap-m3-rag-baseline.md`, Notizbuch
`98b0d1a2-09a2-4eef-bfdb-d7fd22c2e9cc`, 8920 Chunks aus drei Geschaeftsberichten.
Am Anwendungscode, am Retrieval, am Chunking und an der PDF-Extraktion wurde
**nichts geaendert**.

## Vorbemerkung: zwei Fehler in der Baseline-Diagnose

Bevor hier Zahlen stehen, gehoeren zwei eigene Fehler offengelegt, weil sie die
Einordnung der ersten Messlaeufe verfaelscht haben.

1. **Die Datenbankpruefung suchte unnormalisierte Zahlen.** `%20694%` findet
   `20.694` nicht. Werte ohne Tausenderpunkt galten deshalb als „in keinem
   Chunk vorhanden" und wurden faelschlich dem Chunking zugeschrieben. Nach der
   Korrektur gilt fuer **alle zehn Fragen**: kein einziger Erwartungswert fehlt
   im gespeicherten Bestand. Extraktion und Chunking scheiden als *Abwesenheit*
   damit vollstaendig aus.
2. **Die Trefferpruefung verglich Zeichenfolgen, nicht Groessen.** „rund
   21,9 Mrd. €" ist dieselbe Zahl wie 21.854 Mio. €, wurde aber als Fehlschlag
   gewertet. Alle als Fehlschlag gewerteten Antworten sind deshalb unten von
   Hand nachgeprueft.

## Aufbau der kontrollierten Analyse

Unveraendert blieben Modell (`gpt-6-luna`), Denkaufwand (`low`), Fragestellung,
Systemprompt und der Weg durch `answer_from_chunks`. Veraendert wurde
ausschliesslich, wie der Text **derselben Seiten** aufbereitet in den Prompt
geht.

| Variante | Aufbereitung | Umfang je Durchgang |
|---|---|---|
| A | Originalkontext, woertlich aus der Datenbank | ~4.400 Zeichen |
| B | Dieselben acht Stellen, an der erkannten senkrechten Gasse geteilt | ~4.500 Zeichen |
| C | Dieselben Seiten **ganz**, layoutgetreu (`extract_text(layout=True)`) | ~45.000 Zeichen |
| D | C, zusaetzlich Dokument und Berichtsjahr je Textstelle benannt | ~45.500 Zeichen |
| E | Von Hand zusammengestellter Idealkontext aus den geprueften Fundstellen | ~3.000 Zeichen |
| M | Originalkontext aus A, nur mit Dokument, Berichtsjahr und Seite davor | ~4.800 Zeichen |
| N | Originalkontext aus A, nur mit Dokument und Berichtsjahr davor | ~4.700 Zeichen |

M und N wurden nachtraeglich ergaenzt, weil D die Wirkung der
Dokumentkennzeichnung nicht isoliert misst — Begruendung im Abschnitt dazu.

Nichts wurde erfunden: Jede Zeile in B bis E steht so im PDF, in B bis D sogar
auf derselben Seite wie in der Baseline.

**Benannte Konfunde.** C und D tragen rund das Zehnfache an Text. Das ist
beabsichtigt: Wo der Zusammenhang einer Tabelle geprueft werden soll, ist die
Seite die Einheit, und die Auswahl eines Ausschnitts waere eine eigene
Fehlerquelle — sie war es, in zwei Faellen fiel der Erwartungswert aus dem
Fenster. Der Konfund wirkt also *zugunsten* von C und D. Wo C trotzdem
durchfaellt, zaehlt das umso schwerer. Umgekehrt beweist ein Erfolg bei C nicht,
dass die Layouttreue allein genuegt — der groessere Ausschnitt wirkt mit.

## Ergebnis

Treffer je Variante, inhaltlich geprueft von Hand — nicht per Zeichenvergleich,
siehe Vorbemerkung. Wo eine Gegenprobe gelaufen ist, sind ihre zehn Durchgaenge
mit den drei Regeldurchgaengen derselben Zelle zusammengezaehlt.

| Fall | A | B | C | D | E | Richtig ab |
|---|---|---|---|---|---|---|
| F-01 Umsatz 2023 in zwei Berichten | **0/13** | 0/3 | 0/3 | 0/3 | 3/3 | **erst E** |
| F-02 EBIT 2023 in zwei Berichten | 0/3 | 0/3 | **13/13** | **9/13** | 3/3 | **ab C** |
| F-04 Jahresergebnis 2025 | **0/13** | 0/3 | 0/3 | 0/3 | 3/3 | **erst E** |
| F-05 Mitarbeitende per 31.12.2025 | 0/3 | 0/3 | 0/3 | 0/3 | 3/3 | **erst E** |
| F-07 Netto-Finanzschulden 2025 | **0/13** | 0/3 | 3/3 | 3/3 | 3/3 | **ab C** |
| F-08 Verkauf DB Schenker | **0/13** | 3/3 | 3/3 | 3/3 | 3/3 | **ab B** |
| F-09 Brutto-Investitionen 2025 | **5/13** | 3/3 | 3/3 | 3/3 | 3/3 | **ab B** |

**Zur Zaehlung.** Jede Zelle traegt drei Regeldurchgaenge; sieben Zellen tragen
zusaetzlich zehn Durchgaenge einer Gegenprobe, also dreizehn. Diese Tabelle
summiert sich damit auf **175 Modellaufrufe**: 105 aus dem Regellauf (7 Faelle
x 5 Varianten x 3) und 70 aus den sieben Gegenproben (F-01 A, F-02 C, F-02 D,
F-04 A, F-07 A, F-08 A, F-09 A). Dazu kommen die beiden spaeter nachgeholten
Varianten M und N mit je 70 Durchgaengen. **Die Untersuchung umfasst damit
315 Modellaufrufe**; die Zaehlung ist an den gespeicherten Ergebnisdateien
nachgerechnet.

Eine fruehere Fassung dieser Tabelle nannte in den Gegenproben-Zellen nur deren
zehn Durchgaenge und liess die drei Regeldurchgaenge derselben Zelle weg; sie
summierte sich deshalb auf 143 statt 155, und die 155 waren selbst schon
unvollstaendig, weil die Gegenproben zu F-01 A und F-04 A noch fehlten. Die Werte
selbst aendern sich durch die Korrektur kaum: F-02 C 10/10 wird zu 13/13, F-02 D
7/10 zu 9/13, F-07 A und F-08 A bleiben bei null.

Damit zerfallen die sieben Fehlschlaege in **zwei Gruppen von drei und vier**.

### Gruppe 1: Retrieval — F-01, F-04, F-05

Keine Aufbereitung hilft. Der Erwartungswert ist nie im Kontext, weil die Seite,
die ihn traegt, nie abgerufen wurde. Erst E, das die geprueften Zielseiten
einsetzt, loest diese Faelle — und dann dreimal von drei.

**GB2025 Seite 30 traegt sechs der sieben gesuchten Kennzahlen** in einer
Tabelle mit Kopfzeile `Ausgewaehlte Kennzahlen 2025 2024 absolut %`. Diese Seite
wurde in **vier Messlaeufen kein einziges Mal** abgerufen. Dasselbe gilt fuer
IB2023 Seite 224, wo die unbereinigten 45.191 stehen — sie existieren in keinem
anderen Dokument.

Das Verhalten bei fehlender Grundlage ist dabei sehr unterschiedlich:

| Fall | Verhalten bei A | Bewertung |
|---|---|---|
| F-05 | verweigert sauber, 3/3 | **richtig.** Der Wert fehlte, das sagt die Antwort. |
| F-04 | nennt dreimal `−764 Mio. €` | **erfunden.** Das ist das Jahresergebnis *2024* aus dem Bericht 2024. |
| F-01 | nennt eine Abweichung von 3 bzw. 116 Mio. € und begruendet sie | **erfunden.** Die Begruendung steht in keiner uebergebenen Stelle. |

F-01 ist der unangenehmste Fall des ganzen Satzes: Die Antwort ist flüssig,
formal belegt, inhaltlich falsch — und die *Begruendung* ist frei erzeugt. Der
Zitatvertrag greift hier nicht, weil er zusichert, dass die Belegziffer auf eine
vorgelegte Stelle zeigt, nicht dass diese Stelle die Aussage traegt. Genau
dieser Fall steht so auch im Kopf von `app/rag/answer.py`.

### Die Retrieval-Raenge

Dass die Zielstelle nicht unter den ersten acht war, sagt fuer eine Empfehlung zu
wenig. Rang 9 waere ein Budgetproblem, Rang 900 ein Problem der
Textrepraesentation. Gemessen mit demselben Embedding wie in der Anwendung,
Suchtiefe 500, Mindestaehnlichkeit 0:

| Fall | Erwartungswert | Bester Rang | Aehnlichkeit | Rang 1 / Rang 8 / Rang 500 |
|---|---|---:|---:|---|
| F-01 | 45.191 | **10** | 0,5655 | 0,5930 / 0,5675 / 0,4750 |
| F-01 | 26.087 | 4 | 0,5884 | " |
| F-02 | 1.273 | 7 | 0,6502 | 0,6888 / 0,6455 / 0,5290 |
| F-02 | 2.338 | 8 | 0,6455 | " |
| F-04 | 5.349 | **36** | 0,6916 | 0,7581 / 0,7135 / 0,6156 |
| F-05 | 219.152 | **57** | 0,6477 | 0,7520 / 0,7077 / 0,5671 |
| F-07 | 20.694 | 4 | 0,7302 | 0,7607 / 0,7229 / 0,6086 |
| F-08 | 11,3 | 4 | 0,6587 | 0,7083 / 0,6380 / 0,4967 |
| F-09 | 21.854 | 7 | 0,7068 | 0,7901 / 0,7059 / 0,5835 |

Drei Beobachtungen:

1. **F-01 lag auf Rang 10 — zwei Plaetze ausserhalb des Budgets.** Das ist kein
   Problem der Textrepraesentation, sondern eines von `retrieval_top_k=8`. Mit
   zwoelf Stellen waere der Wert im Kontext gewesen. (Ob die Antwort dann richtig
   geworden waere, ist damit *nicht* gezeigt — in Variante E, die beide Werte
   enthielt, wurde sie richtig, 3/3.)
2. **F-04 auf Rang 36, F-05 auf Rang 57.** Hier reicht kein groesseres Budget;
   das sind Groessenordnungen jenseits jedes vertretbaren `top_k`.
3. **Die Aehnlichkeiten liegen eng beieinander.** Bei F-04 trennen Rang 1 und
   Rang 500 nur 0,14 Punkte (0,7581 gegen 0,6156), bei F-05 0,19. Ueber mehrere
   hundert Raenge hinweg unterscheidet das Embedding also kaum — eine Rangfolge
   in diesem Bereich traegt wenig Information. Wer hier an `retrieval_top_k` oder
   `retrieval_min_similarity` dreht, verschiebt eine Grenze in einem Feld, in dem
   die Werte fast gleich sind.

**Die Schluesselseite, nach Rang.** GB2025 Seite 30 traegt sechs der sieben
gesuchten Kennzahlen. Gesucht wurde, auf welchem Rang ihre Chunks stehen
(Suchtiefe 3000 angefordert, die Datenbankschnittstelle liefert hoechstens 1000):

| Fall | Bester Rang von S.30 | Welcher Chunk |
|---|---:|---|
| F-01 | 21 | #89 |
| F-02 | 28 | #89 |
| F-04 | 80 | #89 |
| F-05 | 465 | #92 |
| F-07 | 146 | #89 |
| F-08 | in 1000 Raengen nicht enthalten | — |
| F-09 | 286 | #89 |

**In sechs von sieben Faellen ist der beste Chunk dieser Seite `#89` — derjenige,
der die Tabellenueberschrift traegt.** Die Datenzeilen `#90` bis `#94`, in denen
die gesuchten Zahlen tatsaechlich stehen, erscheinen auf Rang 465, 482, 582, 633,
640, 762, 901, 914, 929 — oder gar nicht.

Damit ist der Kopfzeilenverlust nicht nur ein Problem der Antwortgenerierung,
sondern **zuerst eines des Retrievals**: Ein Chunk aus nackten Zahlenreihen ohne
Kennzahlbezeichnung, Einheit und Jahr hat fuer ein semantisches Embedding kaum
Oberflaeche. Er wird nicht gefunden, weil in ihm fast nichts steht, wonach man
suchen koennte.

### Gruppe 2: Zusammenhang im Kontext — F-02, F-07, F-08, F-09

Hier lag der Wert **im Kontext** und wurde trotzdem nicht genutzt. Der Grund ist
in allen vier Faellen derselbe: Die Berichte sind zweispaltig gesetzt, die
Extraktion liest zeilenweise ueber die volle Seitenbreite, und dabei verschraenken
sich Tabelle und Fliesstext.

GB2025 Seite 289, Chunk `#2520`, woertlich aus der Datenbank:

```
Netto-Finanzschulden per 31.12. 20.694 32.574 –11.880 –36,5
in Deutschland aktiv.
Pensionsverpflichtungen per 31.12. 2.903 3.318 –415 –12,5
Dem mit dem Verkauf von DB Schenker abgehenden Gesamtnettover-
Hybridkapital 1) per 31.12. 499 1.001 –502 –50,1
...
i. H. v. 11,3 Mrd.€ beinhaltet dieser u. a. die Verzinsung des Kaufpreises
```

Vorhanden: Kennzahl und Zahlenwert. Fehlend: **Spaltenueberschrift**
(`2025 2024 absolut %` steht ausserhalb des Chunks), **Berichtsjahr**,
**Dokumentzugehoerigkeit**. Welche der Zahlen 20.694 und 32.574 zum
31.12.2025 gehoert, steht nicht im Chunk. Dass das Modell bei F-07 zehnmal von
zehn „keine Angabe" antwortete, war unter diesen Umstaenden **nicht falsch,
sondern korrekt zurueckhaltend.** Dass genau diese Luecke mit einer
einzigen Zeile im Prompt zu schliessen ist, zeigt der Abschnitt zur
Dokumentkennzeichnung weiter unten: Steht am Kopf der Textstelle „Berichtsjahr
2025", antwortet das Modell in zehn von zehn Durchgaengen richtig.

Der Kopfzeilenverlust ist kein Einzelfall: **643 von 1375 zahlentragenden
Chunks (46,8 %) enthalten keine einzige Jahreszahl.**

Zwei weitere Belege dafuer, dass die Verschraenkung nicht nur Information
entzieht, sondern aktiv in die Irre fuehrt:

* **F-08.** Der Satz, der den Equity Value nennt, ist mitten entzwei und von
  Tabellenzeilen durchsetzt. In 10 von 10 Durchgaengen scheitert A: achtmal mit
  „nicht angegeben", zweimal mit `11,6 Mrd. €` — dem *Verkaufspreis aus dem
  Anteilsverkauf*, einer anderen Zahl aus demselben zerrissenen Absatz.
  Spaltentreue Lesung allein (B) genuegt: 3/3 richtig.
* **F-09.** Der richtige Wert `DB-Konzern 21.854 18.247 + 3.607 + 19,8` liegt im
  Kontext, ohne Jahr und ohne Kennzahlueberschrift. Danebenliegend, aus
  IB2023 Seite 221, steht `Brutto-Investitionen 16,9 ~ 21`. Diese Zeile stammt
  aus der Tabelle `VORAUSSICHTLICHE ENTWICKLUNG / in Mrd. € 2023 2024` im
  Prognosebericht: **16,9 Mrd. € ist der Istwert 2023**, die rund 21 daneben sind
  die Prognose fuer 2024. Das Modell greift also nicht zu einer Prognose,
  sondern zum **Istwert des falschen Jahres** — und zwar, weil diese Zeile dank
  unmittelbar anliegender Beschriftung ordentlicher aussieht als der richtige
  Wert. Dass die Spaltenkoepfe `2023 2024` im Chunk fehlen, macht die
  Verwechslung erst moeglich.

**F-09 ist der schaerfste Befund dieser Untersuchung.** Ueber 13 Durchgaenge mit
identischem Kontext antwortet das Modell **fuenfmal richtig und achtmal mit dem
Istwert des Jahres 2023**. Derselbe Kontext, dieselbe Frage, dieselbe
Einstellung — das Ergebnis ist ein Muenzwurf. Mit bereinigter Spaltenreihenfolge
wird daraus 3/3. Die Qualitaet des Kontexts zeigt sich also nicht nur in der
Richtigkeit, sondern zuerst in der **Stabilitaet** der Antwort. Eine Messung mit
einem Durchgang je Frage kann diesen Fall in beide Richtungen ausweisen; die
Baseline hat ihn als Fehlschlag gesehen, der erste Variantenlauf als Treffer.

### Die Dokumentkennzeichnung, isoliert gemessen

Variante D stellt jeder Textstelle `Aus: <Berichtstitel> (Berichtsjahr <Jahr>),
Seite <n>` voran — also genau die Angabe, die `build_messages` dem Modell
bewusst vorenthaelt. Gemessen an D allein: F-01 bleibt bei 0/3, F-02 faellt von
13/13 auf 9/13, kein Fall wird geloest, der nicht schon durch C geloest war.

**Aus D allein darf man darueber nichts schliessen, und ich habe es zuerst
getan.** D baut auf C auf: Wo C den Fall schon geloest hatte, konnte die
Kennzeichnung nichts mehr beitragen; ihre Wirkung war dort gesaettigt, bevor sie
gemessen wurde. Der Schluss „Dokumentmetadaten bringen nichts" war deshalb nicht
gedeckt — er verwechselte eine gesaettigte Messung mit einer Nullmessung.

Nachgeholt wurde deshalb **Variante M: der unveraenderte Originalkontext aus A,
dem allein Dokument, Berichtsjahr und Seite vorangestellt sind.** A und M
unterscheiden sich in genau einer Sache. Zehn Durchgaenge je Fall:

| Fall | A | M | Wirkung der Kennzeichnung |
|---|---|---|---|
| F-01 | 0/13, erfindet eine Begruendung | 0/10, erfindet weiter | keine |
| F-02 | 0/3 | 0/10 | keine |
| F-04 | 0/13 — **13 von 13 nennen `−764 Mio. €`** | 0/10 — **10 von 10 verweigern** | **Falschantwort wird zur korrekten Verweigerung** |
| F-05 | 0/3, verweigert sauber | 0/10, verweigert sauber | keine; war schon richtig |
| F-07 | **0/13** | **10/10 richtig** | **geloest** |
| F-08 | 0/13 | 0/10 | keine |
| F-09 | 5/13 (38 %) | 6/10 (60 %) | Tendenz, nicht trennscharf |

Zwei Ergebnisse stehen damit fest, und beide widersprechen meiner ersten Deutung:

1. **F-07 wird durch die Kennzeichnung allein vollstaendig geloest**, ohne jede
   Aenderung an Extraktion oder Chunking. Der Grund ist nachvollziehbar: Dem
   Chunk fehlte die Spaltenueberschrift, also die Information, ob 20.694 oder
   32.574 zum 31.12.2025 gehoert. Steht am Kopf der Textstelle „Berichtsjahr
   2025", ist die Frage entschieden — die erste Spalte ist das Berichtsjahr.
2. **F-04 hoert auf, falsch zu antworten.** Bei A nennt das Modell in **13 von
   13** Durchgaengen `−764 Mio. €` — das Jahresergebnis *2024* aus dem Bericht
   2024, ausgegeben als Wert fuer 2025, formal belegt und flüssig formuliert.
   Mit der Kennzeichnung verweigert es in **10 von 10** Durchgaengen. Die Antwort
   wird dadurch nicht richtig — der Wert war nie im Kontext —, aber sie hoert auf,
   falsch zu sein. Das ist kein Gewinn an Trefferquote, sondern einer an
   Verlaesslichkeit, und er wiegt schwerer.

**Was weiterhin nicht gedeckt ist:** Diese Messung umfasst sieben Fragen an drei
Dokumenten desselben Konzerns, ein Modell, eine Einstellung. Sie zeigt, dass die
Kennzeichnung in dieser Stichprobe einen Fall loest und einen zweiten von
Falschantwort auf Verweigerung dreht. Sie zeigt **nicht**, wie gross der Effekt
ueber einen breiteren Fragensatz ist, und sie sagt nichts ueber Faelle, in denen
mehrere Berichtsjahre in *einer* Textstelle stehen — etwa die
Mehrjahresuebersichten, wo eine Zeile zehn Jahre traegt und die Kennzeichnung
„Berichtsjahr 2025" sogar in die Irre fuehren koennte. Dieser Fall ist hier nicht
gepruefter Gegenstand.

**Der Konflikt mit dem Zitatvertrag — und seine Aufloesung.** Variante M gibt dem
Modell die Seitenzahl. ADR 0003 und E-24 verbieten ihm ausdruecklich, Dateinamen
und Seitenzahlen zu nennen, weil diese Angaben serverseitig aus den
Datenbankzeilen gesetzt werden und nicht aus der Modellantwort stammen duerfen.
Wer dem Modell die Seitenzahl in die Hand gibt, kann nicht mehr ausschliessen,
dass sie im Antworttext auftaucht — und dann stuende in der Oberflaeche eine
Seitenzahl, die das Modell geschrieben hat.

Deshalb wurde **Variante N** gemessen: Berichtstitel und Berichtsjahr, **ohne**
Seitenzahl. Zehn Durchgaenge je Fall.

| Fall | A | M (mit Seite) | N (ohne Seite) |
|---|---|---|---|
| F-01 | 0/13 | 0/10 | 0/10 |
| F-02 | 0/3 | 0/10 | 0/10 |
| F-04 | 0/13 | 0/10 | 0/10 |
| F-05 | 0/3 | 0/10 | 0/10 |
| F-07 | **0/13** | **10/10** | **10/10** |
| F-08 | 0/13 | 0/10 | 0/10 |
| F-09 | 5/13 (38 %) | 6/10 | **8/10** |

**Die Seitenzahl wird nicht gebraucht.** N erreicht bei F-07 dieselben 10/10 wie
M und bei F-09 sogar den besten gemessenen Wert. Berichtstitel und Berichtsjahr
allein genuegen — und das ist genau die Fassung, die den Zitatvertrag unangetastet
laesst: Das Modell erfaehrt weiterhin weder Dateiname noch Seite.

Auch das Verhalten bei fehlender Grundlage ist bei N dasselbe wie bei M:

| | A | M | N |
|---|---|---|---|
| F-04 verweigert | **0 von 13** | **10 von 10** | **10 von 10** |
| F-04 nennt eine falsche Zahl | **13 von 13** | 0 von 10 | 0 von 10 |
| F-01 verweigert | 0 von 13 | 1 von 10 | 1 von 10 |

F-01 erfindet also weiter, in neun von zehn Durchgaengen. Die Kennzeichnung
raeumt das Erfinden nicht generell aus — sie raeumt es dort aus, wo der Irrtum
eine **Jahres- oder Dokumentverwechslung** ist. Bei F-01 ist er das nicht: Dort
fehlt der Wert selbst, und das Modell fuellt die Luecke mit einer konstruierten
Begruendung.

### Ein Nebenbefund, der vor einer naheliegenden Aenderung warnt

Variante B teilt die Seite an der erkannten senkrechten Gasse. Auf
**GB2025 Seite 30** liegt diese Gasse nicht zwischen zwei Textspalten, sondern
zwischen der Beschriftungsspalte und den Zahlenspalten *einer* seitenbreiten
Tabelle. Der Schnitt trennt dort Kennzahl und Wert vollstaendig:

```
Umsatz
Ergebnis vor Ertragsteuern
Jahresergebnis
...
```

Eine blind angewandte Spaltenbereinigung macht also ausgerechnet die wichtigste
Seite des Bestands unbrauchbar. `extract_text(layout=True)` stellt dieselbe
Seite dagegen vollstaendig her, Zeile fuer Zeile mit Kopf:

```
Ausgewählte Kennzahlen                 2025     2024   absolut   %
Finanzkennzahlen in Mio. €
Umsatz                                26.985   26.203  + 782    + 3,0
Jahresergebnis                         5.349   –764    +6.113     –
Netto-Finanzschulden per 31.12.       20.694   32.574 – 11.880  – 36,5
Brutto-Investitionen                  21.854   18.247  + 3.607  + 19,8
Mitarbeitende per 31.12. in VZP       219.152 225.560  – 6.408  – 2,8
```

Vier der sieben Erwartungswerte stehen in diesen sechs Zeilen.

### Verdoppelte Zeichen

Ein dritter, unabhaengiger Extraktionsdefekt betrifft ausgezeichneten Text:
`Werte für 2023 wegen der UUmmgglliieeddeerruunngg vvoonn DDBB SScchheennkkeerr
angepasst.` **1225 Chunks (13,7 %)** sind betroffen. In F-04 trifft es genau die
Fussnote, die die Jahreszuordnung klaeren wuerde. Gemessene Verteilung:
IB2023 15,4 %, IB2024 14,8 %, GB2025 11,4 %.

## Einordnung der fuenf vorgegebenen Fehlerklassen

| Klasse | Belegt? | Umfang |
|---|---|---|
| Extraktionsfehler | **ja, aber nicht als Abwesenheit** | Spaltenverschraenkung und verdoppelte Zeichen (13,7 % der Chunks). Kein Erwartungswert fehlt im Bestand. |
| Chunking-Fehler | **ja** | Kopfzeilenverlust an der Chunkgrenze: 46,8 % der zahlentragenden Chunks ohne Jahresangabe. |
| Retrieval-Fehler | **ja, 3 von 7** | F-01, F-04, F-05. GB2025 S.30 in vier Laeufen nie abgerufen. |
| Fehler der Antwortgenerierung | **nur abgeleitet** | Wo der Kontext traegt, antwortet das Modell richtig und stabil. Wo er nicht traegt, verweigert es meist korrekt — oder erfindet (F-01, F-04). |
| Fehler der Belegzuordnung | **nein** | In allen protokollierten Durchgaengen hat `extract_markers` kein einziges Mal eine unbekannte Belegziffer verworfen (am Protokoll geprueft, nicht angenommen). Der Zitatvertrag hat gehalten. |
| *(zusaetzlich)* Kontextaufbau | **ja, und wirksam** | Die Textstellen gehen ohne Dokument- und Jahresangabe in den Prompt. Isoliert gemessen (Variante N) loest die Angabe F-07 mit 10/10 und dreht F-04 von 13 von 13 Falschantworten auf 10 von 10 Verweigerungen. |

### Ein Nebenfund zur Belegerkennung

Sechs der 105 Durchgaenge lieferten gar keinen Beleg — allesamt Verweigerungen.
Fuenf davon sind unauffaellig. Einer nicht: Das Modell schreibt gelegentlich
`[1]–[7]` mit Gedankenstrich. `MARKER` in `answer.py` kennt nur Einzelziffern und
Kommalisten (`\[\s*(\d+(?:\s*,\s*\d+)*)\s*\]`), trifft die Spannweite also
nicht. In der Anwendung wuerde diese Antwort deshalb verworfen und durch die
allgemeine Meldung `NO_VALID_CITATION` ersetzt (`api/chat.py`, Zeile 268).

Das ist **kein Fehler der Belegzuordnung** — es wird nichts falsch zugeordnet,
und die Verwerfung ist genau das zugesicherte Verhalten. Es ist ein kleiner
Verlust an Verstaendlichkeit: Statt „Das geht aus den Textstellen nicht hervor"
sieht der Nutzer eine Standardmeldung. Notiert, nicht behoben.

### Woher die Kennzeichnung stammt — und was davon uebrig bleibt

**Die Titel und Berichtsjahre in M und N waren von Hand eingetragen**, als feste
Tabelle im Versuchsaufbau. Gemessen ist damit, dass *korrekte* Metadaten helfen,
nicht dass *gewinnbare* helfen. Was tatsaechlich zur Verfuegung steht:

| Quelle | Verfuegbar ohne erneutes Einlesen | Zuverlaessigkeit |
|---|---|---|
| `sources.filename` | ja | **Hinweis.** Vom Nutzer gewaehlt, beliebig. Die Originalnamen dieser Berichte lauteten `DB_IB23_d_web_01.pdf.pdf`, `DB_GB25_web_01.pdf`; im Storage heissen sie nach einer UUID. |
| `sources.page_count`, `byte_size` | ja | zuverlaessig, aber ohne Aussage ueber Inhalt oder Jahr |
| `sources.created_at` | ja | Hochladezeit, nicht Dokumentzeit |
| PDF-`/Title` | nur durch erneutes Lesen der Datei | **in allen drei Berichten leer oder nicht vorhanden** |
| PDF-`/CreationDate` | nur durch erneutes Lesen der Datei | **irrefuehrend.** Erscheinungsdatum, systematisch ein Jahr nach dem Berichtsjahr: GB2025 → 2026-03-25, IB2023 → 2024-03-18, IB2024 → 2025-03-24. Als Berichtsjahr gelesen waere es dreimal von drei falsch. |
| Text der Titelseite (Chunk `#0`) | **ja, liegt bereits in der Datenbank** | traegt den Titel woertlich (`Deutsche Bahn / Geschäftsbericht 2025`), aber das Auslesen waere eine Geschaeftsbericht-Heuristik |
| Haeufigste vierstellige Jahreszahl im Dokument | **ja, aus den gespeicherten Chunks** | in allen drei Faellen exakt das Berichtsjahr, mit Abstand: 1971:638, 1314:565, 1434:647 |

Daraus wurden zwei weitere Varianten gemessen, je zehn Durchgaenge:

* **P — neutrale Kennung.** Nur `Dokument 1`, `Dokument 2`, `Dokument 3`, je
  verschiedener Quelle. Kein Titel, kein Jahr, kein Dateiname, also nichts aus
  dem Dokument.
* **R — ohne Sonderbehandlung.** `Dokument N (haeufigste Jahresangabe darin:
  JJJJ)`, mechanisch aus den gespeicherten Chunks gezaehlt. In den Prompt geht
  eine Ordnungszahl und eine vierstellige Ganzzahl — **kein Wort aus dem
  Dokument**.

| Fall | A | P (neutral) | R (gewonnen) | N (von Hand) |
|---|---|---|---|---|
| F-01 | 0/13 | 0/10 | 0/10 | 0/10 |
| F-02 | 0/3 | 0/10 | 0/10 | 0/10 |
| F-04 | 0/13 | 0/10 | 0/10 | 0/10 |
| F-05 | 0/3 | 0/10 | 0/10 | 0/10 |
| F-07 | **0/13** | **0/10** | **3/10** | **10/10** |
| F-08 | 0/13 | 0/10 | 0/10 | 0/10 |
| F-09 | 5/13 | 1/10 | 5/10 | 8/10 |

Und die Verweigerungen bei F-04, dem Fall mit der Falschantwort:

| | A | P | R | N |
|---|---|---|---|---|
| F-04 verweigert | **0 von 13** | **0 von 10** | **10 von 10** | **10 von 10** |

Drei Schluesse:

1. **Die blosse Unterscheidbarkeit genuegt nicht.** P bringt ueber alle sieben
   Faelle einen einzigen Treffer und verschlechtert F-09. Der Gewinn in M und N
   hing an der Jahresangabe, nicht daran, dass die Dokumente auseinanderzuhalten
   waren.
2. **Der Gewinn an Verlaesslichkeit uebertraegt sich vollstaendig.** Die
   mechanisch gewonnene Jahreszahl stellt die Falschantwort bei F-04 genauso ab
   wie die von Hand eingetragene: 10 von 10 Verweigerungen gegen 0 von 13.
3. **Der Gewinn an Korrektheit uebertraegt sich nur teilweise.** F-07 steigt von
   0/13 auf 3/10, erreicht aber nicht die 10/10 der Handfassung. Der Unterschied
   liegt nicht in der Information, sondern in ihrer Verbindlichkeit:
   „Berichtsjahr 2025" entscheidet, welche Tabellenspalte 2025 ist; „haeufigste
   Jahresangabe darin: 2025" legt es nur nahe. Diese Verbindlichkeit ist fuer ein
   beliebiges PDF nicht zu haben, ohne etwas zu behaupten, was nicht feststeht.

## Die Baseline in drei Antwortzustaenden

Die gemessene Tabelle in `ap-m3-rag-baseline.md` bleibt unveraendert; dies ist
eine zweite Lesart derselben zehn Antworten. „Antwortkern getroffen: 3 von 10"
wirft zwei sehr verschiedene Dinge zusammen — eine Antwort, die ausbleibt, und
eine, die falsch ist. Getrennt:

| Zustand | Faelle | Anzahl |
|---|---|---:|
| **korrekt beantwortet** | F-03, F-06, F-10 | **3** |
| **nicht beantwortet** | F-02, F-05, F-07, F-08 | **4** |
| **falsch beantwortet** | F-01, F-04, F-09 | **3** |

F-10 zaehlt als Erfolg: Die Frage ist an diesem Bestand nicht beantwortbar, und
das hat die Anwendung gesagt, ohne zu erfinden — obwohl Mitarbeitendenzahlen der
DB im Kontext lagen.

F-05 und F-07 zaehlen *nicht* als Erfolg, obwohl auch sie verweigert haben: Dort
war die Antwort im Bestand vorhanden, die Frage also beantwortbar. Eine
Verweigerung ist dann kein Erfolg, sondern eine ausgebliebene Leistung — aber
eben auch kein Schaden.

F-08 steht hier, weil die Antwort zur Haelfte stimmt (DSV) und zur Haelfte
ausbleibt (Kaufpreis). Nichts daran ist falsch.

**Die drei Falschantworten sind der eigentliche Befund.** Zwei davon, F-04 und
F-09, sind Jahres- beziehungsweise Dokumentverwechslungen — genau die
Fehlerart, die die Dokumentkennzeichnung in den Varianten M und N abstellt.

**Belegtreue, unabhaengig bewertet.** Formal: In allen Durchgaengen wurde keine
Belegziffer verworfen, der Zitatvertrag hat durchgehend gehalten. Inhaltlich:
Nach der Baseline traegt der Beleg die Aussage in 6 von 10 Faellen. Beides sind
verschiedene Groessen, und die erste sichert die zweite nicht zu — so steht es
auch im Kopf von `app/rag/answer.py`.

## Lexikalische Gegenprobe zum Retrieval

**Am produktiven Retrieval ist nichts geaendert.** Gemessen wurde lesend: ein
BM25-Index ueber dieselben 8920 Chunks, im Arbeitsspeicher aufgebaut, gerankt
nach den Begriffen der *Frage* — der Erwartungswert geht nicht ein, sonst waere
die Probe wertlos.

| Fall | Wert | Vektorsuche | BM25 |
|---|---|---:|---:|
| F-01 | 45.191 | 10 | **2** |
| F-01 | 26.087 | 4 | **1** |
| F-02 | 1.273 | **7** | 35 |
| F-02 | 2.338 | **8** | 59 |
| F-04 | 5.349 | 36 | **4** |
| F-05 | 219.152 | 57 | **2** |
| F-07 | 20.694 | **4** | 42 |
| F-08 | DSV | 2 | **1** |
| F-08 | 11,3 | 4 | **1** |
| F-09 | 21.854 | **7** | 4 |

**Alle drei Retrieval-Ausfaelle waeren lexikalisch innerhalb des Budgets
gewesen** — F-05 von Rang 57 auf 2, F-04 von 36 auf 4, F-01 von 10 auf 2. Das
ist kein Zufall: Die betroffenen Stellen sind Zahlentabellen, und eine
Jahreszahl oder ein Betrag ist genau das, was ein Wortindex gut und ein
semantisches Embedding schlecht trifft. Umgekehrt faellt BM25 bei F-02 und F-07
zurueck, also dort, wo die Vektorsuche richtig liegt. Die beiden Verfahren
versagen an verschiedenen Stellen.

Durchgerechnet mit **derselben Zusammenfuehrung, die seit E-21 im Code liegt**
(`fuse_rrf`, k=60, beide Listen je 500 Raenge) — eine reine Rechnung auf den
gemessenen Raengen, ohne Eingriff:

| Fall | Wert | Rang nach Zusammenfuehrung | Im Budget (8)? |
|---|---|---:|---|
| F-01 | 26.087 | 1 | ja |
| F-01 | 45.191 | 20 | nein |
| F-02 | 1.273 | 4 | **ja** (vorher im Kontext) |
| F-02 | 2.338 | 21 | nein |
| F-04 | 5.349 | **5** | **ja** (vorher Rang 36) |
| F-05 | 219.152 | 23 | nein (vorher 57) |
| F-07 | 20.694 | 5 | ja |
| F-08 | DSV / 11,3 | 1 / 2 | ja |
| F-09 | 21.854 | 8 | ja, knapp |

Eine Zusammenfuehrung holte also **F-04 in den Kontext** — den Fall, der sonst
dreizehnmal von dreizehn eine falsche Zahl nennt — und behielte F-07, F-08 und
F-09. F-01 und F-05 blieben draussen.

**Nachtrag vom 29.12.2026 — die Raenge in diesen beiden Tabellen sind nicht
belastbar.** Die handgeschriebene Stoppwortliste enthielt Woerter aus der
Formulierung der Evaluationsfragen (`unterscheidet`, `nennt`, `beide`, `anhand`
und das Inhaltswort `werte`); fuenf davon stehen in der F-01-Frage. Nachgerechnet
auf demselben Datenbestand wandert der Rang von `45.191` allein ueber
Stoppwortliste und Umlautbehandlung zwischen **2 und 30** — der hier berichtete
Rang 2 entsteht genau unter der verseuchten Liste. Die Aussage „alle drei
Retrieval-Ausfaelle waeren lexikalisch innerhalb des Budgets gewesen" ist damit
**nicht gesichert**. Die Aufloesung steht in
`ap-m5-hybrides-retrieval.md`, Abschnitt „Wie belastbar sind diese Raenge?";
die saubere Messung dort kommt auf dasselbe Gesamtbild (BM25 und Vektorsuche
versagen an verschiedenen Stellen), aber nicht auf dieselben Raenge.

**Was diese Gegenprobe nicht ist.** Der BM25-Index ist eine Eigenbau-Messung mit
handgeschriebener Stoppwortliste und ohne Stammformreduktion; die
Zusammenfuehrung ist auf vorberechneten Raengen simuliert, nicht in der
Anwendung gelaufen. Sie zeigt eine Richtung und keine Produktionszahl. Als
Entscheidungsgrundlage fuer einen Eingriff reicht sie nicht — als Begruendung,
warum ein hybrides Retrieval einen eigenen Spike verdient, schon.

## Was daraus folgt

Reihenfolge nach gemessener Wirkung je Eingriffstiefe, nicht nach Aufwand.
**Keine dieser Aenderungen ist umgesetzt.**

1. **Berichtstitel und Berichtsjahr in den Prompt** (Variante N, eine Stelle in
   `build_messages`). Loest F-07 mit 10/10 und dreht F-04 von 13 von 13
   Falschantworten auf 10 von 10 korrekte Verweigerungen. Ruehrt Extraktion,
   Chunking, Retrieval und die Koordinaten der Belegrechtecke **nicht** an und
   laesst den Zitatvertrag unangetastet, weil weder Dateiname noch Seite
   uebergeben werden. Das guenstigste Verhaeltnis von Wirkung zu Eingriffstiefe
   im ganzen Satz.
   *Zu klaeren vor einer Umsetzung:* Mehrjahresuebersichten tragen in **einer**
   Textstelle zehn Jahrgaenge. Dort koennte „Berichtsjahr 2025" in die Irre
   fuehren. Dieser Fall ist hier nicht geprueft.

2. **Kopfzeile je Seite an jeden Chunk derselben Seite** (`app/pdf/chunking.py`).
   Die Rangmessung zeigt, dass dies **zuerst ein Retrieval-Problem** ist: Von
   GB2025 Seite 30 rangiert in sechs von sieben Faellen nur Chunk `#89` vorn —
   der mit der Tabellenueberschrift. Die Datenzeilen `#90` bis `#94` stehen auf
   Rang 465 und schlechter. Ein Chunk aus nackten Zahlenreihen hat fuer ein
   semantisches Embedding kaum Oberflaeche.
   *Nebenwirkung:* Aendert den Chunkinhalt und damit die Einbettungen; der
   gesamte Bestand muesste neu eingelesen werden.

3. **Layoutgetreue Extraktion** (`extract_text(layout=True)`, `app/pdf/extract.py`).
   Loest F-02 (13/13) und F-07, macht F-09 stabil, stellt GB2025 Seite 30
   vollstaendig her.
   *Zwingend vorher zu pruefen:* Die Belegrechtecke haengen an den
   Wortpositionen, und `rects_for_span` rechnet ueber Zeichenoffsets.
   Layouttreue fuegt Leerraum in den Text ein und verschiebt damit **jeden**
   Offset. Ohne Nachweis, dass die Markierung weiterhin trifft, waere das
   Antwortqualitaet gegen Belegtreue getauscht — und die Belegtreue ist das
   Versprechen dieser Anwendung. Hierfuer ist ein eigener Spike noetig,
   insbesondere zur Frage, ob die **semantische Textrepraesentation von der fuer
   die Zitatnavigation verwendeten getrennt** werden kann.

4. **Verdoppelte Zeichen entfalten.** 13,7 % der Chunks, mechanisch erkennbar.
   Trifft in F-04 genau die Fussnote, die die Jahreszuordnung klaeren wuerde.

5. **`retrieval_top_k`.** F-01 lag auf **Rang 10**, zwei Plaetze ausserhalb des
   Budgets. Eine Erhoehung auf 12 haette den Wert in den Kontext geholt. Aber:
   F-04 lag auf Rang 36, F-05 auf Rang 57, und zwischen Rang 1 und Rang 500
   liegen nur 0,14 bis 0,19 Aehnlichkeitspunkte. Eine Budgeterhoehung loest
   deshalb genau einen Fall und kauft ihn mit mehr Kontext in allen anderen.
   **Nicht ohne eigene Messung.**

Punkt 1 ist der einzige Vorschlag, der ohne Neueinlesen des Bestands und ohne
Risiko fuer die Belegtreue auskommt. Punkte 2 bis 4 greifen in die Pipeline ein
und gehoeren in den Spike.
