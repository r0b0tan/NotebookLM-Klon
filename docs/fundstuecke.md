# Fundstücke

Protokoll der interessanten Fehler aus der Entwicklung. Nicht jeder Tippfehler,
sondern die Fälle, bei denen etwas **lautlos falsch** war oder bei denen eine
naheliegende Annahme nicht gestimmt hat.

Zweck: Material für das Loom-Video und die Frage „wo hat dich der Agent in die
Irre geführt" — und ein Gedächtnis dafür, welche Stellen hier empfindlich sind.

Jeder Eintrag: Symptom, Ursache, warum es gefährlich war, Behebung, Lehre.

---

## F-01 — pdfplumber ignoriert die CropBox

**Symptom:** Keines. Genau das ist das Problem — auf unbeschnittenen PDFs stimmt
alles.

**Ursache:** `page.bbox` und `page.width`/`page.height` beziehen sich bei
pdfplumber auf die MediaBox, Wortkoordinaten ebenfalls. PDF-Betrachter
rendern aber die CropBox. Bei einem beschnittenen Dokument wäre jedes Highlight
um den Versatz verschoben gewesen.

**Warum gefährlich:** Der Fehler tritt nur bei beschnittenen PDFs auf — und die
sind in der Praxis häufig (Druckvorstufe, Scans), im Testbestand aber selten.
Ein Fehler, den man erst beim Kunden sieht.

**Gefunden durch:** Die von Christoph vorgegebene Testmatrix enthielt explizit
eine versetzte CropBox. Ohne diese Vorgabe wäre das Fixture nie entstanden.

**Behoben durch:** Normalisierung gegen `page.cropbox` statt gegen
`page.width`/`page.height`. Konvention nachgemessen statt angenommen:
`(x0, top, x1, bottom)`, Ursprung oben links.

**Lehre:** Bei Koordinaten nie annehmen, welche Box gemeint ist. Nachmessen.

---

## F-02 — pdfplumber dreht bei /Rotate 180 und 270 die Zeichen um

**Symptom:** `vorkommen.` kommt als `.nemmokrov` zurück. Bei 90° dagegen alles
korrekt.

**Ursache:** pdfplumber rechnet Koordinaten korrekt in den Anzeigeraum um, setzt
den Wort-Text bei 180° und 270° aber aus den Glyphen in falscher Richtung
zusammen.

**Warum gefährlich:** Das ist der schlimmste Fehlertyp in einem RAG-System. Es
schlägt nichts fehl, die Seitenzahlen stimmen, die Koordinaten stimmen — nur der
indizierte Text ist Buchstabensalat. Das Dokument wäre dauerhaft unauffindbar
gewesen, ohne jede Fehlermeldung.

**Gefunden durch:** Den Test „alle vier Rotationen müssen byte-identischen
Seitentext liefern". Dieser Test ist stärker als jede Einzelprüfung, weil er
keine Erwartung an den Inhalt formuliert, sondern nur Gleichheit fordert.

**Behoben durch:** Rotation vor der Extraktion per pypdf auf 0 setzen,
Rechtecke anschließend explizit in den Anzeigeraum zurückdrehen.

**Verworfene Alternative:** `extract_words(use_text_flow=True)` — zerlegt bei
gedrehten Seiten die Wörter in Einzelzeichen (`D ie s e r`). Noch schlechter.

