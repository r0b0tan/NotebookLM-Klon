# Kontext vor dem Einbetten — hilft er der Suche?

**Status:** Einmalige Messung vom 31.12.2026, Stand `a384d2e`. An der Anwendung
ist nichts geaendert. Das Skript liegt als `kontext-einbettung-rangprobe.py`
daneben.

**Ergebnis:** In dieser Form nicht weiterverfolgen. Dateiname und Seitenkopf vor
dem eingebetteten Text holen einen der vier offenen Werte unter die ersten acht
(F-07, Rang 120 auf 2). Dafuer fallen zwei heraus, die heute gefunden werden (F-02
und F-03).

## Anlass

Bei F-01, F-04, F-05 und F-07 aus AP-M3 liegt der gesuchte Wert nicht unter den acht
Textstellen, die das Modell bekommt (`ap-m3-nach-tabellenkorrektur.md`). Oft ist es
eine Tabellenzeile, deren Ueberschrift in einer anderen Textstelle steht. Die Idee
stammt aus der Sammlung `OlehDatsyk/awesome-rag-prompts`, die dazu keine Messung
nennt: den fehlenden Zusammenhang nur zum Einbetten voranstellen. Der gespeicherte
Inhalt und damit die Markierung im PDF blieben unberuehrt.

## Aufbau

* **Bestand:** die drei Geschaeftsberichte aus AP-M3, 9112 Textstellen, samt Vektoren
  aus der lokalen Datenbank gelesen.
* **Neu eingebettet** mit `text-embedding-3-small`: Dateiname, dann die obersten Zeilen
  der Seite bis 150 Zeichen, dann der Inhalt. Zeilen, die auf mehr als 10 % der Seiten
  eines Dokuments stehen, zaehlen nicht zum Kopf. Die erste Zeile ist in allen drei
  Berichten die Navigationsleiste und waere wertlos.
* **45 Anfragen:** neun Fragen aus AP-M3 im Wortlaut, dazu je vier Umformulierungen.
* **Gezaehlt** wird der Rang der besten Textstelle, die den Wert im richtigen Dokument
  zusammen mit seiner Bezeichnung enthaelt.
* **Gegenprobe:** Mit den alten Vektoren ergeben sich fuer die vier offenen Werte die
  bekannten Raenge 12, 15, 9 und 120.
* **Regel, festgelegt vor dem Lauf:** Weiterverfolgt wird nur, wenn mindestens zwei der
  vier offenen Werte neu unter die ersten acht kommen, keiner herausfaellt und ueber
  alle Formulierungen mehr Kontexte vollstaendig sind.

Kosten: 2,1 Mio. Token, nach Listenpreis rund 4 Cent.

## Raenge im Wortlaut aus AP-M3

| Wert | ohne | mit | |
|---|---:|---:|---|
| F-01 Umsatz 2023, Bericht 2023 | 12 | 15 | offen |
| F-04 Jahresergebnis 2025 | 15 | 28 | offen |
| F-05 Mitarbeitende 2025 | 9 | 16 | offen |
| F-07 Netto-Finanzschulden 2025 | 120 | **2** | offen, **neu gefunden** |
| F-01 Umsatz 2023, Bericht 2024 | 2 | 2 | |
| F-02 EBIT 2023, Bericht 2023 | 7 | 7 | |
| F-02 EBIT 2023, Bericht 2024 | 1 | **32** | **faellt heraus** |
| F-03 Umsatz 2025 | 2 | **11** | **faellt heraus** |
| F-06 Puenktlichkeit 2025 | 1 | 2 | |
| F-08 Kaufpreis DB Schenker | 1 | 1 | |
| F-09 Brutto-Investitionen 2025 | 7 | 7 | siehe unten |

## Alle Formulierungen

Wie oft von fuenf alle noetigen Werte unter den ersten acht liegen:

| | F-01 | F-02 | F-03 | F-04 | F-05 | F-06 | F-07 | F-08 | F-09 | Summe |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ohne | 0 | 3 | 5 | 2 | 2 | 5 | 0 | 5 | 4 | **26** |
| mit | 2 | 0 | 2 | 3 | 1 | 5 | 3 | 5 | 4 | **25** |

**F-09 ist nachtraeglich korrigiert.** Die Vorgabe verlangte „Brutto-Investitionen" in
derselben Textstelle. Auf GB2025 S. 56 steht die Bezeichnung nicht dabei, die Stelle
traegt den Wert trotzdem. Nach der urspruenglichen Zaehlung sind es 24 gegen 22. Das
Skript gibt diese aus. An der Entscheidung aendert die Korrektur nichts.

## Warum Werte herausfallen

Der gemeinsame Kopf macht die Textstellen einer Seite einander aehnlich. Passt er zur
Frage, ruecken viele Stellen derselben Seite zusammen nach vorn, auch solche ohne den
Wert. Bei F-03 kommen mit Kontext **alle acht Stellen von GB2025 S. 291**, die mit dem
Umsatz steht auf Rang 11.

| Im Mittel ueber 45 Anfragen, unter den ersten acht | ohne | mit |
|---|---:|---:|
| verschiedene Seiten | 7,1 | 5,3 |
| verschiedene Dokumente | 2,7 | 1,7 |

Fuer Fragen ueber mehrere Berichte ist das besonders unguenstig.

## Was daraus folgt

* **Kein Umbau des Einlesens.** Er haette alle Quellen zum erneuten Verarbeiten
  gezwungen und tauscht gefundene Werte gegen andere.
* **Der Wortlaut der Frage entscheidet oft mehr als die Einbettung.** Ohne Kontext
  liegt das Jahresergebnis 2025 je nach Formulierung auf Rang 2 bis 24, die
  Netto-Finanzschulden auf 25 bis 156. Raenge aus einer einzigen Formulierung, auch die
  bisherigen aus AP-M3, sind entsprechend vorsichtig zu lesen.

## Grenzen dieser Messung

* **Eine Variante.** Dateiname und Seitenkopf sind nur zusammen gemessen. Welcher Teil
  nuetzt oder schadet, ist offen, ebenso eine Obergrenze fuer Stellen je Seite, die das
  Verdraengen verhindern koennte.
* Die 150 Zeichen sind nach einem Blick auf einige Seiten gewaehlt, darunter GB2025
  S. 30 mit mehreren gesuchten Werten, aber vor dem ersten Rang.
* Gemessen sind Raenge, keine Antworten. Die Folgefragen S-01 und S-02 fehlen.
* Drei Berichte desselben Konzerns. Die Umformulierungen stammen vom Agenten.
