# E-21 — Folgefragen fuer die Suche ausformulieren

**Status:** Einmalige Messung vom 31.12.2026 mit `gpt-6-luna` (`low`) und
`text-embedding-3-small`, Ausgangsstand `05d1557`. Das Messskript ist nicht eingecheckt.

**Ergebnis:** In den zwoelf Dialogen aus E-21 bringt das Ausformulieren nichts, dort
trifft die heutige Suche schon immer. Bei Folgefragen an die Geschaeftsberichte behebt es
Fehlschlaege. Der Preis ist etwa eine Sekunde je Folgefrage. Nach einem
Themenwechsel verdraengte die zweite Suche oft die richtigen Textstellen; sie entfaellt jetzt,
wenn das Modell die Frage unveraendert zurueckgibt.

## Was verglichen wurde

* **Heute (S2b):** zwei Suchen, mit dem Wortlaut und mit der um die letzte Runde
  angereicherten Anfrage.
* **Neu:** Das Modell setzt vorher ein, was die Frage aus dem Gespraech voraussetzt. Das
  Ergebnis ersetzt den Wortlaut in der ersten Suche, die zweite bleibt. Beantwortet wird
  weiter die Frage, wie sie gestellt wurde. Die Zahlen bis „Themenwechsel" gelten fuer diesen
  Stand, die Ergaenzung kam danach.

Gefragt wurden die zwoelf Dialoge aus E-21 und zehn neue an drei Geschaeftsberichte (9112
Textstellen). Die Gespraechsverlaeufe hat das echte Modell erzeugt, je Fall drei.

## Welche Suchanfragen

Fuenf Umformulierungen je Frage, gezaehlt sind Faelle, die in allen fuenf Laeufen trafen:

| | E-21 (12) | Berichte (10) |
|---|---:|---:|
| nur der Wortlaut (S0) | 7 | 2 |
| heute (S2b) | 12 | 5 |
| nur ausformuliert | 11 | 7 |
| ausformuliert und Wortlaut | 11 | 6 |
| **ausformuliert und angereichert** (eingebaut) | **12** | 7, dazu einer in 4 von 5 |

E-21 weist fuer S2b 11 von 12 aus. Dort antwortete das Double und nannte in F05 das
Bauteil nicht; das echte Modell nennt es, und die Anreicherung findet es dann.

## Antworten

Drei Antworten je Fall und Variante, neun bei den schwierigen:

| Frage | heute | neu |
|---|---:|---:|
| E-21, alle zwoelf Dialoge | richtig | richtig |
| „Und wie sah es ein Jahr später aus?" (nach dem Stand 2024) | 0 von 9 | **9 von 9** |
| „… Baufortschritt in den jeweiligen Jahren?", Stand 2024 | 9 von 9 | 9 von 9 |
| dieselbe Frage, Stand 2025 | 0 von 9 | **4 von 9** |
| dieselbe Frage im gemeldeten Gespraech, Stand 2024 | 0 von 10 | **10 von 10** |
| dieselbe Frage im gemeldeten Gespraech, Stand 2025 | 0 von 10 | 1 von 10 |
| „Und der Regionalverkehr?" (Puenktlichkeit) | 0 von 9 | 0 von 9 |
| Auszubildende Ende 2025 (Themenwechsel) | 0 von 9 | 0 von 9 |
| fuenf weitere Folgefragen und ein Themenwechsel | 23 von 24 | 24 von 24 |

Bei „ein Jahr später" nannte die Anwendung heute in 8 von 9 Antworten den Stand von 2023
oder 2024, mit gueltigem Beleg. Das ist der Fehler, um den es in E-21 geht.

**2025 fehlt weiter, wenn das Gespraech 2025 nicht nennt.** Auf „Welche Berichte erwähnen
Stuttgart 21?" nennt die Anwendung nur 2023 und 2024, weil alle acht Textstellen aus diesen
Berichten stammen. „In den jeweiligen Jahren" heisst danach folgerichtig 2023 und 2024. Die
Ursache liegt in der ersten Antwort.

