# QA-23 wiederholt — acht gegen zwoelf Textstellen nach der Spaltentrennung

**Status:** Einmalige Messung vom 31.12.2026, Stand `e17b57e`. An der Anwendung
ist nichts geaendert, das Messskript ist nicht eingecheckt. Die erste Messung in
`qa-23-anzahl-textstellen.md` bleibt als Vergleich unveraendert.

**Ergebnis:** Empfohlen ist weiterhin, `RETRIEVAL_TOP_K` bei 8 zu lassen, aber
knapper als vorher. Zwoelf Stellen beantworten zwei schwere Fragen mehr richtig
(F-01 und F-05). Dafuer nennt die Anwendung bei F-04 in 10 von 10 Durchgaengen
eine falsche Zahl mit Beleg, wo sie mit acht sagt, die Angabe fehle.

## Anlass

QA-23 hatte acht Stellen empfohlen, gemessen an Text, in dem zweispaltige Seiten
quer gelesen waren. Seit F-52 werden Spalten nacheinander gelesen. Danach lagen
die gesuchten Werte zu F-05 und F-01 auf Rang 9 und 11, also knapp ausserhalb der
acht (`ap-m3-nach-spaltentrennung.md`).

## Aufbau

* **Bestand:** die drei Geschaeftsberichte aus AP-M3, neu eingelesen. Den kleinen
  Bestand aus QA-23 (`rag.pdf`, `folgefrage.pdf`) laesst F-52 unveraendert, er ist
  deshalb nicht noch einmal gemessen.
* **14 Fragen:** die zehn Einzelfragen und zwei Folgefragen aus AP-M3 und zwei
  Dreierfragen. Der Verlauf der Folgefragen war fest vorgegeben.
* **Je zehn Antworten mit acht und mit zwoelf Stellen,** abwechselnd im selben
  Lauf. Zusammen 280 Antworten, keine Fehler.
* **Unveraendert:** `gpt-6-luna` mit `low`, `text-embedding-3-small`,
  Mindestaehnlichkeit 0,25, Suche, Zusammenfuehrung und Zitatpruefung der
  Anwendung.
* **Gegenprobe:** Mit acht Stellen bekam das Modell bei allen zwoelf Fragen aus
  AP-M3 dieselben Textstellen wie in der Messung davor.
* **Regel, festgelegt vor dem Blick auf die Ergebnisse:** Zwoelf wird nur
  empfohlen, wenn es mehr richtige Antworten bringt und nicht mehr falsche Zahlen
  mit Beleg.

Ausgezaehlt wurde maschinell, danach sind alle Antworten nachgelesen. Bei F-01
mit acht Stellen aenderte das die Zaehlung, die Tabelle zeigt den Stand von Hand.

## Was sich mit zwoelf Stellen aendert

Gezaehlt sind richtige Antworten.

| Frage | 8 | 12 | Was die uebrigen Antworten sagen |
|---|---:|---:|---|
| **F-01** Umsatz 2023 in zwei Berichten | 0/10 | **10/10** | mit 8: 6-mal falsche Zahl mit Beleg, 2-mal „keine Abweichung", 2-mal: Wert fehlt |
| **F-05** Mitarbeitende 2025 in Vollzeitpersonen | 0/10 | **10/10** | mit 8: 10-mal nicht angegeben |
| **F-04** Jahresergebnis 2025 | 0/10 | 0/10 | mit 8: 10-mal nicht angegeben. Mit 12: **10-mal eine falsche Zahl mit Beleg** |
| S-01 Folgefrage zum Vorjahresumsatz | 10/10 | 8/10 | mit 12: 2-mal eine falsche Zahl mit Beleg |

Gleich bleiben F-02, F-03, F-06, F-08, F-09, F-10 und S-02 mit je 10/10 und F-07
(Netto-Finanzschulden 2025) mit 0/10. Bei F-07 sagt das Modell in beiden
Einstellungen, der Wert sei nicht angegeben.

Die zehn Einzelfragen in den Zustaenden aus AP-M3, nach der Mehrzahl der
Durchgaenge:

| Zustand | 8 | 12 |
|---|---:|---:|
| korrekt beantwortet | 6 | **8** |
| nicht beantwortet | 3 | 1 |
| falsch beantwortet | 1 (F-01) | 1 (F-04) |

Einzelne Antworten mit falscher Zahl und Beleg, ueber alle 14 Fragen: **6 mit acht
Stellen, 12 mit zwoelf.** Damit ist die Regel nicht erfuellt.

