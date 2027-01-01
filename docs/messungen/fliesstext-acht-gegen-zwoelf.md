# Fliesstext — acht gegen zwoelf Textstellen an einem gewoehnlichen Bericht

**Status:** Einmalige Messung vom 31.12.2026, Stand `efcff05`. Messskript und PDF
sind nicht eingecheckt.

**Ergebnis:** An gewoehnlichem Fliesstext beantwortet die Anwendung Einzelfragen
zuverlaessig. Fragen, deren Antwort ueber das Dokument verteilt ist, bleiben mit acht
Textstellen oft unvollstaendig, mit zwoelf meistens nicht. Falsche Zahlen gab es in
keiner Einstellung. Daraufhin steht `RETRIEVAL_TOP_K` auf 12 (E-42).

## Anlass

Alle bisherigen Messungen zur Antwortqualitaet betrafen Geschaeftsberichte voller
Tabellen oder sehr kurze Dokumente. Ungeprueft war, was am ehesten hochgeladen wird:
ein laengerer, einspaltiger Text (B-4 im Abgabestand).

## Aufbau

* **Dokument:** ein erfundener Abschlussbericht ueber den Umbau einer Weberei zur
  Stadtbibliothek, 15 Seiten, rund 4600 Woerter, mit Kopfzeile und Seitenzahl. Erfunden,
  damit das Modell nichts aus seinem Vorwissen beantworten kann. Mit Absicht enthaelt er
  aehnliche Zahlen (Plan und Endstand), Gruende an mehreren Stellen und einen Betrag,
  den man ausrechnen muss.
* **Drei Fassungen,** aus Chrome als PDF gedruckt: ohne Silbentrennung (68
  Textstellen), mit automatischer Silbentrennung (67) und mit weichen Trennzeichen
  in jedem laengeren Wort (71).