**Lehre:** Invariantentests („A und B müssen gleich sein") finden Fehler, die
Erwartungstests („A muss X sein") nie finden, weil man X falsch erwartet hat.

---

## F-03 — Der Test, der 100 % Tinte auf einem leeren Canvas gemessen hat

**Das lehrreichste Fundstück des Projekts.**

**Symptom:** Fünf Browser-Tests grün. Der Screenshot zeigte eine vollständig
leere Seite mit korrekt platziertem Highlight auf weißem Nichts.

**Ursache, zwei Fehler übereinander:**

1. *Die Komponente zeichnete nicht.* Das Zeichnen lief in einem
   `queueMicrotask` direkt nach dem Setzen der Seitenmaße — also **bevor**
   Angular das Template gerendert hatte. `querySelector` fand kein Canvas, die
   Schleife lief ins Leere, und die Methode meldete trotzdem „fertig".
2. *Die Messung hielt das für Erfolg.* Geprüft wurde „Anteil dunkler Pixel unter
   der Markierung > 2 %". Ein nie bemaltes Canvas liefert `(0, 0, 0, 0)` —
   Alpha null, aber die Luminanzrechnung sieht nur RGB und ergibt Schwarz. Ein
   leeres Canvas misst damit **100 % Tinte** und besteht jede Prüfung mühelos.

**Warum gefährlich:** Der Test war als objektive Gegenprobe gedacht — genau das
Werkzeug, dem man vertraut, wenn man nicht hinsieht. Er war schlimmer als kein
Test, weil er Sicherheit vortäuschte.

**Gefunden durch:** Den Screenshot anzusehen. Nicht durch einen Test.

**Behoben durch:**
- Zeichnen an eine `viewChildren`-Signal-Query gekoppelt, die erst anschlägt,
  wenn die Elemente im DOM stehen.
- Alpha-Prüfung in der Messung: Pixel mit Alpha < 250 zählen nicht.
- Zusätzliche Zustandsprüfung: Canvas darf nicht die Standardmaße 300×150
  haben, und über 95 % der Pixel müssen deckend sein.

**Lehre:** Ein grüner Test beweist, dass die Zusicherung hält — nicht, dass sie
die richtige war. Bei Pixelmessungen zuerst fragen, was ein *leeres* Ergebnis
liefern würde. Und: einmal hinsehen schlägt fünf grüne Tests.

---

## F-04 — Das „fertig"-Signal, das vom letzten Mal stammte

**Symptom:** Nach einem Zoomwechsel maß der Test die alte Darstellung. Canvas
war 595 px breit, erwartet wurden 1042 px.

**Ursache:** Das Flag `data-painted` stand direkt nach dem Klick noch vom
vorherigen Durchlauf auf `true`. Der Test wartete darauf und lief sofort durch —
bevor das neue Zeichnen überhaupt begonnen hatte.

**Behoben durch:** Das Signal sagt jetzt, **was** gezeichnet wurde, nicht nur
**dass** gezeichnet wurde: `data-rendered-zoom` trägt die tatsächlich
gezeichnete Zoomstufe.

**Lehre:** Ein boolesches „fertig" ist bei wiederholten Vorgängen nutzlos. Ein
Zustandssignal muss den Zustand identifizieren, nicht nur seine Existenz.

---

## F-05 — Zeichnen hing am Eingangswert statt am geladenen Zustand

**Symptom:** Nach F-04 immer noch rot, jetzt an der neuen, schärferen Prüfung.

**Ursache:** Der Zeichen-Effekt las direkt den Zoom-Eingang. Bei einer Änderung
lief er sofort los — mit den **alten** Seitenmaßen, weil das Laden asynchron
ist. Er zeichnete den alten Zustand und meldete ihn als neue Zoomstufe.

**Behoben durch:** Zoomstufe und Seitenmaße in *einem* Wert zusammengefasst
(`Layout`). Der Zeichen-Effekt liest nur noch diesen Wert, nie den Eingang.

**Lehre:** Zusammengehörige Werte, die nur gemeinsam gültig sind, gehören in ein
Objekt. Zwei Signale, die „eigentlich synchron" sein sollen, sind eine
Fehlerquelle mit Ansage.

---

## F-06 — Ich habe die falsche Ursache behauptet

**Symptom:** Nach dem ersten Browser-Lauf fielen unter anderem die Tests für
180°- und 270°-Rotation um. Naheliegende Vermutung: die Rotationsmathematik ist
falsch, denn kreuzvalidiert war bis dahin nur der 90°-Fall.

**Tatsächlich:** Die Mathematik stimmte exakt. Eine Gegenprobe gegen
pdfplumbers eigene Anzeigeraum-Koordinaten ergab bei allen drei Winkeln
Abweichung null. Die Ursache war F-03 — es wurde schlicht nie gezeichnet.

**Lehre:** Die zuletzt geänderte Komponente ist nicht automatisch die schuldige.
Erst messen, dann behaupten. Die Gegenprobe hat zehn Minuten gekostet und eine
Fehlersuche an der völlig falschen Stelle verhindert.

---

## F-07 — Abgebrochene Render-Vorgänge als unbehandelte Rejection

**Symptom:** Tests grün, aber im Browser-Log
`RenderingCancelledException: Rendering cancelled, page 1`.

**Ursache:** Beim Neuzuweisen von `canvas.width` bricht PDF.js einen laufenden
Render-Vorgang ab. Dessen Promise wird abgelehnt und von niemandem gefangen.

**Behoben durch:** Laufende Vorgänge vor dem Neuzeichnen explizit abbrechen und
die Ausnahme behandeln — ein Abbruch ist bei schnellen Zoomwechseln der
Normalfall, kein Fehler.

**Lehre:** Grüne Tests bei lautem Log heißt: der Test prüft das Log nicht.

---

## F-08 — Der Test, der die Markierung mit sich selbst verglichen hat

**Symptom:** Eine Mutationsprobe deckte es auf. Verschiebt man alle Rechtecke um
genau eine Zeile nach unten, hätte der Duplikat-Test rot werden müssen — er
blieb grün. Dieselbe Mutation ergab in wiederholten Läufen mal 9 grün, mal 8.

**Ursache:** Nach dem Klick auf „Vorkommen 2" wartete der Test auf
`[data-testid="markierung"]`. Diese Bedingung war aber bereits durch die
**alte** Markierung von Vorkommen 1 erfüllt. Je nach Timing maß der Test noch
die vorherige Stelle — und verglich sie dann mit sich selbst. Profilabstand
null, Prüfung bestanden.

Nachgemessen: beide Messungen lieferten identisch `y=98`, `dunkel=844`.

**Warum gefährlich:** Der Test war der einzige, der eine Verwechslung zwischen
zwei gleichlautenden Fundstellen überhaupt erkennen kann — also die Prüfung,
für die das Fixture eigens gebaut wurde. Und er war nicht durchgehend blind,
sondern nur manchmal: ein flakiger Test, dessen Flakigkeit nach oben zeigte.

**Behoben durch:** Die Markierung trägt die Zitat-ID
(`data-citation`). Der Test wartet gezielt auf die Markierung der angeklickten
Fundstelle, nicht auf irgendeine.

**Zusätzlich:** Eine seitliche Verschiebung erkannte zunächst nur 1 von 9
Tests, weil die Markierung dann immer noch auf derselben Textzeile liegt. Neu
geprüft wird deshalb die *Abdeckung*: eine korrekt sitzende Markierung
umschließt den Text über ihre ganze Länge. Danach erkennen 6 von 9 Tests die
Verschiebung.

**Lehre:** Ein Wartezustand, der schon vor der Aktion erfüllt ist, ist kein
Wartezustand. Beim Wechsel zwischen gleichartigen Elementen muss die Bedingung
das *neue* Element benennen.

### Mutationsprobe als Beleg

Jede Zeile ist ein absichtlich eingebauter Fehler, gegen den die unveränderte
Suite laufen muss. Reproduzierbar, jeweils mit frisch gestartetem Dev-Server:

| Eingebauter Fehler | Rote Tests |
|---|---|
| Komponente meldet „fertig", zeichnet aber nicht | **9 von 9** |
| Markierung eine halbe Seite zu tief | 7 von 9 |
| Markierung 10 % nach rechts verschoben | 6 von 9 |
| Markierung exakt eine Zeile zu tief | 2 von 9 |
| nichts verändert | 0 von 9 (dreimal bestätigt) |

Dass der Ein-Zeilen-Versatz nur zwei Tests auffällt, ist kein Mangel: Er lässt
sich grundsätzlich nur dort erkennen, wo der Inhalt der Nachbarzeile abweicht.
Genau dafür gibt es das Fixture mit dem doppelten Satz.

---

## F-09 — Die Markierung war die ganze Seite, und kein Test hat es gemerkt

**Symptom:** Keines. Alle 17 Integrationstests der neuen Kette waren beim
ersten Lauf gruen. Aufgefallen ist es erst, weil ich mir die tatsaechliche
API-Antwort ausgeben liess, statt dem Gruen zu glauben.

**Was tatsaechlich passierte:** Zwei Fehler uebereinander.

*Erstens* war das Testdokument zu kurz. Eine Seite mit vier Zeilen ergibt bei
1200 Zeichen Chunk-Groesse genau einen Chunk — also umfasste der Beleg die
gesamte Seite. Mein Test prueft, ob der Zielsatz *innerhalb* der Markierung
liegt. Das ist erfuellt, wenn man die ganze Seite markiert. Der Test konnte
zwischen „trifft die Stelle" und „faerbt alles ein" gar nicht unterscheiden.

*Zweitens* antwortete das Chatmodell-Double mit dem falschen Satz. Es nahm die
*gesamte* Nachricht als Frage — samt aller Textstellen. Damit deckte sich die
„Frage" mit jedem Satz des Dokuments, und gewonnen hat schlicht der laengste.
Auf die Frage nach der Kuendigungsfrist kam „Wird nicht gekuendigt, verlaengert
sich die Laufzeit automatisch."

Beide Fehler zusammen ergaben eine gruene Suite, eine falsche Antwort und eine
Markierung ueber die halbe Seite.

**Warum gefaehrlich:** Das Double traegt die Beweislast der gesamten
Integrationstests. Ein stilles Fehlverhalten dort erzeugt gruene Tests, die
nichts belegen. Und die zu grosszuegige Pruefung der Markierung haette auch
einen echten Fehler in der Koordinatenkette durchgelassen.

**Behoben durch:**

- Das Double trennt Frage und Textstellen (`_frage`, `_kontextbloecke`), und es
  hat jetzt eigene Tests — `backend/tests/test_fakes.py`.
- Das Fixture ist dicht beschrieben, sodass jede Seite mehrere Chunks ergibt.
  Erst dann ist Praezision ueberhaupt messbar.
- Drei Tests grenzen nach oben ab: Die Markierung darf nicht mehr als die halbe
  Seitenhoehe abdecken, nicht in die erste Zeile der Seite reichen und nicht
  mehr als ein kleines Vielfaches der Hoehe des Zielsatzes umfassen.

**Mutationsprobe danach:** „Markierung ueber die ganze Seite" faerbt jetzt 4
von 20 Tests rot, vorher 0.

**Lehre:** Eine Pruefung, die nur nach unten abgrenzt („der Text liegt darin"),
ist halb so viel wert wie eine, die auch nach oben abgrenzt („und nicht viel
mehr"). Und: Ein Testdouble ist Produktionscode fuer die Aussagekraft der
Tests — es gehoert selbst geprueft.

---

## F-10 — Text hinter der Beschnittkante landete im Index

**Symptom:** Normalisierte y-Koordinaten bis 1,149 — also ausserhalb der Seite.
Gefunden, weil ein Test die Rechtecke gegen das Einheitsquadrat prueft und das
neue, dichtere Fixture ihn zum ersten Mal wirklich forderte.

**Ursache:** Eine CropBox blendet Inhalt aus, sie entfernt ihn nicht.
Druckmarken, Schnittzugaben, ein abgeschnittener Fussbereich — all das steht
weiter im PDF. pdfplumber liefert dafuer Koordinaten ausserhalb der CropBox,
und die Normalisierung macht daraus Werte ausserhalb von 0..1.

**Warum gefaehrlich — zwei Folgen, beide still:**

1. Der Viewer zeichnet eine Markierung neben die Seite. Man sieht keinen
   Fehler, man sieht einfach nichts.
2. **Unsichtbarer Text wird zitierfaehig.** Die Anwendung antwortet dann mit
   einem Beleg, den der Nutzer im PDF nicht finden kann — weil er dort nicht
   angezeigt wird. Das ist der schlimmere Fall: eine Antwort, die sich nicht
   nachpruefen laesst, obwohl genau die Nachpruefbarkeit der Zweck dieser
   Anwendung ist.

**Behoben durch:** `clip_to_page` in `extract.py`. Woerter ausserhalb der
CropBox entfallen, teilweise sichtbare werden beschnitten. Wichtig dabei die
Reihenfolge: Erst werden die sichtbaren Woerter bestimmt, dann wird daraus der
Seitentext gebaut. Andersherum waeren alle Offsets hinter einem verworfenen
Wort um dessen Laenge verschoben gewesen.

**Nebenbefund im eigenen Werkzeug:** Mein Fixture-Generator zeichnete 33 Zeilen
bei Zeilenabstand 28 auf eine A4-Seite — die letzten Zeilen lagen unterhalb des
Seitenrands. Reportlab tut das klaglos. Der Generator prueft das jetzt und
bricht ab.

**Lehre:** Ein Koordinatensystem braucht nicht nur einen Nullpunkt, sondern
auch einen Rand. Und bei einem PDF ist der sichtbare Rand nicht die Seite,
sondern die CropBox — zum zweiten Mal nach F-01.

---

## F-11 — Ein Test, der etwa jedes fuenfundzwanzigste Mal umkippt

**Symptom:** Im Gesamtlauf fielen einmal vier Tests mit `401 Nicht angemeldet`
aus, ein andermal brach der Lauf nach 5,75 statt 17 Sekunden mit 39
Fixture-Fehlern ab. Fuenfzehn, dann zwanzig weitere Laeufe waren sauber.

**Wie eingegrenzt:** Die Tokengueltigkeit betraegt 3600 Sekunden, der Lauf
dauert 18 — Ablauf schied aus. Der Zusammenbruch lag nicht in den Tests,
sondern in der Fixture, die die beiden Konten anlegt und anmeldet.

**Wahrscheinliche Ursache, nicht bewiesen:** GoTrue begrenzt den
`/token`-Endpunkt. Die lokale Instanz ist auf
`GOTRUE_RATE_LIMIT_TOKEN_REFRESH=150` je fuenf Minuten und IP gesetzt. Jeder
Suitendurchlauf meldet zwei Konten an; beim wiederholten Laufen in einer
Schleife — genau das hatte ich getan — kommt man dem nahe. Ich habe es nicht
auf dem Praesentierteller reproduzieren koennen und schreibe es deshalb als
*wahrscheinlich*, nicht als geklaert.

**Was ich geaendert habe:**

- Die Fixture meldet sich bei einem Fehlschlag ein zweites Mal an und bricht
  sonst mit Klartext ab, der die vermutete Ursache und den Ausweg nennt.
  Der Wiederholungsversuch gilt der Infrastruktur, nicht dem Pruefgegenstand:
  Geprueft wird RLS, nicht die Ratenbegrenzung von GoTrue.
- 39 nichtssagende Fixture-Fehler werden damit zu einer Meldung, die sagt,
  was los ist.

**Nebenfund, und der ist der wertvollere:** Beim Nachgehen fiel auf, dass ein
**nicht erreichbarer Schluesselendpunkt als `401 Nicht angemeldet`** nach
aussen ging. Das ist falsch, und zwar nicht nur begrifflich: Das Token des
Nutzers ist in Ordnung, der Server kann es nur gerade nicht pruefen. Eine
Oberflaeche, die auf 401 reagiert, meldet den Nutzer ab und schickt ihn zur
Anmeldung — wo ihn dieselbe Stoerung erneut trifft. Aus einer Sekunde Stoerung
wird ein verlorenes Formular und ein Ablauf, den niemand versteht.

Jetzt kommt in diesem Fall ein `503` mit `Retry-After`, und im Log steht ein
`ERROR` statt eines beilaeufigen `INFO`. Belegt durch
`test_unerreichbarer_jwks_endpunkt_ergibt_503` — ohne die Korrektur wird der
Test rot, nachgeprueft.

**Lehre:** Einem flakigen Test nachzugehen lohnt sich auch dann, wenn die
Flakigkeit selbst harmlos ist. Der eigentliche Fund lag daneben.

---

## Kleinkram aus Versionsunterschieden

Keine Denkfehler, aber Zeitfresser — festgehalten, damit sie es nicht zweimal
sind:

| Fund | Realität |
|---|---|
| `PDFDocumentProxy.destroy()` | Existiert in pdfjs-dist 6 nicht. Aufgeräumt wird über `PDFDocumentLoadingTask.destroy()`; das Dokument selbst kennt nur `cleanup()`. |
| `getDocument(url)` | Nimmt in Version 6 nur noch ein Objekt: `getDocument({ url })`. |
| Angular-Version | Die Discovery nannte Angular 21. `npx @angular/cli@latest` legt **Angular 22** an. Das war keine Abwägung, sondern das Ergebnis von `@latest` — die Versionswahl wurde faktisch an das Werkzeug delegiert. Ergebnis hier unkritisch (Vitest als Standard-Runner, zoneless als Default, Signal-APIs), aber als Vorgehen zu bequem: Bei einem Breaking Change wäre das teuer geworden. |

---

## Die drei, die ich im Video erzählen würde

1. **F-02** — zeigt, warum ich einen Spike vor der Implementierung mache: ein
   Fehler, der nichts kaputt macht, sondern nur still falsche Daten erzeugt.
2. **F-03 und F-08** — zeigen, dass ich Tests misstraue, die ich selbst
   geschrieben habe: einmal aufgedeckt durch einen Blick auf den Screenshot,
   einmal durch eine Mutationsprobe. Ein Test, der nie rot war, hat nichts
   bewiesen.
3. **F-06** — zeigt, wie ich mit einer falschen Hypothese umgehe: nachmessen,
   korrigieren, weitermachen.
