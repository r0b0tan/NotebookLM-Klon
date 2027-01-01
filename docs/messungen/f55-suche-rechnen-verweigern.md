# F-55 — Auffuellen, Rechnen, Verweigern

**Status:** Einmalige Messung vom 31.12.2026 mit `gpt-6-luna` (`low`), Ausgangsstand
`e549ccc`. Das Messskript ist nicht eingecheckt.

**Ergebnis:** Alle drei Aenderungen wirken, und bei den Fragen aus AP-M3 ging keine
richtige Antwort verloren. Der Preis: In 2 von 30 Antworten nennt das Modell eine
bereinigte Umsatzgroesse, wo nach dem Umsatz gefragt war.

## Aufbau

* **Lebenslauf**, zwei Seiten, acht Textstellen: die beiden gemeldeten Fragen und vier
  weitere. Name und Einzelheiten sind hier nachtraeglich entfernt.
* **Drei Geschaeftsberichte**, 9112 Textstellen: die zwoelf Fragen aus AP-M3, die
  Frage aus F-53 mit ihrem Gespraechsverlauf und fuenf Fragen, die zum Rechnen
  verleiten.
* **Alt** ist Prompt und Suche von `e549ccc`, **neu** der eingebaute Stand. Zehn
  Antworten je Frage, 30 bis 60 bei den kritischen. Zusammen mit den verworfenen
  Fassungen rund 1750 Antworten und 3,3 Mio. Eingabe-Token.

## Auffuellen

| | alt | neu |
|---|---:|---:|
| Lebenslauf, „Wieviele Arbeitserfahrung hat [Name] insgesamt?" | 3 von 8 Stellen | **8 von 8** |
| Lebenslauf, „Wie alt ist [Name]?" | 1 von 8 | **8 von 8** |
| Fragen an die Geschaeftsberichte | 8 | 8, **dieselben** |

In grossen Dokumenten liegen ohnehin acht Stellen ueber der Schwelle. Die Aenderung
wirkt nur bei kurzen Dokumenten und kostet dort Token (462 zu 1711 im zweiten Fall).

## Rechnen

| | alt | neu |
|---|---:|---:|
| Arbeitserfahrung als richtige Dauer genannt | 0 von 20 | **30 von 30** |
| davon alle Stationen belegt | – | 20 von 30 |
| Umsatzanstieg 2023 bis 2025, falsche Zahl (2023 fehlt im Kontext) | 4 von 40 | 1 von 30 |
| Umsatzanstieg 2024 auf 2025 (782 Mio. €) genannt | 30 von 30 | 28 von 30 |

**Die erste Fassung war gefaehrlich.** Sie erlaubte das Rechnen ohne Schranke und
verrechnete in 4 von 10 Antworten 45,2 Mrd. € bereinigten Umsatz aus dem einen Bericht
mit 26,985 oder 33,150 Mrd. € aus dem anderen: „um 18,215 Mrd. € gesunken", mit zwei
gueltigen Belegen. Eine Schranke fuer alle Angaben beseitigte das, liess das Modell
aber beim Lebenslauf in 5 von 30 Antworten wieder ausweichen. Eingebaut ist die dritte
Fassung: Die Schranke gilt nur fuer Betraege, nicht fuer Zeitraeume.

Die zwei Abweichungen beim Anstieg 2024 auf 2025 nennen den bereinigten oder
vergleichbaren Umsatz und bezeichnen ihn auch so.

## Verweigern

| Frage ohne Antwort im Kontext | alt: mit Beleg | neu: mit Beleg |
|---|---:|---:|
| Lebenslauf (3 Fragen) | 16 von 50 | **0 von 30** |
| AP-M3 (F-04, F-05, F-07, F-10) | 57 von 80 | **0 von 40** |

Das Signalwort kam in allen 70 Faellen und stand nie im ausgelieferten Text.
Teilantworten bleiben erhalten: Nach zwei Angaben gefragt, von denen nur eine im
Dokument steht, nennt die Anwendung diese mit Beleg und sagt, dass die andere fehlt
(10 von 10, vorher 0 von 20, weil die Stelle nicht ankam).

## AP-M3 und F-53

| | alt | neu |
|---|---:|---:|
| F-02, F-03, F-06, F-08, F-09, S-01, S-02 richtig | 139 von 140 | 70 von 70 |
| F-01: sagt, dass der Wert aus dem Bericht 2023 fehlt | 4 von 50 | 19 von 30 |
| F-53: Programm von 2024 auf 2025 datiert | 0 von 60 | 0 von 60 |
| F-53: Programm von 2024 genannt | 17 von 60 | 13 von 60 |

F-01 ist weiterhin nicht geloest, die uebrigen Antworten schreiben dem Bericht 2023
zum Teil eine falsche Zahl zu. Die Zeile dazu ist mit einem Suchmuster gezaehlt und
nur bei den neuen Antworten nachgelesen.

## Was nicht geprueft ist

* **Andere kurze Dokumente.** Der Gewinn durch das Auffuellen ist an einem gemessen.
* **Mehrere kurze Dokumente in einem Notizbuch**, etwa Lebenslauf und Zeugnisse. Aus
  Betraegen verschiedener Dokumente soll das Modell nicht rechnen, bei Zeitraeumen
  sagt der Prompt dazu nichts.
* **Laengere Rechnungen**, etwa Summen ueber viele Posten.
* **Die Mindestaehnlichkeit selbst.** 0,25 ist unveraendert.
