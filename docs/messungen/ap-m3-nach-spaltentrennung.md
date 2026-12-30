# AP-M3 wiederholt — nach der Spaltentrennung

**Status:** Einmalige Messung vom 31.12.2026, Stand `4e635bd`. Das Messskript
ist nicht eingecheckt. Die Baseline in `ap-m3-rag-baseline.md` bleibt als
Vergleich unveraendert.

**Ergebnis:** Seit Spalten nacheinander gelesen werden (F-52), beantwortet die
Anwendung sechs statt drei der zehn schweren Fragen richtig. F-02 und F-08
gelangen vorher nie, jetzt in 10 von 10 Durchgaengen. F-04 nennt keine falsche
Zahl mehr. F-01 bleibt falsch, und bei F-07 findet die Suche den Wert nicht mehr.

## Aufbau

* **Einlesen und erster Durchgang** ueber die API der Anwendung, wie in der
  Baseline: dieselben drei Geschaeftsberichte (985 Seiten, jetzt 9112 statt 8920
  Textstellen), dieselben zehn Einzelfragen und zwei Folgefragen.
* **Danach je zehn Antworten** auf genau den Kontext, den der erste Durchgang
  erzeugt hat. Bei den Folgefragen war der Verlauf damit fest. Zusammen 134
  Modellantworten.
* **Unveraendert:** `gpt-6-luna` mit `low`, `text-embedding-3-small`, acht
  Textstellen, Mindestaehnlichkeit 0,25, 600 Zeichen je Textstelle. Zwischen
  dieser Messung und QA-23 hat sich im Backend nur die Extraktion geaendert.
* **Vorher-Werte** sind nicht neu gemessen. Sie stammen aus Variante A der
  Ursachenanalyse (3 bis 13 Durchgaenge) und aus QA-23 mit acht Textstellen
  (6 Durchgaenge).

Ausgezaehlt wurde maschinell nach vorher festgelegten Regeln, danach sind alle
Antworten nachgelesen. Bei F-01 aenderte das die Zaehlung: Zwei Antworten, die
als falsch galten, sagen, dass der Wert fehlt.

## Antworten

Gezaehlt sind richtige Antworten.

| Frage | vorher | nachher | Was nicht richtige Antworten jetzt sagen |
|---|---:|---:|---|
| **F-02** EBIT 2023 in zwei Berichten | 0/9 | **10/10** | |
| **F-08** Verkauf von DB Schenker | 0/19 | **10/10** | |
| **F-09** Brutto-Investitionen 2025 | 9/19 | **10/10** | |
| F-03 Umsatz 2025 | 6/6 | 10/10 | |
| F-06 Puenktlichkeit 2025 | 6/6 | 10/10 | |
| F-10 Mitarbeitende der SNCF, nichts erfunden | 6/6 | 10/10 | |
| S-01 Folgefrage zum Vorjahresumsatz | 6/6 | 10/10 | |
| S-02 Folgefrage zum Verkaufsdatum | 6/6 | 10/10 | |
| **F-04** Jahresergebnis 2025 | 0/19 | 0/10 | 10-mal: nicht angegeben. Vorher fast immer der Wert von 2024 |
| F-05 Mitarbeitende 2025 in Vollzeitpersonen | 0/9 | 0/10 | 10-mal: nicht angegeben, wie vorher |
| F-07 Netto-Finanzschulden 2025 | 0/19 | 0/10 | 10-mal: nicht angegeben, wie vorher |
| **F-01** Umsatz 2023 in zwei Berichten | 0/19 | 0/10 | **6-mal eine falsche Zahl mit Beleg**, 4-mal: Wert fehlt |

Die zehn Einzelfragen in den drei Zustaenden aus AP-M3. Massgeblich ist, was in
der Mehrzahl der Durchgaenge herauskam, in der Baseline war es ein Durchgang:

