# AP-M4 — Textstellen mit und ohne Herkunftsangabe

**Status:** Einmalige Messung vom 31.12.2026, Bestand und Suche wie auf Stand
`d73d682`. Das Messskript ist nicht eingecheckt.

**Ergebnis:** Eingebaut ist die Fassung mit **Dateiname und Seite**. Sie beseitigt
den Fehler, um den es ging: Ein Programm aus dem Bericht 2024 wird nicht mehr dem
Jahr 2025 zugeschrieben (0 von 60 Antworten statt 11 von 30). Vollstaendiger wird
die Antwort dadurch **nicht**. In 45 von 60 Antworten fehlt das Programm von 2024
ganz.

## Anlass

Christoph fragte im Chat: „Welches Förderprogramm für Führungskräfte gab es in den
Jahren?" Die Antwort datierte „Volles Funktionieren" auf 2025. Das Programm steht im
Bericht 2024 auf Seite 22, der Bericht 2025 nennt es nirgends. Beide Belege waren
formal gueltig. Das Jahr 2024 steht in der Textstelle selbst, das Modell uebertrug
trotzdem 2025 aus einer anderen. Dass beide aus verschiedenen Berichten stammen, war
im Prompt nicht zu sehen.

## Die drei Fassungen

| Fassung | Vor jeder Textstelle | Zusatzregel im Systemprompt |
|---|---|---|
| ohne | `[5]` | keine |
| **Name (eingebaut)** | `[5] (Quelle: DB_IB24_d_web_01.pdf, Seite 22)` | Regel 6: Angaben aus verschiedenen Dokumenten nicht zu einer Aussage zusammenfuehren, sondern getrennt nennen, jede mit Zeitraum und Beleg |
| Buchstabe | `Aus Dokument C:` und `[5]` | wie Regel 6, dazu: die Buchstaben nicht in der Antwort nennen |

Die Buchstaben sind geprueft, weil sie den Zitatvertrag aus ADR 0003 im Wortlaut
erhalten haetten.

## Aufbau

* **13 Fragen:** die zwoelf aus AP-M3 und Christophs Frage mit dem echten
  Gespraechsverlauf. Je acht Textstellen, fest aus der Suche der Anwendung
  uebernommen, also in allen Fassungen dieselben.
* **560 Antworten** von `gpt-6-luna` mit `low`, keine Fehler. Zehn je Frage und
  Fassung, mehr bei den beiden Fragen, die sich unterschieden.
* Der eingebaute Prompt ist in allen 13 Faellen zeichengleich mit dem gemessenen.
* **Regel, festgelegt vor dem ersten Lauf ohne und mit Name:** Eingebaut wird nur,
  wenn Christophs Frage besser wird, keine Frage aus AP-M3 schlechter und falsche
  Zahlen nicht haeufiger. Der Vergleich mit den Buchstaben kam spaeter dazu und
  hatte keine solche Regel.

## Christophs Frage

| | ohne | Name | Buchstabe |
|---|---:|---:|---:|
| **Programm von 2024 faelschlich auf 2025 datiert** | 11 von 30 | **0 von 60** | 7 von 60 |
| beide Programme mit richtigem Jahr | 5 von 30 | 15 von 60 | **35 von 60** |
| Programm von 2024 fehlt | 14 von 30 | 45 von 60 | 18 von 60 |

* **Das falsche Jahr verschwindet nur mit dem Namen.** Der Abstand zu den Buchstaben
  ist mit 0 zu 7 klein, aber kaum Zufall (p = 0,013).
* **Der Name macht die Antwort vorsichtiger, nicht vollstaendiger.** Aus falsch
  datierten Antworten werden ueberwiegend solche, die 2024 weglassen. Der Anteil
  richtiger und vollstaendiger Antworten steigt nicht nachweisbar (p = 0,43).
* **Mit Buchstaben ist die Antwort deutlich oefter vollstaendig** (p < 0,001), dafuer
  in etwa jeder neunten falsch und belegt.

Eingebaut ist der Name, weil eine falsche Aussage mit Beleg schwerer wiegt als eine
fehlende. Der Leser kann ihr nicht ansehen, dass sie falsch ist.

## Fragen aus AP-M3

Elf von zwoelf Fragen bleiben mit dem Namen gleich: Acht sind in zehn von zehn
Durchgaengen richtig, drei (F-04, F-05, F-07) melden in zehn von zehn, dass die
Angabe fehlt. Mit Buchstaben war eine von zehn Antworten zu F-09 falsch.

**F-01** fragt nach dem Umsatz 2023 in zwei Berichten. Der Wert aus dem Bericht 2023
(45.191 Mio. €) liegt nicht unter den acht Stellen, richtig waere also die Auskunft,
dass er fehlt. Gezaehlt sind Antworten, die stattdessen eine falsche Zahl als Wert des
Berichts 2023 ausgeben:

| | erster Lauf | weitere Laeufe | zusammen |
|---|---:|---:|---:|
| ohne | 7 von 10 | 16 von 20 | 23 von 30 |
| Name | 2 von 10 | 12 von 20 | 14 von 30 |
| Buchstabe | 10 von 20 | 13 von 20 | 23 von 40 |

**Der erste Lauf hat den Gewinn ueberzeichnet.** Zwei von zehn sah nach einer Loesung
aus, die Wiederholung mit demselben Prompt ergab zwoelf von zwanzig. Zusammen bleibt
ein Rueckgang (p = 0,03), geloest ist F-01 nicht.

## Aufwand

Rund 11 % mehr Eingabe-Token (Median 1638 zu 1824), Antwortzeit unveraendert bei etwa
einer Sekunde. In keiner der 200 Antworten mit Namen stand ein Dateiname oder eine
Seitenzahl.

## Was nicht geprueft ist

* **Sprechende Dateinamen.** `DB_IB24` traegt das Jahr im Namen. Ob die Angabe bei
  `scan_final.pdf` ebenso hilft, ist offen.
* **Quellenzeile und Regel getrennt.** Beide sind nur zusammen gemessen. Die Regeln
  der beiden Fassungen unterscheiden sich ausserdem leicht.
* **Andere Dokumente und Fragen.** Es sind drei Berichte eines Konzerns und eine
  Frage dieser Art.
* **Ein Dateiname, der eine Anweisung enthaelt,** gegen das echte Modell. Per Test
  zugesichert ist nur, dass er den Quellenblock nicht verlassen und keine Belegziffer
  vortaeuschen kann.
