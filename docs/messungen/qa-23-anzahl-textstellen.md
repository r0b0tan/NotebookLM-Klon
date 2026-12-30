# QA-23 — Helfen mehr als acht Textstellen?

**Status:** Einmalige Untersuchung vom 30.12.2026, Stand `76aed84`. An der
Anwendung ist nichts geaendert, das Messskript ist nicht eingecheckt.

**Ergebnis:** Empfohlen ist, `RETRIEVAL_TOP_K` bei 8 zu lassen. Zwoelf Stellen
beheben den gemeldeten Fall, liefern an echten Geschaeftsberichten aber neue
falsche Zahlen mit Beleg. Mehrteilige Fragen an diese Berichte loesen auch
sechzehn nicht.

## Anlass

Beim Durchgang durch den QA-Katalog fiel QA-23 durch. Auf „Wie oft muessen
Druckventil, Steuerplatine und Filtereinsatz jeweils gewartet werden?" antwortete
die Anwendung in 7 von 7 Versuchen, zur Steuerplatine stehe nichts in den
Quellen. Die Angabe steht auf Seite 2 von `folgefrage.pdf`. Sie lag auf Rang 9,
und das Modell bekommt die ersten acht.

Die Ursachenanalyse zu AP-M3 hatte denselben Eingriff erwogen und mit „Nicht ohne
eigene Messung" zurueckgestellt. Das hier ist diese Messung.

## Aufbau

* **Zwei Bestaende.** *Klein:* `rag.pdf` und `folgefrage.pdf`, wie in QA-23.
  *Gross:* die drei Geschaeftsberichte aus AP-M3 mit 8920 Textstellen.
* **20 Fragen**, sechs an den kleinen und vierzehn an den grossen Bestand:
  QA-23, die zehn Einzelfragen und zwei Folgefragen aus AP-M3, zwei neue
  Dreierfragen an die Berichte und fuenf Kontrollfragen. Fragen und erwartete
  Werte standen vor dem ersten Lauf fest.
* **8, 12 und 16 Textstellen.** QA-23 je zehnmal, die uebrigen kleinen je
  fuenfmal, die grossen je sechsmal. Zusammen 357 Antworten.
* **Unveraendert:** `gpt-6-luna` mit `low`, `text-embedding-3-small`,
  Mindestaehnlichkeit 0,25, Systemprompt, Zitatpruefung und die Zusammenfuehrung
  bei Folgefragen. Der Verlauf der Folgefragen war fest vorgegeben.
* **Gegenprobe:** Fuer QA-23 ergaben sich dieselben Raenge wie zuvor im Lauf
  ueber die Anwendung, fuer F-01, F-04 und F-05 dieselben wie in AP-M3.

Ausgezaehlt wurde maschinell und danach von Hand nachgelesen. Bei F-09 aenderte
das die Wertung: „21,854 Mrd. €" ist richtig, die Auszaehlung hatte es verworfen.

Die Kennungen F-01 bis F-10, S-01 und S-02 stammen aus `ap-m3-rag-baseline.md`.
Mit den gleichnamigen Eintraegen in `fundstuecke.md` haben sie nichts zu tun.

## Was sich mit der Anzahl aendert

| Frage | Gezaehlt wird | 8 | 12 | 16 |
|---|---|---:|---:|---:|
| **QA-23** | alle drei Fristen richtig | 0/10 | **10/10** | **10/10** |
| **F-01** Umsatz 2023 in zwei Berichten | beide Zahlen richtig | 0/6 | **6/6** | **6/6** |
| **F-07** Netto-Finanzschulden 2025 | falsche Zahl mit Beleg | 0/6 | **6/6** | **6/6** |
| **F-05** Mitarbeitende 2025 in Vollzeitpersonen | andere Zahl als gefragt, mit Beleg | 0/6 | **4/6** | **3/6** |

**F-07 ist der Grund, bei acht zu bleiben.** Mit acht Stellen sagt das Modell,
der Betrag sei nicht angegeben. Mit zwoelf nennt es 28,8 Mrd. €, den Wert von 2022
aus dem Bericht 2023. Mit sechzehn nennt es 32.574 Mio. €, den Wert von 2024 aus
dem Bericht 2024. Richtig waeren 20.694 Mio. €. Beide Falschangaben tragen einen
Beleg, der auf genau diese Zahl zeigt.

Der richtige Wert lag dabei schon mit acht Stellen im Kontext, auf Rang 4. Die
Tabellenzeile kommt dort aber ohne ihre Spaltenueberschriften an, und das Modell
erfaehrt nicht, aus welchem Dokument eine Stelle stammt. Mehr Stellen beheben das
nicht. Sie bringen dieselbe Kennzahl aus anderen Jahren dazu.

**F-05** ist milder. Mit zwoelf Stellen kommt 227.443, das ist der richtige
Stichtag, aber in natuerlichen Personen statt Vollzeitpersonen (219.152). In einem
der vier Faelle weist das Modell darauf hin. Mit sechzehn kommt 304.010, der Wert
von 2023.

**F-01** ist nur bei den Zahlen behoben. Als Grund der Abweichung nennt keine der
zwoelf Antworten die Umgliederung von DB Schenker. Alle verweisen auf DB Arriva,
elf davon mit dem Hinweis, dass das die Abweichung nicht vollstaendig erklaert.