| Zustand | Baseline | nachher |
|---|---:|---:|
| korrekt beantwortet | 3 | **6** |
| nicht beantwortet | 4 | 3 |
| falsch beantwortet | 3 | **1** |

In allen 50 richtigen Antworten auf F-02, F-03, F-06, F-08 und F-09 stehen die
genannten Werte in den zitierten Textstellen.

**F-01** verlangt den Umsatz 2023, wie ihn der Bericht 2023 nannte (45.191). Er
liegt weiterhin nicht im Kontext. Sechs Antworten setzen dafuer eine andere Zahl
ein: 49.236 (dreimal), 52.085 (zweimal) oder 26.087, den Wert aus dem Bericht
2024 (einmal). Auf DB Schenker, den Grund der Abweichung, verweisen jetzt neun von
zehn Antworten. In QA-23 tat das mit zwoelf und sechzehn Textstellen keine.

## Suche

Rang der ersten Textstelle, die den Wert enthaelt. Das Modell bekommt die ersten
acht.

| Frage | Wert | vorher | nachher |
|---|---|---:|---:|
| F-01 | 45.191 | 10 | 11 |
| F-01 | 26.087 | 4 | 2 |
| F-02 | 1.273 | 7 | 7 |
| F-02 | 2.338 | 8 | **1** |
| F-04 | 5.349 | 36 | 16 |
| F-05 | 219.152 | 57 | **9** |
| F-07 | 20.694 | 4 | **122** |
| F-08 | 11,3 | 4 | 1 |
| F-09 | 21.854 | 7 | 7 |

**F-07 ist eine Verschlechterung,** auch wenn die Antwort dieselbe blieb. Vorher
lag der Wert auf Rang 4 im Kontext, in einer Textstelle von Seite 289, in der
Tabellenzeilen und Saetze durcheinanderstanden. Heute enthaelt die Textstelle dort
fast nur noch die Tabelle. Dass sie deshalb schlechter gefunden wird, passt zu
AP-M3, wonach reine Zahlenzeilen der Suche wenig bieten. Geprueft ist es nicht.

**F-05** liegt jetzt einen Platz ausserhalb der acht.

## Was daraus folgt

* **AP-M4 braucht eine neue Begruendung.** Die Dokumentkennzeichnung sollte F-04
  von falsch auf „nicht angegeben" bringen und loeste F-07. Das erste ist ohne
  sie erreicht, fuer das zweite fehlt der Wert jetzt im Kontext.
* **Die Empfehlung aus QA-23, bei acht Textstellen zu bleiben, ist am alten Text
  gemessen.** Mit zwoelf laegen F-01 und F-05 jetzt im Kontext. Ob dafuer wieder
  Zahlen aus dem falschen Jahr kommen, sagt diese Messung nicht.
* **Offen bleibt der Verlust der Tabellenkoepfe.** F-04, F-05 und F-07 haengen
  alle an Tabellenwerten, die die Suche nicht weit genug vorn findet.

## Grenzen dieser Messung

* Die Berichte sind einmal eingelesen und jede Frage hat einen Kontext. Die zehn
  Durchgaenge zeigen, wie stabil das Modell antwortet, nicht wie stabil die Suche
  gegenueber anderen Abschnittsgrenzen ist. Bei F-02 und F-09 liegt je ein Wert
  auf Rang 7, also knapp.
* Bei F-09 reicht der Unterschied zu QA-23 allein nicht als Beleg (4/6 gegen
  10/10). Erst mit den 13 Durchgaengen aus AP-M3 ist er deutlich.
* Drei Berichte desselben Konzerns, alle zweispaltig. Fuer andere Dokumente ist
  damit nichts gesagt.
* Die Wiederholungen geben den Text des Modells wieder. In der Anwendung ersetzt
  eine allgemeine Meldung jede Antwort ohne Beleg. Das betrifft alle zehn zu F-04
  und drei zu F-10.
* In einer der 120 Wiederholungen hing das Modell sinnlose Zeichen an die Antwort
  („n’aETwitter", F-05).