## Preis

| Median | heute | neu |
|---|---:|---:|
| Ausformulieren | – | 1,1 s |
| Frage bis Antwort, ohne Speichern | 1,4 s | 2,4 s |
| zusaetzliche Token | – | 287 Eingabe, 39 Ausgabe |

Das laengste Ausformulieren dauerte 3,0 s. Die erste Frage eines Notizbuchs loest keinen
zusaetzlichen Aufruf aus. Scheitert das Ausformulieren, wird wie heute gesucht.

## Grenzen

* Die zehn Fragen an die Berichte sind selbst geschrieben, teils nach dem gemeldeten Fall.
* Ein Embedding-Modell, ein Chatmodell, eine Sprache.
* Ein falsch ausformulierter Bezug fuehrt die erste Suche in die Irre. Das kam in 1 von 5
  Laeufen einer eigenstaendigen Frage vor („bei DB Schenker" ergaenzt).
* Der Vergleich der Suchanfragen oben enthaelt nur zwei Themenwechsel an den Berichten.
  Mit mehr davon sieht das Ergebnis anders aus, siehe unten.

## Themenwechsel

Dieselbe Frage nach den Auszubildenden, einmal als erste und einmal nach der Frage zum
Verkaufspreis von DB Schenker, je 40 Antworten: **40 richtig als erste, keine richtig als
zweite.** Als erste Frage steht die gesuchte Tabellenzeile auf Platz 6. Als zweite Frage sucht
die angereicherte Anfrage nach Schenker mit, und die Zeile faellt aus den acht Textstellen.

Danach neun Fragen aus AP-M3 und zwei weitere, je zehnmal nach einem anderen Thema. Gezaehlt
ist, ob die noetigen Angaben beim Modell ankommen. Vier Fragen erreichen das auch als erste
Frage nicht und fehlen hier; die uebrigen sieben:

| | Angaben im Kontext |
|---|---:|
| als erste Frage | 68 von 68 |
| nach Themenwechsel, vor dieser Aenderung (S2b) | 38 von 68 |
| nach Themenwechsel, mit Ausformulieren | 39 von 68 |
| dazu: unveraenderte Frage, keine zweite Suche (**eingebaut**) | **62 von 68** |

Die dritte Zeile stammt aus einem Lauf mit umschriebenen Umlauten, S2b kam dort auf 40. Fuenf
dieser Fragen, je zehn Antworten:

| | richtig | falsch oder unvollstaendig, mit Beleg | verweigert |
|---|---:|---:|---:|
| S2b | 22 | 18 | 10 |
| mit Ausformulieren | 20 | 12 | 18 |
| dazu: unveraenderte Frage, keine zweite Suche | **42** | 1 | 7 |

Bei den Folgefragen kostet die Ergaenzung nichts: 67 von 90 Suchen trafen mit und ohne sie,
und die zwoelf Dialoge aus E-21 trafen 48 von 48. Ein eigenes Signalwort fuer „eigenstaendig"
schnitt schlechter ab (55 von 68).

**Was bleibt:** Bei kurzen eigenstaendigen Fragen ergaenzt das Modell manchmal das alte Thema
(„Wer führt den Vorstand von DB Schenker seit Oktober 2025?"). Diese Frage war vorher 10 von
10 Mal richtig, mit Ausformulieren 8, mit der Ergaenzung 7.

## Falsche Zahlen mit Beleg

Fehlt die Tabellenzeile im Kontext, nennt das Modell trotzdem eine Zahl: in 35 von 40
Antworten eine andere aus den Berichten, etwa 13.425 aus dem Jahr 2024, in 5 von 40 eine, die in
keiner Textstelle steht. Die Tabelle ist auf zwei Textstellen verteilt, und der zweiten fehlt
die Kopfzeile mit den Jahren. Diese Ursache besteht unabhaengig von E-21.