* **21 Fragen,** jede dreimal je Fassung und Einstellung, zusammen 378 Durchgaenge.
  Vor jeder Frage war der Verlauf leer. Eine Frage besteht aus drei Schritten
  („Wer leitet die Bibliothek?", „Seit wann?", „Und wer war es davor?").
* **Ueber die API der Anwendung,** mit `gpt-6-luna` (`low`), `text-embedding-3-small`
  und Mindestaehnlichkeit 0,25. Erst alle Durchgaenge mit acht, dann alle mit zwoelf.
* **Auswertung:** zuerst maschinell nach Stichwoertern. Danach sind alle Antworten zu
  den ersten beiden Fassungen gelesen, bei der dritten die auffaelligen.

## Ergebnis fuer die beiden gewoehnlichen Fassungen

Gezaehlt sind richtige und vollstaendige Antworten von sechs.

| Frage | 8 | 12 | Was die uebrigen Antworten sagen |
|---|---:|---:|---|
| Warum hat sich die Eroeffnung verzoegert? | 0 | **6** | mit 8: Die Insolvenz des Fensterbauers fehlt immer, ohne Hinweis |
| Was wuerde man beim naechsten Mal anders machen? | 3 | **6** | mit 8: zwei von vier Punkten, mit dem Hinweis, dass zwei fehlen |
| Wie viel hat die Stadt selbst bezahlt? (Rechnung) | 4 | **6** | mit 8: „nicht angegeben" |
| Wie gross war die alte, wie gross ist die neue Bibliothek? | 3 | 3 | mit Silbentrennung fehlt die alte Flaeche immer, mit Hinweis |
| Warum sind die Solarmodule auf der Strassenseite? (falsche Annahme) | **3** | 0 | „Die gefundenen Textstellen beantworten diese Frage nicht." |
| 15 weitere Fragen, zusammen 90 Durchgaenge | 90 | 90 | |

Unter den 15 sind Fakten, Gruende, ein Verlauf ueber drei Schritte, eine englische
Frage und zwei, die das Dokument nicht beantwortet. Diese beiden wurden immer abgelehnt.

Die 21. Frage, **„Fasse das Dokument zusammen"**, ist nicht gezaehlt. Die Antworten geben
Thema und Verlauf richtig wieder, Gesamtkosten und Eroeffnungsdatum fehlen in allen
zwoelf. Mit acht Stellen wurden zweimal aus zu erneuernden Fensterdichtungen Fenster.

**Belege:** Bei zehn Fragen nach einer einzelnen Angabe stand sie bei jeder richtigen
Antwort mit acht Stellen auch in einer der belegten Textstellen. Mit zwoelf ist das
nicht nachgerechnet. Der Sprung zur markierten Stelle ist an einer Frage im Browser geprueft.

**Kleinere Maengel:** Die englische Frage wurde in beiden Einstellungen viermal von
sechs auf Deutsch beantwortet. Mit zwoelf Stellen tragen zwei richtige Antworten einen
unnoetigen Vorbehalt, etwa die Angabe sei nicht vollstaendig. Mit acht vermengt eine
Antwort die Mehrkosten mit der Verzoegerung durch die Pandemie.

## Warum Teile fehlen

Die gesuchte Textstelle liegt hinter dem achten Rang. Raenge ohne und mit
Silbentrennung:

| Gesucht | ohne | mit |
|---|---:|---:|
| Insolvenz des Fensterbauers | 12 | 10 |
| dritter und vierter Punkt der Lehren | 10 | 3 |
| Flaeche der alten Bibliothek | 8 | 19 |
| Gesamtkosten, bei der Zusammenfassung | 32 | 31 |
| Eroeffnungsdatum, bei der Zusammenfassung | 41 | 40 |

Bei der Insolvenz ist es knapp: Ohne Silbentrennung ist die Stelle die letzte, die mit
zwoelf noch hineinkommt. Der Zusammenfassung hilft keine Anzahl in dieser
Groessenordnung.

Bei der falschen Annahme liegt die richtige Stelle auf Rang 1. Dass die Anwendung
ablehnt, statt zu berichtigen, entscheidet das Modell.

## Weiche Trennzeichen zerreissen Woerter

Weiche Trennzeichen (`&shy;`) druckt Chrome als Leerzeichen, die auf der Seite nicht zu
sehen sind. Im Index steht dann „ent schied" statt „entschied", und so steht es auch im
Zitat. In dieser Fassung fehlen deutlich mehr Antworten: Das am haeufigsten
ausgeliehene Geraet findet die Anwendung in keinem von sechs Durchgaengen, in den
anderen Fassungen immer. Zwoelf Stellen beheben das nicht.

Betroffen sind Webseiten, die solche Zeichen setzen und als PDF gedruckt werden.
Gewoehnliche Silbentrennung am Zeilenende ist nicht betroffen. Behoben ist es nicht,
siehe `docs/offene-arbeitspakete.md`.

## Was daraus folgt

* **Fuer zwoelf spricht dieser Test, gegen zwoelf weiterhin F-04.** An den
  Geschaeftsberichten nennt die Anwendung dort mit zwoelf Stellen eine falsche Zahl mit
  Beleg, wo sie mit acht sagt, die Angabe fehle (`qa-23-nach-spaltentrennung.md`). Die
  Regel von dort, zwoelf nur ohne zusaetzliche falsche Zahlen zu empfehlen, ist damit
  nicht erfuellt. Die Abwaegung steht in E-42.
* **Zusammenfassungen brauchen etwas anderes als mehr Textstellen.**

## Grenzen dieser Messung

* Ein einziges Dokument, geschrieben von demselben Agenten, der auch die Fragen gestellt
  und ausgewertet hat.
* 15 Seiten. Bei einem sehr langen Fliesstext konkurrieren mehr Stellen um dieselben
  zwoelf Plaetze.
* Drei Durchgaenge je Fassung zeigen grobe Unterschiede. Ein Unterschied von einem oder
  zwei Durchgaengen kann Zufall sein.
* Token und Antwortzeiten sind nicht verglichen. An den Geschaeftsberichten waren es im
  Median 1640 gegen 2362 Eingabe-Token.