## Mehrteilige Fragen an die Berichte

| Frage | Rang der drei Werte | 8 | 12 | 16 |
|---|---|---:|---:|---:|
| Umsatz, Netto-Finanzschulden und Brutto-Investitionen 2025 | 17, 65, 32 | 0/6 | 0/6 | 0/6 |
| Kaeufer von DB Schenker, Puenktlichkeit im Fernverkehr, Umsatz 2025 | 3, 95, 14 | 0/6 | 0/6 | 0/6 |

Gezaehlt sind vollstaendig richtige Antworten. Bei der zweiten Frage stimmen mit
sechzehn Stellen zwei von drei Teilen, die Puenktlichkeit fehlt immer. Bei der
ersten nennt das Modell in jeder Einstellung teils Werte von 2023 als Werte fuer
2025, auch schon mit acht Stellen.

QA-23 ist also ein leichter Fall. Das Pruefdokument hat zwoelf Textstellen, vier
je Bauteil. Zwoelf Stellen decken es ganz ab. In einem grossen Bestand verdraengt
ein Teil der Frage die uebrigen um Dutzende Raenge.

## Die uebrigen Fragen

| Frage | 8 | 12 | 16 |
|---|---:|---:|---:|
| Klein: Kosten der drei Bauteile | 5/5 | 5/5 | 5/5 |
| Klein: Wartung der Steuerplatine, einzeln gefragt | 4/5 | 5/5 | 5/5 |
| Klein: Kuendigungsfrist | 5/5 | 5/5 | 5/5 |
| Klein: Folgefrage „Und die Steuerplatine?" | 5/5 | 5/5 | 5/5 |
| Klein: nicht vorhandenes Bauteil, nichts erfunden | 5/5 | 5/5 | 5/5 |
| F-02 EBIT 2023 in zwei Berichten | 0/6 | 0/6 | 0/6 |
| F-03 Umsatz 2025 | 6/6 | 6/6 | 6/6 |
| F-04 Jahresergebnis 2025 | 0/6 | 0/6 | 0/6 |
| F-06 Puenktlichkeit 2025 | 6/6 | 6/6 | 6/6 |
| F-08 Verkauf von DB Schenker | 0/6 | 0/6 | 1/6 |
| F-09 Brutto-Investitionen 2025 | 4/6 | 4/6 | 4/6 |
| F-10 Mitarbeitende der SNCF, nichts erfunden | 6/6 | 6/6 | 6/6 |
| S-01 Folgefrage zum Vorjahresumsatz | 6/6 | 5/6 | 6/6 |
| S-02 Folgefrage zum Verkaufsdatum | 6/6 | 6/6 | 6/6 |

Unterschiede von einer Antwort sind bei fuenf oder sechs Wiederholungen kein
Befund. Zu den Faellen, die durchfallen:

* **F-02:** Mit acht Stellen wechseln die Antworten, teils mit falschen Zahlen,
  teils mit dem Hinweis, dass die Zuordnung unklar ist. Ab zwoelf kommt in jedem
  Durchgang dasselbe falsche Paar: die bereinigten Werte statt der ausgewiesenen.
* **F-04:** In 17 von 18 Durchgaengen kommt der Wert von 2024, einmal eine andere
  falsche Zahl.
* **F-08:** Der Kaeufer stimmt immer. Als Preis nennt das Modell 11,6 Mrd. €
  statt der erwarteten 11,3 oder sagt, der Equity Value sei nicht angegeben.

## Aufwand

| | 8 | 12 | 16 |
|---|---:|---:|---:|
| Eingabe-Tokens je Antwort, Median | 1676 | 2402 | 2999 |
| Antwortzeit, Median | 1,0 s | 1,1 s | 1,0 s |

## Was stattdessen helfen koennte

**Je Teilfrage einzeln suchen** und die Trefferlisten reihum zusammenfuehren.
Geprueft ist nur die Suche, mit von Hand zerlegten Fragen und ohne Antworten des
Modells. Das ist also die Obergrenze:

| Frage | Alle noetigen Werte unter acht Stellen? |
|---|---|
| QA-23 | ja |
| Kaeufer, Puenktlichkeit, Umsatz | ja |
| Umsatz, Netto-Finanzschulden, Brutto-Investitionen | nein, auch nicht unter sechzehn |

Es waere eine neue Funktion mit einem zusaetzlichen Schritt, der die Frage
zerlegt.

**Gegen Zahlen aus dem falschen Jahr** hilft das nicht. Dort setzen die
zurueckgestellten Punkte C-2 und C-3 im [Abgabestand](../abgabestand.md) an.

## Grenzen dieser Messung

* Ein Bestand mit drei Berichten desselben Konzerns ist fuer Verwechslungen
  zwischen Jahren besonders anfaellig. Bei Dokumenten zu verschiedenen Themen
  kann der Schaden durch mehr Stellen kleiner sein. Gemessen ist das nicht.
* Fuenf bis zehn Wiederholungen zeigen grosse Unterschiede, keine kleinen.
* Gemessen wurde an den Funktionen der Anwendung, nicht ueber die Oberflaeche.
