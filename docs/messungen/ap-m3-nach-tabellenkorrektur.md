# AP-M3 wiederholt — nach der Tabellenkorrektur

**Status:** Einmalige Messung vom 31.12.2026, Stand `e96c835`. Das Messskript
ist nicht eingecheckt. Vergleichswert ist die Messung vom selben Tag in
`ap-m3-nach-spaltentrennung.md`, sie bleibt unveraendert.

**Ergebnis:** Bei den zehn schweren Fragen aendert die Korrektur nichts. Sechs
sind richtig beantwortet, drei nicht, eine falsch, dieselben wie vorher. Bei F-01
fehlt jetzt meist auch der Grund der Abweichung.

## Anlass

Die Spaltentrennung (F-52) hatte einen Teil der Tabellen zerrissen, etwa auf
GB2025 S. 62: „Umsatz bereinigt in Mrd. EUR 26,2" stand getrennt von „>27 >27
27,0". Das ist seit `e96c835` fuer die meisten betroffenen Tabellen behoben. Drei der offenen Fragen (F-04, F-05, F-07)
haengen an Tabellenwerten, die Korrektur haette dort helfen koennen.

## Aufbau

Wie in der Messung davor: dieselben drei Geschaeftsberichte (985 Seiten, wieder
9112 Textstellen), ein Durchgang ueber die API, danach je zehn Antworten auf
denselben Kontext. Zusammen 134 Modellantworten, dazu 30 fuer die Gegenprobe zu
F-01. Modell, Prompt, Suche und acht Textstellen sind unveraendert. **78 der 9112 Textstellen haben einen anderen Text.**

Ausgezaehlt wurde maschinell nach denselben Regeln, danach sind alle Antworten
nachgelesen. Von Hand geaendert sind F-01 (fuenf Antworten galten als verweigert,
nennen aber eine falsche Zahl) und vier Formulierungen wie „Das steht nicht in den
Textstellen", die die Regel nicht kannte.

## Antworten

Gezaehlt sind richtige Antworten.

| Frage | vorher | nachher | Was nicht richtige Antworten jetzt sagen |
|---|---:|---:|---|
| F-02 EBIT 2023 in zwei Berichten | 10/10 | 10/10 | |
| F-03 Umsatz 2025 | 10/10 | 10/10 | |
| F-06 Puenktlichkeit 2025 | 10/10 | 10/10 | |
| F-08 Verkauf von DB Schenker | 10/10 | 10/10 | |
| F-09 Brutto-Investitionen 2025 | 10/10 | 10/10 | |
| F-10 Mitarbeitende der SNCF, nichts erfunden | 10/10 | 10/10 | |
| S-01 Folgefrage zum Vorjahresumsatz | 10/10 | 10/10 | |
| S-02 Folgefrage zum Verkaufsdatum | 10/10 | 10/10 | |
| F-04 Jahresergebnis 2025 | 0/10 | 0/10 | 10-mal: nicht angegeben |
| F-05 Mitarbeitende 2025 in Vollzeitpersonen | 0/10 | 0/10 | 10-mal: nicht angegeben |
| F-07 Netto-Finanzschulden 2025 | 0/10 | 0/10 | 10-mal: nicht angegeben |
| **F-01** Umsatz 2023 in zwei Berichten | 0/10 | 0/10 | 10-mal eine falsche Zahl mit Beleg, vorher 6-mal |

In allen 50 richtigen Antworten auf F-02, F-03, F-06, F-08 und F-09 stehen die
genannten Werte in den zitierten Textstellen.

## F-01: schlechter oder Zufall?

Zehn statt sechs falsche Zahlen sehen nach einer Verschlechterung aus. Der Kontext
hat sich auch geaendert: Eine Textstelle von IB2023 S. 121 ist auf Rang 5 gerueckt
und verdraengt die von IB2024 S. 125, in der steht, dass die Werte fuer 2023 wegen
der Umgliederung von DB Schenker angepasst sind.

Deshalb gab es eine Gegenprobe mit je zehn weiteren Antworten auf den alten und den
neuen Kontext, abwechselnd im selben Lauf. Mitgezaehlt sind die zehn Antworten mit
acht Stellen aus `qa-23-nach-spaltentrennung.md`, die denselben alten Kontext hatten.

| | alter Kontext | neuer Kontext |
|---|---|---|
| falsche Zahl fuer den Bericht 2023 | 6, 6 und 9 von je 10 | 10 und 6 von je 10 |
| zusammen | 21/30 | 16/20 |
| nennt DB Schenker im Zusammenhang mit der Abweichung | **24/30** | **4/20** |

* **Bei der falschen Zahl ist kein Unterschied belegt.** Derselbe Kontext ergibt
  einmal sechs und einmal neun oder zehn Fehler. Der gesuchte Wert (45.191) liegt
  in beiden Faellen nicht im Kontext.
* **Der Verweis auf DB Schenker geht verloren,** weil die Textstelle dazu fehlt.
  Setzt man sie an die Stelle von S. 121 wieder ein, nennen ihn 5 von 10 Antworten.
* Die Textstelle von S. 121 ist eine der Stellen, an denen die Korrektur eine
  Diagrammzeile wieder an den Text daneben haengt. Dieser Preis war in F-52
  vermerkt, hier wird er sichtbar.

Die falsche Zahl ist jetzt meist 52.085 aus der 10-Jahres-Uebersicht in GB2025. Das
ist der Umsatz von 2022.

## Suche

Rang der ersten Textstelle, die den Wert enthaelt. Das Modell bekommt die ersten
acht.

| Frage | Wert | vorher | nachher |
|---|---|---:|---:|
| F-01 | 45.191 | 11 | 12 |
| F-04 | 5.349 | 16 | 15 |
| F-05 | 219.152 | 9 | 9 |
| F-07 | 20.694 | 122 | 120 |

Alle uebrigen Raenge sind gleich. Von den zwoelf Fragen haben neun dieselben acht
Textstellen wie vorher, anders sind sie bei F-01, F-02 und F-07.

## Was daraus folgt

* **Die Korrektur bleibt richtig, loest aber keine der offenen Fragen.** Sie macht
  Tabellen lesbar, in denen Beschriftung und Zahl getrennt standen. Keine der offenen
  Fragen bekommt dadurch ihren Wert unter die ersten acht.
* **F-04, F-05 und F-07 scheitern an der Suche,** nicht am Lesen der Tabelle.
* **Der Vergleich von acht und zwoelf Textstellen ist nicht wiederholt.** Die Werte
  zu F-01 und F-05 laegen weiter unter den ersten zwoelf. Die irrefuehrende Stelle
  zu F-04 hat denselben Text wie vorher, ihr Rang ist nicht nachgemessen.

## Grenzen dieser Messung

* Die Fragen treffen nur wenige der reparierten Tabellen. Ob Fragen gezielt nach
  diesen Tabellen jetzt besser beantwortet werden, sagt die Messung nicht.
* Die Berichte sind einmal eingelesen. Drei Berichte desselben Konzerns, alle
  zweispaltig.
* Die Wiederholungen geben den Text des Modells wieder. In der Anwendung ersetzt
  eine allgemeine Meldung jede Antwort ohne Beleg. Das betrifft sieben zu F-04, drei
  zu F-05 und sechs zu F-07. Acht davon tragen eine Belegspanne wie `[1–8]`, die die
  Zitatpruefung nicht erkennt (B-7 im Abgabestand).