**F-04 ist der Grund, bei acht zu bleiben.** Alle zehn Antworten nennen
6.113 Mio. €. Das ist die Veraenderung gegenueber 2024, das Jahresergebnis selbst
betraegt 5.349 Mio. €. Die Textstelle dazu liegt auf Rang 9 und lautet
„Jahresergebnis (Ergebnis nach Ertragsteuern; +6.113 Mio.€): sehr deutlicher
Anstieg". Der Beleg zeigt auf genau diese Zahl, beim Nachschlagen faellt der
Fehler also nicht ohne Weiteres auf. Der richtige Wert liegt auf Rang 16.

**F-01** ist mit zwoelf Stellen bei den Zahlen geloest. Neun von zehn Antworten
verweisen auch auf DB Schenker, den Grund der Abweichung.

**S-01:** Der gesuchte Wert steht in keiner Einstellung im Kontext. Das Modell
rechnet ihn aus „um 782 Mio. € auf 26.985 Mio. €" zurueck und addiert dabei mit zwoelf
Stellen zweimal, statt abzuziehen (27.767 statt 26.203). Zwei von zehn gegen null
von zehn kann Zufall sein.

## Mehrteilige Fragen

Vollstaendig richtig ist weiterhin keine Antwort.

| Frage | 8 | 12 |
|---|---|---|
| Umsatz, Netto-Finanzschulden und Brutto-Investitionen 2025 | Umsatz fehlt immer, die beiden anderen stimmen | ebenso, einmal fehlen auch die Netto-Finanzschulden |
| Kaeufer von DB Schenker, Puenktlichkeit im Fernverkehr, Umsatz 2025 | Kaeufer und Puenktlichkeit fehlen immer | Kaeufer stimmt immer, Puenktlichkeit fehlt immer |

Beim Umsatz der zweiten Frage nennen alle zwanzig Antworten den vergleichbaren
Umsatz (26.957) statt des ausgewiesenen (26.985) und bezeichnen ihn auch so. Das
ist oben nicht als falsche Zahl gezaehlt.

## Aufwand

| | 8 | 12 |
|---|---:|---:|
| Eingabe-Tokens je Antwort, Median | 1640 | 2362 |
| Antwortzeit, Median | 1,1 s | 1,0 s |

## Was daraus folgt

* **Die Empfehlung bleibt, ihre Begruendung ist neu.** QA-23 riet wegen F-07 von
  zwoelf ab. Dort kommt keine falsche Zahl mehr. Der Einwand haengt jetzt fast
  allein an F-04. Ohne diese Frage staende es 2 gegen 6 falsche Zahlen, zugunsten
  von zwoelf.
* **Fuer zwoelf spricht ausserdem der Anlass von QA-23.** Die Frage nach drei
  Wartungsfristen gelang im kleinen Bestand mit acht Stellen nie und mit zwoelf
  immer. Wer Luecken schlimmer findet als falsche Zahlen mit Beleg, waehlt zwoelf.
* **Eine Zahl dazwischen trennt Nutzen und Schaden nicht.** Der richtige Wert zu
  F-05 und die irrefuehrende Stelle zu F-04 liegen beide auf Rang 9.
* **Mehrteilige Fragen loest die Anzahl nicht.** Der Vorschlag aus QA-23, je
  Teilfrage einzeln zu suchen, bleibt davon unberuehrt.

## Grenzen dieser Messung

* Die Berichte sind einmal eingelesen, und je Frage und Einstellung gibt es einen
  Kontext. Die zehn Durchgaenge zeigen, wie stabil das Modell antwortet, nicht wie
  stabil die Raenge sind. Bei F-04 und F-05 liegen Rang 8 und 9 nur 0,001 und
  0,002 in der Aehnlichkeit auseinander.
* Drei Berichte desselben Konzerns. Der Unterschied haengt an drei Fragen, fuer
  andere Dokumente ist damit nichts gesagt.
* Sechzehn Stellen sind nicht wiederholt. Dort laege auch der richtige Wert zu
  F-04 im Kontext.
* Die Dreierfragen sind neu formuliert, weil der Wortlaut aus QA-23 nicht
  festgehalten ist. Mit den Zahlen dort sind sie nicht direkt vergleichbar.
* Gemessen wurde an den Funktionen der Anwendung, nicht ueber die Oberflaeche. Dort
  ersetzt eine allgemeine Meldung jede Antwort ohne Beleg. Das betrifft mit acht
  Stellen acht Antworten zu F-04, mit zwoelf drei zu F-07 und sechs zu F-10.
