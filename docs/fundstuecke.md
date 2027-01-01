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

**Nachtrag 2026-12-23.** Zweimal wieder aufgetreten, und beide Male war es
*nicht* dasselbe:

- Einmal fünf Fixture-Fehler in den Backend-Tests, Meldung nicht gesichert —
  danach drei saubere Läufe hintereinander. Weiterhin offen.
- Einmal im Browserlauf, und dort ließ sich die Ursache festnageln: ein
  einzelner Statusabruf mit `401`, der die Abfrageschleife beendete. Das war
  ein eigener Fehler, siehe F-18, und hat mit der Ratenbegrenzung nichts zu
  tun.

Seitdem schreibt der Browsertestlauf jede API-Antwort mit Fehlerstatus mit und
hängt die Fehlermeldung der Seite an den Fehlschlag an. Das Nicht-Sichern der
Meldung war beim ersten Mal der teuerste Teil.

**Nachtrag 2026-12-24 — die Ursache steht fest.** Wieder aufgetreten, und
diesmal lief das `INFO`-Log mit. Sechzehn von siebzehn Fixture-Fehlern tragen
dieselbe Zeile:

```
INFO app.auth:auth.py:125 Token abgelehnt: The token is not yet valid (iat)
```

Das Token ist **aus Sicht des Servers in der Zukunft ausgestellt**. GoTrue
setzt `iat` mit der Uhr seines Containers, geprüft wird gegen die Uhr des
Python-Prozesses auf dem Host. Unter WSL2 driften die beiden, und WSL2
korrigiert seine Uhr gelegentlich sprunghaft — auch rückwärts. PyJWT prüft
`iat` ohne Toleranz, also wird ein frisch und korrekt ausgestelltes Token
abgelehnt.

Damit erklärt sich alles, was vorher unzusammenhängend aussah: dass es ganze
Fixtures trifft statt einzelner Tests (betroffen ist das gerade erst
ausgestellte Token), dass es in Schüben kommt (die Drift ist mal da, mal
nicht), und auch der Fall vom Vormittag, in dem ein Upload mit `201` durchging
und die unmittelbar folgende Statusabfrage mit `401` zurückkam — dazwischen
muss die Hostuhr rückwärts gesprungen sein. Dass `GOTRUE_RATE_LIMIT_TOKEN_REFRESH`
die Ursache sei, war eine plausible Vermutung und falsch. Der Mitschnitt liegt
im Sitzungsordner.

**Das ist keine reine Testumgebungsfrage.** Auch zwischen zwei
NTP-synchronisierten Maschinen liegen Millisekunden, und zwischen Supabase und
dem eigenen Server liegt mehr. Trifft es dort zu, bekommt ein ordentlich
angemeldeter Nutzer ein „Nicht angemeldet" und wird abgemeldet — derselbe
Ablauf, den der Nebenfund oben für den Schlüsselendpunkt schon einmal
abgeräumt hat.

**Und es trifft die Anwendung, nicht nur die Tests.** Im Browserlauf
derselben Stunde, einmal unter vier Durchläufen: drei `401` hintereinander auf
`/api/notebooks/...`, `/sources` und `/messages` — unmittelbar nach einer
erfolgreichen Anmeldung. Die Oberfläche zeigte „Nicht angemeldet." auf einem
Notizbuch, das dem angemeldeten Nutzer gehört. Genau der Ablauf, der einem
Prüfenden passieren kann. Dass der Mitschnitt das in einer Minute zeigt statt
in einem Nachmittag, ist der Ertrag von F-18.

**Behoben, nach Freigabe.** Weil es die Tokenprüfung betrifft, lag die
Entscheidung bei Christoph; sie fiel auf `options={"verify_iat": False}` in
`decode_token`. Die Begründung steht als Kommentar an der Option selbst: `iat`
sagt nur, *wann* das Token entstanden ist, nicht wie lange es gilt. Dass es
echt ist, sagt die Signatur; wie lange es gilt, sagen `exp` und `nbf`; für wen
es gilt, sagen `aud` und `iss`. Alle vier bleiben scharf.

Drei Tests halten das fest, und zwei davon grenzen nach oben ab — die Prüfung
soll ja nicht einfach weicher werden, sondern genau an dieser einen Stelle:

| Test | sichert |
|---|---|
| `test_token_mit_iat_in_der_zukunft_wird_angenommen` | eine vorgehende Uhr bei Supabase meldet niemanden mehr ab |
| `test_abgelaufenes_token_bleibt_abgelehnt_trotz_iat_in_der_zukunft` | `exp` gilt weiterhin, auch bei widersprüchlichen Zeitstempeln |
| `test_nbf_in_der_zukunft_bleibt_abgelehnt` | die Zusage „gilt erst ab" bleibt bindend |

**Die Gegenprobe ist hier das Interessante.** Baut man die Option wieder aus,
wird genau ein Test rot — der erste. Setzt man stattdessen die naheliegende
Alternative ein, ein pauschales `leeway=600`, werden **zwei** Tests rot, und
einer davon ist `test_abgelaufenes_token_ergibt_401`, der schon vorher da war:
`leeway` hätte ein seit einer Minute abgelaufenes Token wieder gültig gemacht.
Dass der schlechtere der beiden Wege einen bestehenden Sicherheitstest kippt,
ist der beste Beleg dafür, dass die Tests an der richtigen Stelle greifen.

**Lehre, zum zweiten Mal an derselben Stelle:** Ich hatte hier eine Vermutung
als wahrscheinliche Ursache notiert und sie dreimal zitiert, ohne sie je zu
belegen. Gekostet hat es nichts, weil sie als Vermutung markiert war —
geklärt hat sie auch nichts. Was geholfen hat, war ein mitlaufendes Log. Siehe
auch F-19: dieselbe Uhrendifferenz, zwei völlig verschieden aussehende
Symptome.

---

## F-12 — Auf dem Telefon lief die Seite 279 Pixel aus dem Bild

**Symptom:** Der Browsertest auf 390 Pixel Breite meldete nach einem Klick auf
ein Zitat eine horizontale Überbreite von 279 Pixeln. Alles war erreichbar —
aber nur mit seitlichem Scrollen.

**Ursache:** Das Raster war mit `grid-template-columns: 16rem 1fr 1.2fr`
aufgebaut. Eine `1fr`-Spalte schrumpft **nicht** unter die Breite ihres
Inhalts: `minmax(auto, 1fr)` ist die Vorgabe, und `auto` heißt hier
„mindestens so breit wie der Inhalt". Das PDF-Canvas ist aber so breit wie die
gerenderte Seite, also deutlich breiter als ein Telefon.

**Korrektur:** `minmax(0, 1fr)` statt `1fr`, zusätzlich `min-width: 0` auf den
Abschnitten. Beides zusammen erlaubt der Spalte, kleiner als ihr Inhalt zu
werden; den Rest erledigt `overflow: auto` im Betrachter.

**Lehre:** Ein Layout, das auf dem Entwicklungsrechner passt, ist nicht
geprüft. Der Test misst die Überbreite, statt einen Screenshot zu vergleichen —
eine Zahl, die rot wird, schlägt ein Bild, das jemand ansehen müsste.

---

## F-13 — Ein Testlauf, der Prüferkonten in Produktion hätte zurücksetzen können

**Symptom:** Keines. Genau das ist der Punkt.

**Der Fund:** `globalSetup` von Playwright ruft vor **jedem** Browsertestlauf
`pruefkonten.py` auf. Das Skript arbeitet mit dem Service-Role-Key in der
Nutzerverwaltung und setzt Passwörter zurück. Welche Instanz es trifft, stand
allein in der `SUPABASE_URL` der `.env`. Ein Lauf mit der falschen `.env` —
etwa nach einem Deployment-Versuch — hätte die Konten einer anderen Instanz
überschrieben. Unbeaufsichtigt, als Vorbereitungsschritt eines Testlaufs.
Dazu standen die Passwörter fest im Quelltext, in zwei Dateien.

Gefunden hat das nicht ein Test, sondern Christoph beim Durchsehen der
Prioritätenliste. Ich hatte den Setup als Infrastruktur abgehakt.

**Drei Schranken statt einer:**

1. `PRUEFKONTEN_ZIEL` muss die Ziel-URL **wörtlich** nennen. Ein Ja-Flag
   (`ERLAUBT=1`) hätte nichts genützt: Es wäre aus einer Shell in die nächste
   gewandert und hätte dann für eine ganz andere Instanz gegolten. Die Freigabe
   muss die Instanz benennen, die sie freigibt.
2. Die Passwörter kommen aus der Umgebung, ohne Ausweichwert, mindestens zwölf
   Zeichen.
3. Ein vorhandenes Konto wird nur angefasst, wenn es die Markierung
   `pruefkonto` in den Nutzer-Metadaten trägt. Ein echtes Konto mit derselben
   Adresse bleibt unberührt — das Skript bricht ab, statt es zu übernehmen.

Alle vier Abbruchwege sind an der laufenden Instanz vorgeführt worden, nicht
nur im Test: ohne Freigabe, mit Freigabe für eine fremde Instanz, ohne
Passwörter und mit einem unmarkierten Konto.

**Lehre:** Gefährlich ist nicht der Code, der Daten löscht, sondern der, der es
unbeaufsichtigt und regelmäßig tut. Ein Vorbereitungsschritt eines Testlaufs
bekommt dieselbe Prüfung wie ein Produktionsskript — er läuft nur öfter.

---

## F-14 — Der Betrachter wartete auf ein Canvas, das nie neu entsteht

**Symptom:** Nach dem Umbau auf bedarfsweises Rendern sprang der Betrachter vom
Zitat auf Seite 180 zwar richtig an. Ein zweites Zitat auf Seite 42 ließ ihn
aber auf 180 stehen: `data-painted` fiel auf `false` und kam nie zurück.

**Ursache:** Der Zeichenschritt verglich zur Sicherheit das Attribut
`data-page` des Canvas mit der gewünschten Seite und brach ab, wenn es nicht
passte — „das Template hat noch das alte Canvas, der nächste Durchlauf holt es
nach". Den nächsten Durchlauf gab es nie: Angular verwendet beim Seitenwechsel
**dasselbe** Canvas-Element weiter und ändert nur das Attribut. Die
`viewChildren`-Query liefert dann keinen neuen Wert, der Effekt läuft kein
zweites Mal, und die Bedingung, auf die er wartet, tritt nie ein.

**Korrektur:** Der Abgleich ist weg. Das Canvas ist nur die Fläche; welche
Seite darauf landet, entscheidet der geladene Zustand, und ob das Ergebnis noch
gilt, entscheidet der Token (F-04, F-05).

**Lehre:** Eine Sicherheitsabfrage, die auf ein Ereignis wartet, muss wissen,
wer dieses Ereignis auslöst. Hier wartete sie auf etwas, das das Framework aus
gutem Grund gar nicht tut.

---

## F-15 — Zwei grüne Tests, die beide nichts bewiesen haben

Der unangenehmste Eintrag dieses Durchgangs, weil es zweimal dasselbe Muster
war und ich es beim ersten Mal nicht erkannt habe.

**Erster Fall.** Der Test „ein Zitat auf Seite 180 rendert genau diese Seite"
war grün. Die Mutationsprobe — den Zusammenhang zwischen Fundstelle und
angezeigter Seite kappen — ließ ihn **grün** bleiben. Grund: Beim *Laden* eines
Dokuments bestimmt die anliegende Fundstelle die Startseite, dafür braucht es
den geprüften Codepfad nicht. Der Test prüfte also etwas, das auch ohne ihn
funktioniert hätte.

Erst ein zweites Zitat auf einer anderen Seite **desselben, bereits geladenen**
Dokuments machte den Unterschied messbar.

**Zweiter Fall, direkt dahinter.** Auch das blieb grün. Diesmal, weil jeder
Klick auf einen Beleg eine neue Signed URL holte — und eine neue URL ist für
den Betrachter ein neues Dokument. Er lud die Datei jedes Mal vollständig neu
herunter und las sie neu ein. Damit lief auch der zweite Klick über den
Ladepfad, und der Seitenwechsel wurde wieder nicht geprüft.

Das war nicht nur ein Testproblem: Es hob den Gewinn des bedarfsweisen
Renderns zur Hälfte wieder auf. Gespart wurde das Zeichnen von 199 Seiten,
bezahlt weiterhin der vollständige Download — bei jedem Klick. Seitdem wird die
URL wiederverwendet, solange sie gilt (200 von 300 Sekunden).

**Erst danach** wurde die Mutationsprobe rot: Ohne den Zusammenhang
Fundstelle → Seite bleibt der Betrachter auf 180 stehen, obwohl der Beleg auf
42 zeigt.

**Lehre:** Ein grüner Test sagt nichts, bevor er einmal rot war. Und wenn eine
Mutationsprobe *nicht* anschlägt, ist das kein Entwarnungssignal, sondern ein
Befund: Entweder prüft der Test etwas anderes als gedacht, oder der geprüfte
Code ist überflüssig. Hier war beides zu klären — und dahinter lag ein echter
Leistungsfehler, den kein Test gesucht hätte.

---

## F-16 — Die eigene Testsuite hat ihr Fragenkontingent aufgebraucht

**Symptom:** Nach dem Einbau des Tageslimits fiel im Gesamtlauf der
Browsertests mal dieser, mal jener Test um — nie derselbe, nie reproduzierbar
im Einzellauf.

**Ursache:** Prüfkonto 1 stand bei **70 gestellten Fragen** gegen ein Limit von
50. Die Tests räumen ihre Notizbücher am Ende auf, und mit dem Notizbuch
verschwinden die Nachrichten — aber ein *fehlgeschlagener* Test kommt nicht
mehr bis zum Aufräumen. Jeder Fehlschlag ließ also Fragen im Zähler zurück, bis
der nächste Lauf an der Grenze scheiterte. Ein Lauf hing damit von der
Vorgeschichte des vorherigen ab.

**Korrektur:** Der Vorbereitungsschritt löscht die Notizbücher der Prüfkonten
(`--daten-loeschen`), bevor der Lauf beginnt. Bewusst nicht im Normalbetrieb
des Skripts: Gegen die Instanz der Abgabe würde das die Arbeit der Prüfenden
löschen, während sie noch daran sitzen.

**Lehre:** Eine Kostenbremse bremst auch die eigene Entwicklung — das ist
richtig so, aber es muss jemand einplanen. Und: Ein Aufräumschritt am Ende
eines Tests räumt genau dann nicht auf, wenn es darauf ankäme.

---

## F-17 — Eine Liste, die aussah wie alles, waren 50 von 84

**Symptom:** Der Vorbereitungsschritt der Browsertests brach ab mit
`AuthApiError: A user with this email address has already been registered` —
beim Anlegen eines Kontos, das es nachweislich gab und das das Skript zuvor
hunderte Male korrekt *aktualisiert* hatte.

**Ursache:** `service.auth.admin.list_users()` liefert eine **Seite**, nicht
alle Konten. Die Vorgabe sind 50. Das Skript baute daraus sein Verzeichnis
vorhandener Konten, fand `pruefer1@example.test` nicht darin und schloss auf
„gibt es noch nicht".

Warum es so lange gut ging: Die Integrationstests legen je Sitzung ein
Wegwerfkonto an. Nach genügend Läufen standen 84 Konten in der lokalen Instanz
— und die Prüfkonten rutschten auf Seite 2. Bis dahin war die ungeblätterte
Abfrage sachlich richtig.

**Korrektur:** `konten_durchblaettern()` holt Seite für Seite, bis eine Seite
weniger als 50 Einträge liefert. Der Randfall ist dabei der interessante: Bei
*genau* 50 ist nicht erkennbar, ob noch etwas folgt — es braucht eine weitere
Abfrage. Genau das prüft ein Test.

**Lehre:** Eine paginierte API, die man ohne Seitenangabe aufruft, antwortet
nicht mit „alles", sondern mit „der Anfang" — und sieht dabei aus wie „alles".
Der Fehler war von Anfang an da und wurde erst durch die Datenmenge sichtbar;
kein Test hätte ihn gefunden, der nicht genau danach sucht.

**Offen geblieben:** Die Wegwerfkonten der Integrationstests häufen sich weiter
an. Für die lokale Instanz ist das Kosmetik, für die Abgabe-Instanz wäre es
keine. Noch nicht entschieden, ob die Tests selbst aufräumen oder ob das ein
eigener Schritt wird.

---

## F-18 — „Hängt bei der Verarbeitung" hieß: ein einziger Abruf ging daneben

**Symptom:** Im Gesamtlauf der Browsertests blieb der 200-Seiten-Upload 90
Sekunden lang auf `processing` stehen — 179 Abfragen lang derselbe Zustand. Im
Einzellauf war die Quelle nach rund zehn Sekunden fertig.

**Wie gefunden:** Nicht durch Nachdenken. Der Testlauf schreibt seit diesem
Durchgang jede API-Antwort mit Fehlerstatus mit (die Lücke, die bei F-11
gefehlt hat). Im Protokoll stand neben den erwarteten 404ern des
Fremdzugriff-Tests genau eine Zeile:

```
[api] 401 GET http://127.0.0.1:4200/api/sources/6b805670-…
```

**Ursache:** Die Abfrageschleife rief `api.source()` ohne Absicherung auf. Ein
einziger misslungener Abruf beendete sie als unbehandelte Rejection. Die Quelle
war im Backend längst fertig — die Oberfläche fragte nur nie wieder nach.

Das Symptom hat mit der Ursache nichts zu tun: „hängt bei der Verarbeitung"
klingt nach Einlesen, Embeddings, Hintergrundaufgabe. Tatsächlich war die
Verarbeitung fertig und das Fragen zu Ende.

**Korrektur:** Die Schleife fängt Fehler ab und fragt weiter. Nach drei
Fehlschlägen **hintereinander** gibt sie auf und zeigt die Meldung — dauerhaft
weiterzufragen wäre bei einer wirklich beendeten Sitzung ebenso falsch.

**Was offen bleibt:** *Warum* dieser eine Abruf ein 401 bekam, ist nicht
geklärt. Das Token war in der Sekunde davor und danach gültig. Behoben ist die
Folge, nicht die Ursache — und das ist hier bewusst so: Eine Statusabfrage, die
an einem einzelnen Fehlschlag stirbt, ist unabhängig von dessen Grund falsch
gebaut.

**Lehre:** Zwei Stück. Erstens: Eine Schleife, die etwas abfragt, muss den
Fehlschlag einer einzelnen Abfrage überleben — sonst wird aus einem
Sekundenproblem ein Dauerzustand. Zweitens, und das war der eigentliche Gewinn:
Ein Testlauf, der fehlgeschlagene API-Aufrufe mitschreibt, braucht für so etwas
fünf Minuten statt eines Nachmittags. Bei F-11 fehlte genau das.

---

## F-19 — 1,2 Sekunden gegen 1 Sekunde, gemessen von zwei verschiedenen Uhren

**Symptom.** `test_haengende_quelle_wird_nach_der_frist_freigegeben` war im
Einzellauf grün und im Gesamtlauf etwa jedes dritte Mal rot — mit
`assert 'processing' == 'failed'`. Das sieht aus wie ein Fehler in der
Freigabe abgebrochener Verarbeitungen und sah auch für mich zuerst so aus.

**Ursache.** Der Test versetzt eine Quelle nach `processing`, setzt die Frist
auf eine Sekunde, schläft 1,2 Sekunden und fragt dann den Status ab. Die
Freigabe vergleicht `updated_at` gegen `datetime.now(UTC)`. Nur: `updated_at`
schreibt ein Datenbanktrigger, also die Uhr von Postgres im Container —
verglichen wird gegen die Uhr des Python-Prozesses. Zwischen beiden liegen
leicht einige hundert Millisekunden. Von den 200 ms Sicherheitsabstand blieb
damit unter Last nichts übrig. Nicht die Freigabe war unzuverlässig, sondern
die Messung.

**Korrektur.** Kein fester Schlaf mehr, sondern eine begrenzte Abfrage: bis zu
fünf Sekunden lang fragen, bis der Status den Zustand „in Arbeit" verlassen
hat. Das verwässert die Aussage nicht, weil die Abgrenzung nach oben in einem
eigenen Test steht — mit einer Frist von einer Stunde wird eben nicht
freigegeben, wie lange man auch abfragt. Gegenprobe: Wer die Freigabe
ausbaut, bekommt vier rote Tests mit der Meldung „nach 5.0 s noch immer
processing".

**Lehre:** Ein Test, der zwei Uhren vergleicht, braucht entweder einen
Abstand, der größer ist als die mögliche Abweichung, oder gar keinen Abstand,
sondern eine Bedingung. 200 Millisekunden Puffer sind kein Abstand, sondern
eine Wette. Und: Ein roter Test, der im Einzellauf grün wird, ist keine
Begründung zum Weitermachen — hier hätte ich beinahe eine korrekte Funktion
für kaputt gehalten und umgebaut.

**Nachspiel.** Dieselbe Uhrendifferenz steckt hinter F-11, dem flakigen Test,
den ich dreimal als Ratenbegrenzung abgelegt hatte: Dort lehnt der Server
ein Token ab, weil dessen `iat` aus seiner Sicht in der Zukunft liegt. Zwei
Symptome, die nichts miteinander zu tun zu haben schienen, eine Ursache.

---

## F-20 — Eine Testsuite, die 185 Tests meldete und keinen einzigen ausführte

**Symptom:** Keines, und das ist wieder der Punkt. `pytest -m "not integration"`
meldete `185 skipped` und Exit-Code 0. Wer nur auf den Rückgabewert schaut —
ein Skript, ein Hook, eine CI — sieht einen erfolgreichen Lauf.

**Der Fund:** `pytest_collection_modifyitems` in
`backend/tests/integration/conftest.py` hängte den Skip-Marker an **alle**
Items der Session. Der Hook wird zwar nur in diesem Verzeichnis *definiert*,
aber für den gesamten Lauf *gefragt*, und `items` ist die Liste aller
gesammelten Tests, nicht die des eigenen Verzeichnisses. Fehlte eine der drei
`SUPABASE_*`-Variablen in der Umgebung, bekam damit jeder Test im Repository
den Marker — auch `test_extract.py` und `test_chunking.py`, die Supabase nie
anfassen. Nachgemessen: Einzeln aufgerufen laufen dieselben Tests ohne jede
Supabase- oder OpenAI-Variable grün durch. Die Abhängigkeit war reiner
Kollateralschaden.

Aufgefallen ist es nicht im Testlauf, sondern beim Durchsehen der
Projektkonfiguration für einen Pre-Commit-Hook: Die Regel „bestehende Tests als
Baseline ausführen" ist wertlos, solange die Baseline auch dann grün meldet,
wenn sie leer ist.

**Zweiter Fund im selben Code:** `pytestmark = pytest.mark.integration` stand in
der conftest.py — und hat dort **keine Wirkung**. Empirisch geprüft in einem
Wegwerf-Projekt: Der Test wurde unter `-m "not foo"` trotzdem gesammelt. Die
Abgrenzung funktioniert nur deshalb, weil alle sechs Integrationsmodule den
Marker zusätzlich selbst setzen. Die Zeile ist entfernt; sie sah aus wie eine
Regel und war keine.

**Korrektur:** Der Hook grenzt über den Pfad ab, nicht über den Marker. Der
Marker hängt daran, dass jedes Modul ihn selbst setzt; der Pfad sagt, was
gemeint ist — alles in diesem Verzeichnis braucht die lokale Instanz.

**Warum der Regressionstest einen eigenen Aufruf braucht.** Der erste Entwurf
hätte nichts getaugt: Ein Wächter, der in `tests/` liegt, bekommt in leerer
Umgebung denselben Skip-Marker wie alles andere und schweigt genau in dem
Zustand, den er melden soll. Gefunden hat das Christoph, nicht ich.
`backend/tests/test_testumgebung.py` wird deshalb mit einem eigenen
pytest-Aufruf geprüft — dann wird die Conftest des Integrationsverzeichnisses
gar nicht erst geladen — und startet seinerseits einen Unterprozess über den
*gesamten* Baum mit bereinigter Umgebung. Gelesen wird das Ergebnis als
JUnit-XML, nicht aus der Textausgabe, und geprüft wird der Ausgang der Fälle,
nicht ihre Anzahl: Die Zahl der Tests änderte sich schon während dieses
Arbeitspakets von 185 auf 188.

**Konsequenz für die CI:** Der Unit-Job läuft **ohne** jede
Supabase-Konfiguration. Das ist kein Nebeneffekt, sondern der eigentliche
Regressionsschutz — und zusätzlich bricht der Job ab, wenn null Tests
ausgeführt wurden. Ein Exit-Code allein ist als Erfolgskriterium zu wenig.

**Lehre:** „Grün" ist keine Aussage, solange nicht feststeht, wie viele Tests
*gelaufen* sind. Ein übersprungener Test ist kein bestandener Test, und ein
Werkzeug, das beides mit demselben Exit-Code quittiert, braucht eine zweite
Frage. Dieselbe Klasse wie F-09 und F-15: Die Testmechanik ist Produktionscode
für die Aussagekraft der Tests.

---

## F-21 — Ein frischer Klon war nicht lauffähig, und niemand konnte es merken

**Symptom:** Auf dem Entwicklungsrechner keines. 190 Tests grün, Anwendung
läuft, nichts deutet auf etwas hin.

**Ursache:** `langchain-core` wird vom Produktivcode auf Modulebene importiert
— `app/rag/llm.py`, `answer.py` und `fakes.py` —, `langchain-openai` im
Funktionsrumpf von `llm.py`, `reportlab` von der Fixture-Erzeugung. Keines der
drei stand in `backend/pyproject.toml`. Sie lagen im `.venv`, von Hand
installiert, irgendwann unterwegs. Damit ergab `pip install -e "backend[dev]"`
ein Backend, das sich nicht importieren lässt.

**Warum gefährlich:** Der Fehler ist auf dem Rechner, auf dem er entsteht,
dauerhaft unsichtbar — und zwar nicht zufällig, sondern strukturell: Die
Entwicklungsumgebung wächst mit jedem Installationsbefehl von Hand und
entfernt sich dabei lautlos von der Deklaration. Niemand installiert zweimal
von null. Getroffen hätte es den nächsten frischen Klon: ein neuer Rechner, ein
neuer Mitarbeiter, die CI, ein Deployment. Immerhin laut, weil der Import auf
Modulebene steht und schon die Collection abbricht; läge er nur im
Funktionsrumpf wie bei `langchain-openai`, zeigte sich der Fehler erst im
Betrieb und nur beim echten Anbieter.

**Gefunden durch:** Keinen Test, sondern den Entwurf des CI-Workflows. Die
Frage „was braucht ein leerer Rechner" stellt sich lokal nie — dort ist sie
immer schon beantwortet. Nachgestellt in einem frischen venv:
`pip install -e "backend[dev]"` meldet Erfolg, `python -c "import app.rag.llm"`
dann `ModuleNotFoundError: No module named 'langchain_core'`, und der Testlauf
bricht mit `4 errors during collection` ab — null ausgeführte Tests.

**Behebung:** Die drei Deklarationen nachgetragen. Gegenprobe im frischen venv
mit zuvor gelöschten Fixtures: 190 Tests ausgeführt, 14 PDFs automatisch
erzeugt. Später auf einem echten Runner bestätigt. `openai` und
`langchain-protocol` wurden bewusst **nicht** deklariert: Sie kommen transitiv
und werden nirgends direkt importiert.

**Lehre:** Ein Abhängigkeitsverzeichnis, das nie gegen eine leere Umgebung
geprüft wird, ist keine Aussage, sondern eine Vermutung. Dieselbe Klasse wie
F-20, nur eine Ebene tiefer: Dort meldete ein leerer Testlauf Erfolg, hier
meldet eine unvollständige Deklaration Vollständigkeit. Der eigentliche Wert
der CI liegt deshalb nicht in der Zeitersparnis, sondern darin, dass „frischer
Klon" überhaupt regelmäßig stattfindet.

---

## F-22 — Lokal grün, auf dem Runner rot, bei identischer Werkzeugversion

**Symptom:** `ruff check .github/scripts` meldete lokal `All checks passed!`.
Derselbe Befehl brach im ersten CI-Lauf mit `EXE001 Shebang is present but file
is not executable` ab.

**Ursache:** Unbekannt. Das ist hier die ehrliche Antwort und keine Auslassung.
Geprüft und ausgeschlossen: Die ruff-Version ist auf beiden Seiten 0.17.8 (aus
dem CI-Installationsprotokoll bestätigt, nicht angenommen), der Dateimodus ist
beidseitig `100644`, es gibt keine ruff-Konfiguration außerhalb von `backend/`
und keine im Benutzerverzeichnis. Entscheidend: Die Regel löst lokal
**grundsätzlich nicht** aus — auch nicht mit explizit ausgewählter Regel auf
einer minimalen, nicht ausführbaren Datei mit Shebang. Es ist also keine Frage
der Regelauswahl, sondern der Umgebung (hier WSL2). Woran genau, ist offen.

**Warum gefährlich:** Nicht der Befund — der war trivial und in einer Minute
behoben. Gefährlich ist der Schluss, den man danach *nicht* mehr ziehen darf:
„lokal grün" belegt nicht „CI grün". Eine Prüfung, die lokal strukturell nicht
anschlagen kann, reißt eine stille Lücke in jeden lokalen Vorablauf — und
genau auf solche Vorabläufe stützt sich der Arbeitsablauf vor dem Commit.

**Behebung:** Den Shebang entfernt, statt die Datei ausführbar zu machen. Keine
Python-Datei dieses Repositories hat einen Shebang oder ist ausführbar; alle
werden als `python <pfad>` aufgerufen. Damit richtet sich die Behebung nach der
Konvention und nicht nach dem Werkzeug, und die Regel ist nicht mehr anwendbar
statt nur zufällig still. Die Ursache der Abweichung bleibt offen.

**Zweiter Fund im selben Lauf.** Der Schritt „Es müssen Tests ausgeführt worden
sein" lief mit `if: always()` auch dann, wenn der Testlauf wegen des
Lint-Fehlers übersprungen worden war. Er meldete dann wortgetreu richtig „kein
Bericht" — und verdeckte die eigentliche Ursache mit einer zweiten
Fehlermeldung. Die Bedingung lautet jetzt
`always() && steps.unit-tests.conclusion != 'skipped'`: urteilen, wenn der Lauf
stattfand, auch wenn er rot war; schweigen, wenn er nie stattfand. Dass diese
Bedingung wirkt, ist nicht am grünen Job abzulesen — ein Tippfehler in der
Schritt-Kennung wertet still zu `false` aus, der Schritt liefe nie mehr und der
Job wäre trotzdem grün. Belegt ist es daran, dass der Schritt im Protokoll als
*ausgeführt* erscheint und `190 Tests ausgefuehrt.` ausgibt.

**Lehre:** Ein grüner lokaler Prüflauf sagt nur etwas aus, wenn feststeht, dass
beide Seiten dieselben Regeln auf dieselbe Weise anwenden. Hier war sogar die
Version identisch und das Ergebnis trotzdem verschieden. Was lokal nicht
reproduzierbar ist, bleibt unbelegt, bis der Runner gesprochen hat — und ein
Fix, den man lokal nicht gegenprüfen kann, wird als solcher benannt, statt ihn
als geprüft auszugeben.

---

## F-23 — Zwei Modelle, ein Vektorraum, kein Hinweis darauf

**Symptom:** Keines. Genau das ist der Punkt.

Beim Umstellen von `LLM_PROVIDER=fake` auf OpenAI faellt nichts auf. Die
Anwendung laeuft weiter, beantwortet Fragen und liefert Belege. Nur stammen
die Treffer dann aus einem Vergleich zwischen einem Hash-Vektor und einem
OpenAI-Vektor.

**Ursache:** `chunks.embedding` war ein nacktes `vector(1536)`. Der Zeile war
nicht anzusehen, aus welchem Vektorraum ihr Inhalt stammt, und `match_chunks`
rechnet bereitwillig eine Kosinus-Aehnlichkeit zwischen beliebigen Vektoren
derselben Laenge aus. Die Zahl sieht aus wie Aehnlichkeit und ist keine. Die
Spaltenbreite passte -- `text-embedding-3-small` liefert ebenfalls 1536
Dimensionen --, also gab es nicht einmal einen technischen Fehler.

**Warum gefaehrlich:** Der Zitatvertrag (ADR 0003) sichert zu, dass jede
Markierung auf eine Textstelle zeigt, die dem Modell bei genau dieser Frage
vorlag. Diese Zusicherung bleibt formal erfuellt -- die Stelle lag vor. Nur
war sie durch Zufall ausgewaehlt. Der Beleg ist anklickbar, fuehrt an eine
echte Stelle im PDF und hat mit der Frage nichts zu tun. Eine falsche Antwort
erkennt man; einen plausibel belegten Unsinn nicht.

**Nachgewiesen:** Der Regressionstest
`test_suche_findet_chunks_aus_einem_fremden_vektorraum_nicht` war ohne den
Filter rot -- und zwar nicht mit leerer Antwort, sondern mit
`citations == [{...}]`. Die Suche hat die fremden Chunks gefunden und zitiert.

**Behoben durch:** Spalte `chunks.embedding_model`, `not null` und **ohne
Default**, gefuellt aus `embedding_kennung()` in `app/rag/llm.py` -- der einen
Stelle, die den Anbieter kennt. `match_chunks` verlangt die Kennung als
Parameter ohne Default und filtert darauf. Die alte Signatur wurde
ausdruecklich geloescht, nicht ueberschrieben: Bliebe sie ausfuehrbar, waere
der Filter optional.

Dazu ein eigener Fehlercode `stale_embeddings`. Nur zu filtern haette den
Fehler von "still falsch" zu "still leer" verschoben -- der Nutzer haette
"nichts gefunden" gelesen und den Fehler in seinem PDF gesucht, obwohl die
Quelle neu verarbeitet werden muss.

**Nachspiel: der Filter machte eine Sackgasse auf.** Die Meldung riet zum
erneuten Verarbeiten -- und `reingest` lehnte genau das mit 409 ab, weil der
Endpunkt nur Quellen im Status `failed` annimmt und eine betroffene Quelle
`ready` ist. Die Oberflaeche zeigte den Knopf aus demselben Grund nicht. Der
Hinweis war also richtig und unbefolgbar zugleich; aufgefallen ist es erst
beim Nachklicken in der laufenden Anwendung, nicht in den Tests.

Behoben nach dem Vorbild von `_abgebrochene_freigeben`: Beim Lesen der
Quellenliste wird eine fertige Quelle mit fremder Kennung auf `failed` mit
dem Code `embeddings_outdated` gesetzt. Danach greift der vorhandene Knopf,
und `reingest` nimmt sie an -- ohne neuen Upload, die Datei liegt im Storage.
Dass dieselbe Mechanik im Projekt schon einmal gebraucht wurde, war der
Hinweis darauf, dass sie hier richtig ist.

**Lehre dazu:** Wer eine Abkuerzung sperrt, muss den verbleibenden Weg
nachgehen, nicht nur benennen. Eine Meldung, die zu einer Handlung auffordert,
gehoert einmal angeklickt -- die Tests pruefen den Text, nicht seine
Befolgbarkeit.

**Lehre:** Ein Wert, dessen Bedeutung von einer Konfiguration ausserhalb der
Datenbank abhaengt, muss diese Konfiguration mitfuehren. Sonst ist er nach dem
naechsten Wechsel nicht falsch, sondern schlimmer: unentscheidbar. Die
Bestandszeilen zeigen das -- sie stehen jetzt auf `'unbekannt'`, weil sich
nachtraeglich nicht mehr feststellen laesst, woher sie kamen.

---

## F-24 — Eine Bequemlichkeit im Testaufbau hat eine Kostensperre ausgehebelt

**Symptom:** Keines, und es waere auch keines gekommen -- bis zur Abrechnung.

**Ursache:** Damit die Browsertests gegen das fertige Container-Image laufen
koennen statt gegen `ng serve`, bekam `playwright.config.ts` einen Schalter:
Ist `PLAYWRIGHT_BASE_URL` gesetzt, startet Playwright keine Server, sondern
testet, was unter dieser Adresse laeuft. Vier Zeilen, offensichtlich richtig.

Nur steckte die Sperre gegen kostenpflichtige Laeufe genau in dem Block, der
damit entfaellt. Das `LLM_PROVIDER=fake` stand im `webServer`-Eintrag -- kein
eigener Server, kein erzwungener Anbieter. Und das ist kein abwegiger Fall:
`compose.yaml` setzt ausdruecklich `LLM_PROVIDER=openai`, damit kein `fake` aus
einer kopierten Entwicklungs-`.env` in die Produktion wandert. Ein lokal
gestarteter Compose-Aufbau ist also *genau* die Instanz, gegen die man als
erstes testen wuerde -- und die jede Frage abrechnet.

Dieselbe Sache war am 27.12. schon einmal passiert, nur anders herum: Damals
stand ein fremdes Backend mit `openai` auf Port 8000 und Playwright uebernahm
es. Die Gegenmassnahme von damals (`reuseExistingServer: false`) hat hier nicht
geholfen, weil nun gar kein Server mehr gestartet wird.

**Warum gefaehrlich:** Beide Male faellt es nur zufaellig auf -- daran, dass ein
echtes Modell Antworttexte umformuliert und zwei Zusicherungen umkippen.
Formuliert es zufaellig passend, ist der Lauf gruen, beweist nichts und kostet
Geld. Eine Sperre, die beim naechsten bequemen Schalter von selbst entfaellt,
ist keine Sperre, sondern ein Kommentar.

**Behoben durch:** Nicht die eigene Umgebung fragen, sondern die Gegenstelle.
`/api/config` nennt jetzt den Anbieter, und `e2e/global-setup.ts` bricht ab,
bevor ein Test startet, wenn dort nicht `fake` steht. Ein Flag im Testaufruf
haette es nicht getan: Es waere aus einer Shell in die naechste gewandert und
sagte ohnehin nichts darueber, was auf der anderen Seite laeuft -- dieselbe
Ueberlegung wie bei `PRUEFKONTEN_ZIEL` in F-13. Nachgewiesen in beide
Richtungen: Gegen einen Container mit `openai` bricht der Lauf mit genau dieser
Meldung ab, gegen denselben Container mit `fake` laufen alle sechs
Anwendungstests durch.

**Nachspiel: dieselbe Sperre, zweites Loch -- diesmal vom Review gefunden.**
Die Ausnahme fuer einen gewollten Echtlauf war `if (!adresse ||
werte['PLAYWRIGHT_LLM_PROVIDER'])` -- also *jeder* gesetzte Wert, auch `fake`.
Im externen Modus aendert diese Variable am Anbieter der Zielinstanz aber gar
nichts. Wer `PLAYWRIGHT_LLM_PROVIDER=fake` dazusetzte, um ganz sicher zu gehen,
schaltete damit genau die Sperre ab, gegen die er sich absichern wollte -- und
die Instanz blieb bei `openai`. Jetzt kommt nur ein ausdruecklich verlangter
Anbieter *ungleich* `fake` vorbei. Nachgewiesen: Mit
`PLAYWRIGHT_LLM_PROVIDER=fake` gegen einen Container mit `openai` bricht der
Lauf jetzt ab; mit `openai` laeuft er weiterhin durch.

**Drittes Loch, und dieses habe ich beim Stopfen des zweiten gebaut.** Die
Korrektur lautete `echtlauf && echtlauf.trim().toLowerCase() !== 'fake'` -- das
`trim()` stand im Vergleich, aber nicht in der Wahrheitspruefung davor. Ein
Wert aus lauter Leerzeichen ist damit zunaechst truthy, nach dem Trimmen aber
leer und folglich ungleich `fake`: Die Funktion kehrte vor der Pruefung
zurueck. Aus der `.env` kommt das nicht durch, weil `umgebung()` dort ohnehin
trimmt; aus der Prozessumgebung schon. Nachgestellt mit
`PLAYWRIGHT_LLM_PROVIDER="   "` gegen einen toten Port: Die Pruefung wurde
uebersprungen und die Tests liefen an. Jetzt wird vor der Wahrheitspruefung
normalisiert.

**Lehre:** Wer einen Block abschaltbar macht, schaltet alles mit ab, was darin
steht. Und: Eine Normalisierung gehoert an die Stelle, an der der Wert
*entsteht*, nicht an die, an der er verglichen wird -- sonst entscheiden zwei
Pruefungen im selben Ausdruck ueber verschieden normalisierte Fassungen
desselben Wertes. Dreimal dieselbe Sperre, dreimal ein anderes Loch: Das erste
fand das Lesen des eigenen Diffs, das zweite und dritte das automatische
Review. Vor einem `? undefined :` gehoert die Frage, welche Zusicherung in dem
Zweig steckte -- Sperren sammeln sich dort an, wo der Code sie zufaellig
braucht, nicht dort, wo sie hingehoeren. Gefunden hat das nicht ein Test,
sondern das Lesen des eigenen Diffs; ein Diff, der nur aus Einrueckung zu
bestehen scheint, ist genau der, bei dem man aufhoert hinzusehen.

---

## F-25 — Eine leere Zuweisung in der Vorlage schaltete die Oberflaeche ab

**Symptom:** Der Container startet, der Healthcheck ist gruen, `/api/health`
antwortet mit 200 -- und jeder Browseraufruf bekommt 404.

**Ursache:** `.env.example` fuehrte die optionale Variable als `FRONTEND_DIST=`
auf, also mit leerem Wert. Der dokumentierte Ablauf beginnt mit
`cp .env.example .env`. Compose reicht diese Datei ueber `env_file` weiter, und
ein dort gesetzter leerer Wert **sticht die `ENV` des Images** -- aus
`/opt/oberflaeche` wurde die leere Zeichenkette, und die wertet
`verzeichnis_aus_umgebung()` als „nicht gesetzt" aus. Dasselbe galt fuer den
dokumentierten Imagetest mit `--env-file .env`.

Nachgemessen, nicht angenommen: Mit `FRONTEND_DIST=` in der Env-Datei meldete
der Container `FRONTEND_DIST=[]`, `/api/health` 200 und `/notizbuecher` 404.
Und in einem eigenen Compose-Versuch gewinnt `environment:` gegen `env_file:` --
`env_file` allein ergab den leeren Wert, beides zusammen den gesetzten.

**Warum gefaehrlich:** Die Anwendung ist nicht kaputt, sie ist halbiert. Ein
Healthcheck, der `/api/health` abfragt, meldet „gesund"; ein Deploy sieht
erfolgreich aus; auffallen wuerde es erst dem ersten Besucher. Genau die
Richtung, in der ein Fehler am teuersten ist -- nach aussen hin alles in
Ordnung.

**Behoben durch:** In der Vorlage steht die Zeile jetzt auskommentiert, nicht
leer zugewiesen. Zusaetzlich nagelt `compose.yaml` den Wert fest, und der
README-Befehl fuer den Imagetest setzt ihn ausdruecklich -- eine `.env` aus
einer frueheren Fassung soll den Container nicht halbieren koennen.

**Lehre:** Eine auskommentierte Zeile und eine leere Zuweisung sehen in einer
Vorlage gleich harmlos aus und sind es nicht. „Nicht gesetzt" und „gesetzt,
aber leer" sind zwei verschiedene Zustaende, sobald die Datei an einen
Container weitergereicht wird, der eigene Vorgabewerte mitbringt. Gefunden hat
das nicht ein Test, sondern das automatische Review -- und zwar an der Stelle,
an der ich die Vorlage fuer reine Dokumentation hielt.

---

## F-26 — Ein gemergter Branch, der durch einen Push wieder auferstand

**Symptom:** `git push` meldete `* [new branch]   feature/deployment` statt
eines Updates `855301c..f1f077f`. Zwei Worte Unterschied in einer Ausgabe, die
man nach dem zwanzigsten Mal nicht mehr liest.

**Ursache:** Waehrend ich am selben Branch weiterarbeitete, wurde der
zugehoerige Pull Request gemerged -- per Squash, und der Branch dabei
geloescht. Mein naechster Commit ging auf den lokalen Branch, der davon nichts
wusste, und der Push legte die geloeschte Referenz wieder an: mit allen fuenf
Einzelcommits, die in `master` laengst als ein gesquashter Commit lagen.

**Warum gefaehrlich:** Kaputt war nichts, und genau das ist das Unangenehme.
Der Verlauf haette danach dieselbe Arbeit zweimal gezeigt -- einmal gesquasht
in `master`, einmal als fuenf Commits auf einem Branch ohne Pull Request --
und niemandem waere anzusehen gewesen, welche Fassung die gueltige ist. Wer
spaeter `feature/deployment` auscheckt, findet einen Stand, der plausibel
aussieht, nirgends mehr angebunden ist und einen Commit enthaelt, den `master`
nicht hat. Ein halbes Jahr spaeter ist das nicht mehr zu rekonstruieren,
sondern nur noch zu raten.

**Behoben durch:** Der Inhalt wurde auf einen frischen Branch von
`origin/master` uebernommen und der wiederbelebte Branch geloescht -- in dieser
Reihenfolge und erst, nachdem `git diff origin/feature/deployment
origin/docs/ap-13-uebergabe` leer war und kein offener Pull Request mehr daran
hing. Loeschen ohne diese beiden Pruefungen waere derselbe Fehler noch einmal
gewesen, nur andersherum.

**Lehre:** „Git-Status und Branch pruefen" steht in `AGENTS.md` unter *Vor der
Implementierung* und wird deshalb als Startritual gelesen. Das ist zu eng: Der
Remote-Zustand ist kein Startwert, sondern veraltet in dem Moment, in dem
jemand anders handelt -- und bei einer langen Sitzung handelt jemand anders.
Vor jedem Commit, der auf einen bereits gepushten Branch geht, gehoert der
Blick darauf, ob dieser Branch ueberhaupt noch existiert.

**Und zwar mit dem richtigen Kommando.** Ein schlichtes `git fetch` entfernt
die Tracking-Referenz eines von aussen geloeschten Branches nicht -- `git
branch -r` zeigt ihn danach weiter, und der naechste Push legt ihn wieder an.
Gemessen mit Git 2.56.0 in einem eigenen Repository: Nach dem Loeschen im
Fernarchiv steht `origin/wegwerf` nach `git fetch origin` unveraendert da, `git
fetch --prune` raeumt sie weg, und `git ls-remote --heads origin
refs/heads/wegwerf` meldet sofort null Treffer. Der erste Versuch dazu war
selbst untauglich -- dort hatte ich den Branch mit `git push origin --delete`
aus demselben Klon geloescht, und der Push entfernt die Tracking-Referenz
gleich mit. Gemessen hatte ich damit nicht das Verhalten von `fetch`, sondern
das von `push`. Eine Messung, die den gewuenschten Befund bestaetigt, ist
deshalb noch keine Messung.

**Nachtrag aus dem Review dieses Fundstuecks:** Auch das Kommando hatte noch
einen Haken. `git ls-remote --heads origin <branch>` vergleicht nicht den
ganzen Namen, sondern trifft von hinten auf Pfadabschnitten. Gemessen in einem
eigenen Repository mit Git 2.56.0: Liegt im Fernarchiv nur
`refs/heads/other/feature/task`, dann meldet `git ls-remote --heads origin
feature/task` trotzdem genau diesen einen Treffer -- die Pruefung haette den
geloeschten Branch fuer vorhanden gehalten und damit genau das gemeldet,
wogegen sie geschrieben wurde. Mit dem vollstaendigen Muster
`refs/heads/feature/task` sind es null Treffer, und nachdem der Branch wieder
angelegt ist, wieder einer. Eine Pruefung, die eine Fehlermoeglichkeit
abstellt, kann dieselbe Fehlermoeglichkeit neu einbauen; sie ist Code und
gehoert selbst geprueft.

Dazu eine dritte, kleinere: Die Ausgabe von `git push` ist eine Meldung und
keine Formalie. `* [new branch]` dort, wo ein Update stehen muesste, ist der
Hinweis -- ich habe ihn im ersten Moment fuer Beiwerk gehalten und erst beim
zweiten Hinsehen verstanden.

---

## F-27 — Der Proxy haette die Uploadgrenze der Anwendung still ersetzt

**Symptom:** Ein PDF ueber 1 MB kommt nicht an. Die Anwendung sieht die
Anfrage nie, ihr Log bleibt leer, und der Nutzer bekommt eine
nginx-Fehlerseite -- nicht die fachliche Meldung, die fuer diesen Fall gebaut
und getestet ist.

**Ursache:** `client_max_body_size` steht bei nginx standardmaessig auf 1 MB.
`MAX_UPLOAD_BYTES` der Anwendung steht auf 25 MiB. Zwischen beiden Werten
liegt der ganze Bereich, in dem die Anwendung eine Datei annehmen wuerde und
der Proxy sie vorher abweist -- mit Status 413 und eigener HTML-Seite.

Gemessen mit einer 5-MB-Datei gegen den echten Server-Block:

| Fassung | Ergebnis |
|---|---|
| mit `client_max_body_size 32m` | Status 401, `application/json` -- die Anfrage erreicht die Anwendung, die sie mangels Token ablehnt |
| ohne die Zeile | Status 413, `text/html`, Signatur `<center>nginx/1.29.8</center>` |

**Warum gefaehrlich:** Die Pruefung auf die Dateigroesse *existiert* in der
Anwendung, hat Tests und liefert einen Fehlercode. Sie waere im Betrieb
trotzdem tot gewesen -- ersetzt durch eine fremde Grenze, die niemand
konfiguriert hat und die in keiner Testsuite auftaucht. Die Unit-Tests waeren
weiter gruen geblieben: Sie reden mit der Anwendung, nicht mit dem Proxy.

Dazu kommt die Richtung des Fehlers. Eine zu *enge* Grenze faellt irgendwann
jemandem auf. Waere es andersherum gewesen -- Proxy grosszuegig, Anwendung eng
--, haette niemand etwas gemerkt, weil dann die richtige Grenze greift. Dass
dieser Fall der auffallende ist, ist Glueck und kein Verdienst.

**Behoben durch:** `client_max_body_size 32m` im Server-Block, also bewusst
*groesser* als `MAX_UPLOAD_BYTES`. Die fachliche Grenze gehoert in die
Anwendung, die eine verstaendliche Meldung liefert; der Proxy soll nur
abfangen, was weit darueber liegt. Die Begruendung steht als Kommentar an der
Zeile -- wer sie kuerzt, soll lesen, was sie kostet.

**Lehre:** Jede Grenze der Anwendung hat eine Entsprechung im Proxy davor, und
die Vorgabewerte der beiden haben nichts voneinander gehoert. Beim Einziehen
eines Reverse Proxy gehoert die Frage dazu, welche Zusicherungen der
Anwendung er stillschweigend uebernimmt: Groesse, Zeitueberschreitung,
Pufferung, Kopfzeilenlaenge. Getestet werden muss gegen den Proxy, nicht nur
gegen die Anwendung.

**Nebenbefund aus derselben Messung:** Der erste Testlauf schien zu beweisen,
dass der Server-Block funktioniert -- `health 404`, aber eine Oberflaeche mit
Status 200. Tatsaechlich war der nginx-Container gar nicht gestartet
(`bind() to 0.0.0.0:8080 failed`), und geantwortet hatte eine fremde Anwendung,
die auf diesem Rechner schon auf 8080 lauschte. Ein Testaufbau, der einen
belegten Port verwendet, misst das Falsche und sieht dabei plausibel aus. Die
Fehlermeldung stand im Log; im ersten Durchgang hatte ich nur die Antworten
angesehen.

---

## F-28 — `ng test` meldet Erfolg, wenn alle Tests übersprungen sind

**Symptom:** Keines — wie schon bei F-20. Das Frontend hatte bis zu diesem
Arbeitspaket keine einzige `.spec.ts`-Datei, und `ng test` brach deshalb
wenigstens hörbar ab: Exit-Code 1, `No tests found matching **/*.spec.ts,
**/*.test.ts`. Sobald aber Dateien da sind, verschwindet dieses Signal.

**Gemessen:** Mit `describe.skip` auf allen drei Testdateien meldet
`ng test` **Exit-Code 0**. In der Oberfläche von GitHub Actions ist das ein
grüner Haken. Der JUnit-Bericht desselben Laufs weist `skipped="27"` und
`tests="27"` aus — niemand hätte es gesehen.

**Warum das zweimal passiert:** Es ist dieselbe Lücke wie bei pytest in F-20,
nur mit einem anderen Werkzeug. Beide Läufer behandeln „übersprungen" als
„nicht fehlgeschlagen" und geben 0 zurück. Der Exit-Code beantwortet die Frage
*ist etwas schiefgegangen?*, nicht die Frage *ist überhaupt etwas geprüft
worden?*. Wer nur den ersten Wert auswertet, kann eine Testsuite verlieren,
ohne dass irgendwo etwas rot wird.

**Behoben durch:** Der Wächter aus F-20,
`.github/scripts/ausgefuehrte_tests.py`, läuft jetzt auch über den Bericht des
Frontend-Laufs — **unverändert**. Er liest JUnit-XML und zählt Fälle ohne
`<skipped>`; von pytest weiß er nichts, das stand nur in seiner
Beschreibung. `ng test --reporters=junit --output-file=bericht.xml` liefert
genau dieses Format. Gegenprobe: Auf den regulären Lauf antwortet er mit
`27 Tests ausgefuehrt.` und Exit-Code 0, auf den Lauf mit `describe.skip`
mit Exit-Code 1 und der Meldung aus F-20.

**Nachgemessen beim dritten Läufer:** Auch `playwright test` meldet Exit-Code
**0**, wenn jeder Fall ein `test.skip` trägt; der JUnit-Bericht weist dann
`skipped="2"` bei `tests="2"` aus. Geprüft in einem Wegwerfprojekt, damit keine
Projektdaten angefasst werden. Die Ausgabedatei steuert dort
`PLAYWRIGHT_JUNIT_OUTPUT_FILE` — ältere Anleitungen nennen
`PLAYWRIGHT_JUNIT_OUTPUT_NAME`, diese Fassung nicht mehr. Derselbe Wächter
liest auch diesen Bericht unverändert. Damit sind es drei Testläufer mit
demselben Verhalten; es ist offensichtlich die Regel und nicht die Ausnahme.

**Lehre:** Ein Wächter, der aus einem konkreten Fehler entstanden ist, gilt
nicht nur für das Werkzeug, an dem er gelernt wurde. Es hat nichts gekostet,
ihn auf den zweiten Testlauf zu legen — gesucht hätte ihn dort aber niemand,
weil der Fehler im Backend passiert war und das Fundstück nach Python aussieht.

---

## F-29 — Ein Prüfskript, das Erfolg meldete, weil der Vergleich abstürzte

**Symptom:** Vor dem Löschen zweier lokaler Branches sollte ein kleines Skript
belegen, dass ihr Inhalt vollständig in `master` liegt. Es meldete für beide
Branches:

```
  -> Inhalt vollstaendig in master, kein Unterschied in diesen Dateien
```

Das stimmte sogar — nur hatte das Skript es nicht festgestellt.

**Ursache:** Die Branches existierten gar nicht mehr; `gh pr merge
--delete-branch` hatte sie beim Mergen mitgelöscht. `git diff` brach deshalb
mit `fatal: bad revision` ab und schrieb nichts nach stdout. Die Prüfung sah so
aus:

```bash
REST=$(git diff --stat $B origin/master -- $DATEIEN)
if [ -z "$REST" ]; then echo "  -> Inhalt vollstaendig in master"; ...
```

`-z` fragt, ob die Ausgabe leer ist. Leer ist sie aber in zwei ganz
verschiedenen Fällen: wenn es keinen Unterschied gibt — und wenn der Befehl
überhaupt nicht gelaufen ist. Der Exit-Code, der beide Fälle auseinanderhält,
wurde nie angesehen.

**Warum das gefährlich ist:** Es war derselbe Denkfehler, gegen den zwei
Fundstücke weiter vorn bereits geschrieben stehen. F-20: pytest meldet 0,
obwohl jeder Test übersprungen wurde. F-28: `ng test` meldet 0, obwohl kein
Test lief. Hier: ein leerer stdout gilt als „kein Unterschied". Jedes Mal
beantwortet der geprüfte Wert die Frage *ist etwas schiefgegangen?* und nicht
die Frage *ist überhaupt etwas geprüft worden?*. Und jedes Mal sieht die
Antwort auf die falsche Frage genau so aus wie die erhoffte Antwort auf die
richtige.

Aufgefallen ist es nur, weil `fatal: bad revision` sichtbar danebenstand. Ein
`2>/dev/null` mehr — in einem Prüfskript eine völlig übliche Zeile, um die
Ausgabe aufgeräumt zu halten — und die Meldung wäre allein dagestanden. Dann
hätte ich ein Prüfergebnis berichtet, das nie zustande gekommen ist.

**Folgen hatte es keine:** Die Branches waren ohnehin schon weg, und der
belastbare Vergleich hatte vorher stattgefunden — direkt nach jedem Merge war
`git diff <branchtip> origin/master` leer, geprüft gegen den Baum des
Squash-Commits. Das rettet den Befund nicht: Dass eine kaputte Prüfung
zufällig dasselbe sagt wie eine funktionierende, ist kein mildernder Umstand,
sondern genau der Grund, warum so etwas lange unentdeckt bleibt.

**Lehre:** Eine leere Ausgabe ist kein Ergebnis, solange der Exit-Code
ungeprüft ist. Wer in einem Skript auf `[ -z "$(befehl)" ]` prüft, baut die
Verwechslung ein; richtig ist, den Rückgabewert zu prüfen und die Abwesenheit
von Ausgabe erst danach zu deuten — oder `set -e` beziehungsweise ein
ausdrückliches `|| exit` davorzusetzen. Das gilt für jedes Skript in diesem
Repository, auch für die kleinen, die nur einmal laufen. Gerade für die: Ein
Wegwerfskript bekommt keinen zweiten Blick, und sein Urteil wird trotzdem
weitergegeben.

**Durchgang durch die vorhandenen Skripte, Ergebnis:** Das Muster kommt im
Repository nicht vor. Gesucht wurde nach `[ -z "$(...)" ]` und `[ -n "$(...)" ]`
in Shell und Workflows (keine Treffer), nach `run:`-Blöcken mit mehreren
Befehlen (einer: der Linting-Schritt mit zwei `ruff`-Aufrufen — unkritisch,
GitHub Actions führt sie mit `bash -e` aus, belegt durch `shell: /usr/bin/bash
-e {0}` im Log, der erste Fehlschlag bricht ab) und nach stillen Ausnahmen in
Python und TypeScript. Von den vier Fängen werfen drei mit mehr Kontext weiter;
der vierte in `e2e/umgebung.ts` verschluckt eine fehlende `.env` absichtlich,
und fehlende Werte lässt `noetig()` danach laut auflaufen. Genau genommen
umschließt er mehr als nötig — nicht nur `readFileSync`, sondern die ganze
Parse-Schleife —, aber die kann nicht werfen, und ein Fehlschlag bliebe
folgenlos, weil jeder gebrauchte Wert hinterher einzeln eingefordert wird. Der
Fehler steckte also allein in einem Wegwerfbefehl, nicht im eingecheckten
Code. Festgehalten wird er trotzdem: Die Wegwerfbefehle sind es, deren Urteil
in Zusammenfassungen landet.

Dazu eine Beobachtung über diese Sammlung selbst. F-20 und F-28 stehen beide
schon hier, und ich habe denselben Fehler trotzdem ein drittes Mal gemacht —
weil ich ihn als Eigenschaft *von Testläufern* abgelegt hatte, nicht als
Eigenschaft von Erfolgskriterien. Ein Fundstück, das am Werkzeug erzählt wird,
schützt nur dort. Deshalb steht die Lehre hier ohne jedes Werkzeug im Satz.

---

## F-30 — Der Branch war noch da, der Pull Request nicht mehr

**Symptom:** Keines, das aufgefallen wäre. `git push --force-with-lease` meldete
`+ c572afe...c638121 (forced update)` — genau die Ausgabe, die dort stehen
sollte. Erst der Blick auf den Pull Request danach zeigte: Der war seit sechs
Minuten gemergt.

**Ursache:** Vor dem Force-Push habe ich die Regel aus F-26 befolgt und
`git ls-remote --heads origin refs/heads/feature/ci-image-und-browser`
ausgeführt — ein Treffer, Branch vorhanden, Prüfung bestanden. Nur beantwortet
sie die falsche Frage. Bei F-26 war die Gefahr ein *gelöschter* Branch; hier war
der Branch vorhanden und der *Pull Request* geschlossen — und ein Branch, der
einen Merge überlebt hat, ist mit diesem Kommando von einem Branch mit offenem
Pull Request nicht zu unterscheiden.

Dass er ihn überlebt, ist hier sogar der Normalfall: `delete_branch_on_merge`
steht in diesem Repository auf `false`, ein Merge löscht den Quellbranch also
nie. Die Branches zu #6 bis #9 sind nur deshalb verschwunden, weil sie hinterher
von Hand gelöscht wurden. Damit deckt die Prüfung aus F-26 ausgerechnet den
selteneren Fall ab — sie schlägt nur an, wenn jemand zwischendurch von Hand
aufgeräumt hat. Für den Zustand, in dem ein frisch gemergter Branch hier
regelmäßig steht, ist sie blind.

Der Ablauf, nachgesehen statt erinnert: PR #10 wurde um 23:28:19 Uhr mit dem
Kopf `c572afe` gemergt und liegt als Squash `1757090` in `master`. Mein
Force-Push setzte den Branch um 23:34:56 Uhr auf `c638121` — sechs Minuten und
37 Sekunden später, mit zwei Korrekturen, die in `master` damit nie ankamen.

**Warum gefährlich:** Passiert ist diesmal nichts — `master` blieb unberührt,
und der Unterschied waren genau die zwei beabsichtigten Korrekturen.
Unangenehm sind zwei andere Dinge. Erstens landen die Korrekturen *nirgends*:
Sie liegen auf einem Branch, an dem kein Pull Request mehr hängt, also sieht sie
nie wieder jemand an — und `master` behält die beiden falschen Aussagen, deren
Richtigstellung der ganze Zweck des Commits war. Ein Force-Push ins Leere ist
von einem erfolgreichen nicht zu unterscheiden, solange man nur auf die
Push-Ausgabe sieht. Zweitens lag die Lücke aus F-26 daneben die ganze Zeit
offen: Hätte jemand den Branch in diesen sechs Minuten von Hand gelöscht — so
wie die vier davor —, hätte derselbe Push ihn wieder angelegt, wortwörtlich
F-26 zum zweiten Mal und trotz der eigens dagegen geschriebenen Prüfung. Die
war nämlich *vor* dem Push gelaufen und zu diesem Zeitpunkt auch richtig; eine
Prüfung, die einmal stimmt, bleibt nicht stehen. Dass es glimpflich ausging, lag
daran, dass niemand den Branch in diesen sechs Minuten aufgeräumt hat — nicht an
der Prüfung.

Auch das Netz, das es gab, trägt hier nicht: `--force-with-lease` schützt davor,
dass jemand anders auf *denselben Branch* geschoben hat. Ein Squash-Merge
schreibt aber nach `master` und lässt den Quellbranch unangetastet. Der alte
Wert stimmte also, die Lease hielt, und der Push ging durch. Die Schutzmaßnahme
war nicht umgangen — sie war für diesen Fall blind.

**Behoben durch:** Branch `fix/ci-kommentare-korrigieren` frisch von
`origin/master`, die beiden Dateien aus dem verwaisten Branch übernommen und neu
committet. `git diff --stat origin/feature/ci-image-und-browser HEAD` war danach
leer, der Inhalt also bitgleich mit dem schon geprüften Stand. Erst danach wurde
der verwaiste Branch gelöscht — in dieser Reihenfolge, aus demselben Grund wie
bei F-26.

**Lehre:** Der Branch ist nicht der Vorgang. Ob ein Commit dort noch erwünscht
ist, entscheidet der Zustand des Pull Requests, nicht die Existenz der Referenz.
Vor einem Push auf einen Branch, zu dem es einen Pull Request gibt, gehört
deshalb beides geprüft: dass der Branch noch existiert *und* dass der Pull
Request noch offen ist.

**Und wieder mit dem richtigen Kommando.** `gh pr list --head <branch>
--state all --json number,state` und ein Blick auf `state` — ausdrücklich
**nicht** `--state open` mit einer Prüfung auf leere Ausgabe. Leer heißt dort
„kein offener Pull Request" *oder* „Branchname falsch geschrieben", und damit
wäre F-29 gleich wieder eingebaut. Gemessen in diesem Repository:
`--head feature/ci-image-und-browser --state all` liefert
`[{"number":10,"state":"MERGED"}]`, mit `--state open` eine leere Liste. Und
anders als bei `git ls-remote` (siehe den Nachtrag zu F-26) vergleicht `--head`
den vollständigen Namen: `ci-image-und-browser` und `feature/ci-image` liefern
beide `[]`. Eine Prüfung, die eine Fehlermöglichkeit abstellt, ist selbst Code
und gehört selbst geprüft — auch die zweite.

Der eigentliche Fund steckt aber eine Ebene höher. Ich hatte eine Prüfung
geschrieben, sie vor dem Push ausgeführt, und sie hat grün gemeldet — und
trotzdem ist genau der Fehler eingetreten, gegen den sie geschrieben wurde. Eine
Prüfung, die eine *benachbarte* Frage beantwortet, ist von einer bestandenen
nicht zu unterscheiden, und sie ist schlechter als gar keine: Sie beendet das
Nachdenken. Das ist dieselbe Familie wie F-20, F-28 und F-29, nur ohne
Testläufer darin — *existiert der Branch?* statt *ist mein Commit dort noch
erwünscht?*, und die Antwort auf die erste Frage sieht aus wie die erhoffte
Antwort auf die zweite. Die allgemeine Fassung dieser Lehre steht seit F-29 in
`AGENTS.md`, keine vierzig Minuten vor diesem Push committet. Geschrieben zu
haben heißt nicht, sie angewandt zu haben.

---

## F-31 — Eine Tatsache überlebt die Quelle, aus der sie stammt

**Symptom:** Keines. Der Zitatvertrag greift, die Belege sind gültig, die
Oberfläche zeigt nichts Auffälliges. Gefunden beim Lesen, nicht beim Benutzen.

**Ursache:** `_verlauf` in `chat.py` nimmt die letzten sechs Wortmeldungen
**beider** Rollen, und `build_messages` setzt sie als `HumanMessage` und
`AIMessage` in den Prompt. `ohne_belegmarker` entfernt dabei die Belegziffern —
aber nicht die Aussagen. Eine frühere Antwort wie „Der Austausch des
Druckventils kostet 480 Euro" steht damit weiter im Prompt, auch wenn die Quelle
inzwischen neu eingelesen wurde und dort jetzt 640 steht oder gar nichts mehr.

**Gemessen, über den echten Pfad** (`docs/messungen/e21-folgefragen.md`,
Abschnitt d): Datei im Storage unter demselben Pfad ausgetauscht, Quelle über
`POST /sources/{id}/reingest` neu eingelesen, dann denselben Prompt gebaut, den
die nächste Frage erzeugt:

| | |
|---|---|
| Alter Preis `480` in den übergebenen Textstellen | **nein** |
| Alter Preis `480` im Prompt, als Gesprächsverlauf | **ja** |
| `chunk_id` der alten Zitatzeile | auf `null` gesetzt |
| Schnappschuss des Zitats (Datei, Seite, Rechtecke, Zitat) | vollständig erhalten |

Die Angabe liegt dem Modell also vor und steht in keiner aktuellen Quelle mehr.

**Warum gefährlich:** Der Zitatvertrag prüft Belegziffern gegen die Chunks
*dieser* Runde. Über Aussagen, die aus dem Gespräch stammen, sagt er nichts.
Behauptet das Modell die alte Zahl erneut und hängt eine gültige Ziffer der
aktuellen Runde daran, entsteht ein formal einwandfreier Beleg unter einer
Angabe, die so nirgends mehr steht — derselbe Fehler wie in E-21, nur über eine
andere Tür. Behauptet es sie *ohne* Ziffer, greift der vorhandene Schutz und die
Antwort wird verworfen; dieser Pfad ist abgedeckt.

**Nicht nachgewiesen — und warum das nichts entlastet:** Das lexikalische Doppel
liest in `_generate` ausschließlich die letzte Nachricht vom Typ `human`. Die
Historie erreicht seine Antwort strukturell nie. Die Messung *kann* den Fehler
also gar nicht hervorbringen. Das ist eine Grenze des Messwerkzeugs, kein
Freispruch — und genau der Unterschied, den F-15 schon einmal gekostet hat: Eine
Probe, die nicht anschlägt, ist kein Entwarnungssignal. Nachgewiesen ist, was
sich nachweisen lässt: dass die Angabe dem Modell vorliegt.

**Was in Ordnung ist, und bewusst so:** Der historische Zitat-Schnappschuss
übersteht die Neuindexierung vollständig. `citations.chunk_id` wird beim
Löschen der Chunks auf `null` gesetzt, Datei, Seite, Rechtecke und Zitattext
bleiben — so entworfen in der Migration `citation_snapshot`, damit eine alte
Antwort weiter zeigt, worauf sie sich damals gestützt hat. Ein Zitat ist ein
historischer Beleg, kein Zeiger auf den jeweils aktuellen Stand. Das ist kein
Fehler und soll keiner werden.

**Vorschlag, einfachste Fassung:** `_verlauf` filtert auf `role == "user"`. Eine
Zeile. Die eigenen alten Behauptungen der Anwendung gehen dann nicht mehr in den
Prompt; der Rückbezug bleibt, weil die Fragen des Nutzers den Gesprächsgegenstand
tragen. Das ist genau die Trennung, um die es geht: Die Historie darf
Folgefragen auflösen, Tatsachen müssen aus den aktuellen Quellen kommen.

Gemessen kostet das in der Trefferqualität nichts — mit echten Vektoren bringt
es sogar etwas ein: Verlauf nur aus Nutzerfragen hebt die anreichernden
Strategien um bis zu drei Fälle, und keine wird schlechter (E-21, Nachmessung
mit `text-embedding-3-small`). Die Begründung bleibt davon unberührt: Diese
Maßnahme steht hier wegen der Konsistenz, nicht wegen der Trefferquote. Dass
beide in dieselbe Richtung zeigen, ist ein Glücksfall und kein Argument.

Zwei Grenzen gehören dazu, beide gemessen:

1. **Wiederholt der Nutzer selbst eine falsche Zahl**, steht sie weiter im
   Prompt (Fall F12). Die Maßnahme nimmt der Anwendung ihre eigenen alten
   Behauptungen, nicht die des Nutzers.
2. **Ein Bezug, der nur in einer Antwort fiel**, fehlt dem Modell danach
   (Fall F11: „Welches Bauteil wird alle acht Monate gewartet?" — der Name
   steht nur in der Antwort). Dieser Fall verliert dadurch seinen Rang 1.

Umgesetzt ist nichts davon. Die Änderung wäre produktiv und steht aus.

---

## F-32 — Ein Doppel misst nicht ungenau, es misst verkehrt herum

**Symptom:** Eine Messung über zwölf Fälle, fünf Strategien und zwei
Historienvarianten, sauber getrennt in Rangfolge und Verhalten, mit eigenen
Tests für die Kennzahlen — und am Ende eine Empfehlung, die mit dem echten
Modell nicht nur schwächer ausfällt, sondern gegenstandslos ist.

**Die Zahlen nebeneinander** (erwartete Seite auf Rang 1, zwölf Fälle):

| Historie | S0 | S1 | S2a | S2b (RRF) | S3 |
|---|---|---|---|---|---|
| H0, Doppel | 9 | 7 | 8 | 8 | **10** |
| H0, echt | 7 | 7 | 9 | **11** | 7 |
| H1, Doppel | 9 | 9 | **11** | 9 | 10 |
| H1, echt | 7 | 10 | **11** | **11** | 7 |

Acht von zehn Feldern weichen ab. Die beiden Ränder kehren sich um: Die vom
Doppel empfohlene Strategie (S3) ist mit echten Vektoren wirkungslos, die vom
Doppel verworfene (RRF) ist die beste.

**Ursache:** `HashingEmbeddings` ist Bag-of-Words. Es kennt keine Bedeutung, nur
gemeinsame Wörter — und erzeugt dadurch ein Ähnlichkeitsniveau, das mit dem
echten um Größenordnungen nicht übereinstimmt. Konkret:

| | Doppel | `text-embedding-3-small` |
|---|---|---|
| Top-1-Ähnlichkeit, blanke Frage, schlechtester Fall | unter 0,25 | **0,3408** |
| bester Fall | 0,3904 | **0,7846** |
| Rohsuchen unter der Schwelle 0,25 (12 Fälle) | **8** | **0** |

Die empfohlene Strategie hatte die Bedingung „reichere an, wenn die Rohsuche
nichts über der Schwelle findet". Beim Doppel trifft das in acht von zwölf
Fällen zu, mit echten Vektoren in **keinem**. Die Strategie hat also nicht
schlechter abgeschnitten — sie existiert im Betrieb gar nicht. **Gemessen wurde
eine Eigenschaft des Messwerkzeugs, und zwar genau die, an der die Empfehlung
hing.**

**Warum die übliche Vorsicht nicht gereicht hat.** Dass absolute Ähnlichkeiten
des Doppels nichts taugen, war bekannt und berücksichtigt: Die Messung lief
deshalb zweimal, einmal ohne Schwelle für die Rangfolge und einmal mit ihr fürs
Verhalten. Das war richtig und hat trotzdem nicht geholfen, weil der Fehler eine
Ebene tiefer saß. Nicht die *Werte* waren unvergleichbar, sondern die *Frage, ob
ein Zweig überhaupt betreten wird*. Eine Strategie mit einer Verzweigung an
einem Zahlenwert erbt die Verteilung des Doppels als Steuerlogik — und das fällt
nicht auf, solange man Ergebnisse vergleicht statt Verzweigungen zu zählen.

**Regel:** Verzweigt eine zu bewertende Strategie an einem Messwert, dann gehört
zur Auswertung die Angabe, **wie oft jeder Zweig genommen wurde**. Ein Zweig mit
null Durchläufen ist keine Strategie, sondern eine Zeile in der Tabelle. Steht
dieselbe Zahl in beiden Spalten wie hier bei S0 und S3 — Fall für Fall identisch
—, ist das kein Nebenbefund, sondern das Ergebnis.

**Und es gibt noch eine Ebene darunter: Die Zahlen des Doppels sind nicht
einmal reproduzierbar.** Aufgefallen, weil ein zweiter Lauf desselben Codes
gegen dieselbe Fixture den Bericht veraenderte — in acht Zellen um je einen
Fall. Die Ursache ist dieselbe Bag-of-Words-Eigenschaft, nur von der anderen
Seite: Wo keine Woerter uebereinstimmen, ist die Aehnlichkeit nicht *klein*,
sondern **exakt null**. Gemessen für die Pronomenfrage „Und wie oft muss es
gewartet werden?":

| | |
|---|---|
| Chunks der Fixture | 16 |
| davon Ähnlichkeit genau `0.000000` | **13** |
| `retrieval_top_k` | 8 |

Acht Plätze werden also unter dreizehn gleichwertigen Zeilen vergeben, und
`match_chunks` sortiert mit `order by c.embedding <=> p_query_embedding` ohne
zweites Ordnungskriterium. Welche Zeilen gewinnen, entscheidet damit die
physische Reihenfolge in der Tabelle — die sich ändert, sobald Testläufe Zeilen
hinzufügen. Beobachtet: Drei Läufe kurz hintereinander stimmten überein, wichen
aber von zwei früheren ab. Die Spanne über alle beobachteten Läufe:

| Strategie (H0) | S0 | S1 | S2a | S2b | S3 |
|---|---|---|---|---|---|
| beobachtete Spanne | 8–9 | 7–8 | 8–9 | 8–9 | 10–11 |

Mit echten Vektoren tritt das nicht auf: Der niedrigste gemessene Wert war
0,3408, exakte Gleichstände gibt es nicht, und drei Läufe ergaben dieselben
Zahlen. **Die Instabilität ist eine Eigenschaft des Doppels, nicht der Suche.**

Zwei Folgerungen:

1. Wer Messwerte aus einem Lauf einträgt, muss sie **zweimal** erzeugen, bevor
   er sie als Zahl behandelt. Eine Tabelle aus einem einzigen Lauf ist eine
   Stichprobe der Größe eins, auch wenn der Code deterministisch aussieht.
2. Die Gegenüberstellung in `test_eval_e21_echt.py` liest die Vergleichszahlen
   deshalb aus dem eingecheckten Bericht, statt sie festzuschreiben, und meldet
   erst ab zwei Fällen Unterschied eine Abweichung. Ein festgeschriebener Wert
   wäre still veraltet.

`match_chunks` ein zweites Ordnungskriterium zu geben (`, c.id`) würde die Suche
reproduzierbar machen. Das wäre eine Migration und damit außerhalb dessen, was
für E-21 freigegeben ist — hier nur notiert. Im Betrieb ist der Effekt gering,
weil echte Vektoren praktisch nie exakt gleich sind; für Messungen und für die
Fehlersuche ist er es nicht.

**Zweite Regel, die mehr kostet:** Eine Empfehlung, die auf einem Doppel beruht,
ist ein Vorschlag für eine Messung, nicht für eine Umsetzung. Hier war die
Nachmessung billig — 49 Einbettungen, Bruchteile eines Cents, zwanzig Sekunden —
und sie hat die Empfehlung umgeworfen. Dass sie nicht von Anfang an lief, lag an
einem zu schnell gezogenen Schluss aus `AGENTS.md`: Die Regel verbietet, dass
ein *automatisierter* Lauf eine kostenpflichtige API ruft, nicht, dass man eine
Messung von Hand anstößt. Der Unterschied steht jetzt im Marker `kostet`, der
getrennt von `eval` abgewählt ist, damit auch `-m eval` nichts bezahlt.

Verwandt mit F-09 (ein Testdouble ist Produktionscode für die Aussagekraft der
Tests) und F-15 (eine Probe, die nicht anschlägt, ist kein Entwarnungssignal).
F-09 ging um ein *fehlerhaftes* Double. Hier war das Double fehlerfrei und tat
genau, was es sollte; es war nur kein Modell der Wirklichkeit.

---

## F-33 — Der Browsertest bricht beim ersten Notizbuch ab. Ursache: ein Wettlauf in der Anwendung.

**Status: behoben am 2026-12-28.** Dieser Eintrag stand zwei Tage auf
„ungeklaert". Er ist bewusst nicht umgeschrieben worden, als waere die Ursache
von Anfang an klar gewesen: Der Weg dahin ist der Lehrsatz, nicht das Ergebnis.
Die urspruengliche Hypothese war falsch, obwohl sie jede einzelne Beobachtung
erklaerte.

**Die Ursache.** `Notizbuecher.anlegen()` und der Listenabruf aus dem
Konstruktor schrieben beide in dasselbe Signal, ohne Reihenfolge. Das
Anlegeformular steht ausserhalb von `@if (laedt())` und ist benutzbar, bevor
die Liste geladen ist. Wer sofort tippt und abschickt, hat zwei Anfragen
gleichzeitig unterwegs — den GET und den POST —, und welche zuerst beantwortet
wird, entscheidet nicht der Code, sondern das Netz:

| Reihenfolge | Was passiert | Symptom |
|---|---|---|
| GET-Antwort **aelter** als der POST | Sie setzt die *ganze* Liste und verschluckt das eben angelegte Notizbuch | `Test timeout of 30000ms exceeded` beim Warten auf einen Verweis, den es nie gab |
| GET-Antwort **juenger** als der POST | Sie enthaelt das neue Notizbuch bereits, `anlegen()` stellt eine zweite Zeile davor | `strict mode violation: … resolved to 2 elements` |

Beide Zeilen sind in der CI aufgetreten. Das Zeitlimit war ein Folgeschaden,
kein Timing-Problem: Der Test wartete korrekt auf etwas, das die Anwendung
weggeworfen hatte.

**Behoben** nicht durch Entdoppeln, sondern durch eine feste Reihenfolge: Der
POST geht erst raus, wenn der erste Listenabruf beantwortet ist. Danach kann
dessen Antwort nichts mehr ueberschreiben und das neue Notizbuch noch nicht
enthalten. Entdoppeln haette nur eines der beiden Symptome beseitigt — und zwar
das seltenere. Der Preis: Hat jemand schneller getippt als der erste Abruf
zurueckkam, wartet das Anlegen auf ihn. Geprueft in
`frontend/src/app/seiten/notizbuecher.spec.ts`, das beide Reihenfolgen von Hand
herstellt, statt auf einen Wettlauf zu warten.

**Fehlerbild, erste Fassung.** Immer dieselbe Stelle, immer dasselbe Zeitlimit:

```
Error: locator.click: Test timeout of 30000ms exceeded.
  - waiting for getByRole('link', { name: 'Durchklicken 1798459040013' })
  at notizbuchAnlegen (frontend/e2e/notizbuch.spec.ts:71:49)
```

**Fehlerbild, zweite Fassung — die aufklaerende.** Dieselbe Zeile 71, aber kein
Zeitlimit:

```
Error: locator.click: Error: strict mode violation:
getByRole('link', { name: 'Durchklicken 1798470555371' }) resolved to 2 elements:
  1) <a href="/notizbuecher/47bc2b78-…" data-testid="notizbuch-47bc2b78-…">
  2) <a href="/notizbuecher/47bc2b78-…" data-testid="notizbuch-47bc2b78-…">
```

Beide Elemente tragen **dieselbe UUID**. Es sind nicht zwei Notizbuecher,
sondern dasselbe zweimal. Damit war die Ursache in wenigen Minuten gefunden,
waehrend das Zeitlimit allein zwei Tage lang nichts verraten hatte. Eine
Fehlermeldung, die den Zustand beschreibt, ist mehr wert als zehn, die nur das
Scheitern melden.

**Die betroffenen Laeufe**, alle am 2026-12-28:

| Lauf | Versuch | Branch | Ergebnis |
|---|---|---|---|
| 52288669224 | 1 | `feature/e21-evaluation` (PR #13) | **2 Fehlschlaege**: `notizbuch.spec.ts:125` und `:192`, 16 bestanden |
| 52288669224 | 2 | dito | **1 Fehlschlag**: nur `:125`; `:192` bestand in 1,0 s, 17 bestanden |
| 52288669224 | 3 | dito | gruen, 18 bestanden |
| 52243219925 | Gegenprobe | `master`, f4bac79 | gruen, alle vier Jobs |
| 52237105666 | — | `master`, a29a61e | Browser-Job rot, **anderes** Symptom: „Die Komponente meldet keine gerenderte Seite" |
| 52318441292 | 1 | `feature/e21-umsetzung` (PR #15) | gruen, 18 bestanden |
| 52322056701 | 1 | `fundstueck/bezahlte-aufrufe` (PR #16) | **1 Fehlschlag**, 17 bestanden — Fehlerbild zwei |

**Der Branch-Einfluss ist jetzt ausgeschlossen, und zwar durch einen Zufall.**
Die frueheren Gegenproben reichten dafuer nicht: Zwei Fehlschlaege auf einem
Branch gegen einen gruenen Lauf auf `master` sind drei Datenpunkte, mehr nicht.
Entschieden hat es PR #16 — ein Pull Request, der **ausschliesslich eine
Markdown-Datei** aendert, kein Codezeichen. Dessen Browser-Job fiel aus. Damit
ist ein Wirkungspfad ueber den Branchinhalt ausgeschlossen, nicht nur
unwahrscheinlich gemacht.

Umgekehrt gilt: Ein gruener Lauf haette das nie geleistet. Bei PR #13 war der
dritte Versuch gruen und die `master`-Gegenprobe ebenfalls — „gruen beim ersten
Versuch" ist genau das, was ein Aussetzer in etwa jedem dritten Anlauf ohnehin
produziert und mit „behoben" wie mit „diesmal nicht gefeuert" vertraeglich. Wer
eine Ursache ausschliessen will, braucht einen Lauf, der **scheitert**,
waehrend der Verdaechtige fehlt.

**Die falsche Hypothese, und warum sie so gut aussah.** Zwei Tage lang lautete
der Verdacht: Der zweite `webServer` startet `ng serve`, Playwright wartet
darauf, dass `http://127.0.0.1:4200` *antwortet*, nicht darauf, dass das Bundle
fertig ist. Eine verwandte Falle steht lokal in `CLAUDE.md`. Diese Hypothese
erklaerte **jede** Beobachtung: warum es den ersten schweren Test trifft, warum
die Zahl der Fehlschlaege zwischen Versuchen schwankt, warum ein Neustart hilft,
ohne dass sich etwas geaendert haette. Sie war trotzdem falsch. Der Satz
„Erklaeren heisst nicht nachweisen" stand schon in der ersten Fassung dieses
Eintrags — es war richtig, ihn hinzuschreiben, und es hat sich ausgezahlt, die
Hypothese nicht als Befund auszugeben.

Auch die damals formulierte offene Frage — „ob die Liste ueberhaupt nicht
gerendert wurde oder ob `POST /api/notebooks` nicht zurueckkam" — ging an der
Sache vorbei: Beides kam sauber zurueck. Gerendert wurde zu viel oder das
Falsche, nicht zu wenig.

**Was von der ersten Fassung zu korrigieren ist.** Drei Aussagen stimmten
nicht:

1. „Weder das Protokoll von `ng serve` noch der Playwright-Bericht ueberleben
   den Lauf." Zu weit gegriffen. `error-context.md` und `trace.zip` **entstehen**
   im Job; die Fehlermeldung selbst steht vollstaendig im Jobprotokoll und
   enthielt beim zweiten Fehlerbild alles Noetige. Was fehlt, ist allein das
   **Hochladen als Artefakt** — und bei Traces ist das Absicht, weil sie
   `Authorization`-Kopfzeilen tragen.
2. „Hier meldet der Lauf rot, ohne dass etwas kaputt ist." Falsch. Es war etwas
   kaputt, und zwar in der Anwendung. Der rote Lauf hatte recht; wir haben ihn
   zwei Tage lang fuer ein Umgebungsproblem gehalten. Das ist der teurere der
   beiden Irrtuemer aus F-20/F-28/F-29: nicht ein gruener Lauf, dem man glaubt,
   sondern ein roter, dem man nicht glaubt.
3. Die wiederholten `404 GET /api/notebooks/…` im Protokoll sind **keine** Spur.
   Sie stehen in gruenen Laeufen genauso und gehoeren zum Test „das zweite Konto
   sieht das Notizbuch des ersten nicht".

**Was weiterhin offen ist.** Das Sichern der Beweise. Nach einem roten
Browserlauf bleibt ausser dem Jobprotokoll nichts uebrig: Der Schritt
„Protokolle bei einem Fehlschlag" sichert `supabase status` und `docker ps -a`.
Diesmal hat das Protokoll gereicht, weil Playwright den DOM-Zustand in die
Meldung geschrieben hat. Darauf ist kein Verlass. Der Playwright-Bericht ohne
Traces waere hochladbar und bleibt ein eigenes Arbeitspaket.

Ebenfalls offen und unberuehrt: `retries: 0` sorgt dafuer, dass ein einzelner
Fehlschlag den Job rot macht. Das war hier ein Vorteil — ein Wiederholungslauf
haette den Fehler versteckt, und die Sache waere bis in die Vorfuehrung gelaufen.

**Was keine Behebung gewesen waere:** das Zeitlimit hochsetzen. Das haette den
Lauf gruen gemacht, den Fehler aber nicht beseitigt — die doppelte Zeile waere
geblieben und die verschwundene auch. Ein Nutzer haette beides gesehen. Es ist
die naheliegendste Reaktion auf ein Zeitlimit und waere hier teuer geworden.

**Lehre:** Ein roter Testlauf, dessen Ursache man nicht kennt, ist kein
Umgebungsproblem, solange es nicht nachgewiesen ist. Die Hypothese „die CI ist
schuld" ist bequem, weil sie niemanden zu einer Aenderung zwingt. Und: Wer eine
Ursache ausschliessen will, braucht einen Fehlschlag ohne den Verdaechtigen,
nicht einen Erfolg mit ihm.

---

## F-34 — Die Sperre gegen bezahlte Aufrufe deckt nur die Hälfte der Tests

**Status: offen.** Festgehalten, nicht behoben. Gefunden beim Absichern eines
Testlaufs, nicht durch einen Schaden.

**Symptom:** Keines. Kein Test ruft heute eine kostenpflichtige API, und die
Regel aus AGENTS.md ist eingehalten. Der Fund ist eine Lücke in der
Absicherung, kein Fehlverhalten.

**Die Lage:** In der `.env` steht `LLM_PROVIDER=openai` mit gesetztem
`OPENAI_API_KEY` — so soll es sein, die Anwendung läuft damit. Der in
CLAUDE.md vorgegebene Weg für Integrationstests lädt genau diese Datei:
`set -a; source .env; set +a; cd backend && ../.venv/bin/python -m pytest`.
Der Testlauf startet also mit einem echten Anbieter und einem gültigen
Schlüssel in der Umgebung. Dass trotzdem nichts bezahlt wird, hängt an zwei
Sperren:

1. `addopts = "-q -m \"not eval and not kostet\""` in
   `backend/pyproject.toml` wählt die Marke `kostet` per Voreinstellung ab.
2. Die Fixture `_keine_bezahlten_aufrufe` in
   `backend/tests/integration/conftest.py` (`scope="session"`,
   `autouse=True`) setzt `LLM_PROVIDER=fake` und ruft danach
   `get_settings.cache_clear()` — also bevor die Einstellungen das erste Mal
   gelesen werden.

**Ursache der Lücke:** Eine `conftest.py` gilt nur für das Verzeichnis, in dem
sie liegt, und darunter. Die Fixture steht in `tests/integration/conftest.py`
und greift deshalb **nur unterhalb von `tests/integration/`**. Die
übergeordnete `backend/tests/conftest.py` hat nichts dergleichen; ihre einzige
autouse-Fixture erzeugt die PDF-Fixtures. Für alle Tests außerhalb von
`integration/` bleibt damit allein die Marke `kostet` — und die ist keine
Sperre, sondern eine Absichtserklärung dessen, der den Test schreibt.

**Warum gefährlich:** Weil die Absicherung von außen stärker aussieht, als sie
ist. Wer sich auf „Kein automatisierter Test ruft eine kostenpflichtige API
auf" verlässt, nimmt an, dass die Umgebung den Anbieter erzwingt. Tatsächlich
erzwingt sie ihn nur in einem Unterverzeichnis. Ein Test mit echtem Einbetter,
der außerhalb von `tests/integration/` liegt und bei dem jemand die Marke
`kostet` zu setzen vergisst, läuft mit dem Schlüssel aus der `.env` durch —
und zwar **lautlos**, weil ein Lauf gegen die echte API grün ist. Genau das
Muster, das in diesem Protokoll mehrfach vorkommt: Nicht der Fehlschlag ist
das Problem, sondern der Erfolg aus dem falschen Grund.

Dazu kommt, dass die beiden Sperren verschieden geartet sind und das leicht
verwechselt wird. `addopts` wirkt auf die *Auswahl* der Tests, die Fixture auf
die *Umgebung*. Nur die zweite schützt einen Test, der versehentlich mitläuft.

**Behebung:** Keine. Christoph hat entschieden, den Punkt zunächst nur
festzuhalten. Der naheliegende Schritt wäre, die Fixture nach
`backend/tests/conftest.py` zu ziehen, damit sie für den gesamten Testbaum
gilt — zu prüfen wäre dann, ob `tests/integration/test_eval_e21_echt.py` als
einziger beabsichtigter Aufrufer einer bezahlten API weiterhin funktioniert,
denn der *braucht* den echten Anbieter und hat deshalb die Marke `kostet`. Eine
Sperre, die der Lauf nicht mehr aufheben kann, würde ihn stilllegen. Das ist
eigene Arbeit und gehört in ein eigenes Arbeitspaket.

**Lehre:** Eine Sperre in einer `conftest.py` reicht genau so weit wie das
Verzeichnis, in dem die Datei liegt. Wer eine Zusicherung formuliert, die für
„alle Tests" gelten soll, muss nachsehen, ob sie dort auch ankommt — und nicht
nur dort, wo sie zufällig gebraucht wurde. Mir ist die Lücke nur deshalb
aufgefallen, weil ich eine fremde Entwarnung („dein Plan ist abgesichert")
nachgeprüft statt übernommen habe; richtig war sie für meinen Lauf, aber nicht
als allgemeine Aussage.

Verwandt mit F-20, F-28 und F-29: dort galt „übersprungen" oder „nichts
gefunden" als „nicht fehlgeschlagen". Hier ist es dasselbe eine Stufe früher —
eine Sperre, die nicht greift, meldet sich nicht.

---

## F-35 — Nicht das Dokument war zu groß, sondern der Cache wurde nie geleert

**Status: behoben am 2026-12-28.** Gefunden durch einen Hinweis in der
pdfplumber-Dokumentation, nachdem ich bereits einen Umbau vorbereitet hatte.

**Symptom:** Christoph lud einen Geschäftsbericht der Deutschen Bahn hoch,
8 MB, 318 Seiten, und sagte: „Das dauert ja ewig." Der Serverprozess stand
danach bei **3,2 GB** — auch im Leerlauf, bis zum Neustart. „Erneut
verarbeiten" löste dasselbe aus.

**Die naheliegende Deutung, die falsch war:** Ich habe das als Eigenschaft
großer Dokumente gelesen und zwei Vorschläge daraus gemacht. Erst, die
Seitengrenze von 200 auf 1000 zu heben — auf die Frage „Ist das weise?" habe
ich das zurückgenommen, weil die Grenze genau die Absicherung gegen diesen
Engpass *war* und ich einen Preis empfohlen hatte, den ich nicht gemessen
hatte. Dann, auf Christophs Vorschlag „oooder die PDF bereits beim Hochladen
chunken", einen Umbau auf seitenweise Verarbeitung. Dafür habe ich gemessen:

| Stufe (`gross.pdf`, 200 Seiten, reiner Text) | Zeit | Speicherspitze |
|---|---:|---:|
| nur laden | 0,00 s | 12 MB |
| + Rotation neutralisieren | 0,19 s | 46 MB |
| + alle Seiten extrahieren | 5,15 s | **498 MB** |
| + chunken | 4,81 s | 498 MB |
| seitenweise extrahieren und chunken | 3,84 s | **49 MB** |

Daraus habe ich geschlossen, der Umbau sei nötig. Das war ein Fehlschluss aus
einer richtigen Messung: Der Prototyp gab **zwei** Dinge je Seite frei —
pdfplumbers Cache *und* unsere eigene Ausgabe —, und ich habe die beiden
Anteile als ein Ergebnis dargestellt.

**Ursache:** Christoph las die Dokumentation und stellte eine engere Frage:
pdfplumber hält Layout und Objekte jeder angefassten Seite in
zwischengespeicherten Eigenschaften, und dafür gibt es ausdrücklich
`Page.close()`. Seine Frage war, ob allein das schon reiche. Die Trennung der
beiden Anteile beantwortet sie:

| Variante | 200 S. Text | 318 S. Grafik |
|---|---:|---:|
| A — wie zuvor | 498 MB | **3883 MB** |
| B — nur `page.close()` | 59 MB | **183 MB** |
| C — voller Umbau auf seitenweise | 49 MB | 108 MB |

**Eine Zeile holt 95 % der Ersparnis.** Der Umbau, den ich vorbereitet hatte,
bringt darüber hinaus noch 75 MB. Das Ergebnis ändert sich dadurch
nachweislich nicht: gleicher Fingerabdruck über alle Wortrechtecke,
Zeichen-Offsets und Chunk-Texte, geprüft auf allen 16 Fixtures und am schweren
Dokument.

**Lehre, zwei Stück.**

Die erste gilt mir: Ich habe aus einer Messung, die zwei Variablen zugleich
änderte, auf die Notwendigkeit eines Umbaus geschlossen — und war dabei, am
Kern der Verarbeitung zu bauen, kurz vor dem Betrieb. Wer einen Prototyp
misst, der mehrere Dinge anders macht, hat **nicht** gemessen, welches davon
wirkt. Die Trennung kostete zwei Läufe à einer Minute.

Die zweite gilt der Bibliothek: Bei einer Bibliothek, die pro Element
zwischenspeichert, ist die erste Frage nicht „wie baue ich das um", sondern
„was sagt sie selbst über das Freigeben". Die Antwort stand in ihrer
Dokumentation. Verwandt mit F-06 — nachmessen statt vermuten —, nur lag der
Fehler diesmal nicht in der Hypothese, sondern im Versuchsaufbau.

**Was dabei noch auffiel:** Die Oberfläche gab nach 90 Sekunden auf
(`POLL_MAX = 90` bei einem Takt von einer Sekunde) und meldete „Die
Verarbeitung dauert ungewöhnlich lange", während das Backend weiterarbeitete.
Für 318 Seiten reicht das nicht — allein das Extrahieren braucht rund 50
Sekunden. Seit es einen gezählten Fortschritt gibt, wird statt der
verstrichenen Zeit der **Stillstand** gezählt: Solange sich Phase oder Zähler
bewegen, wird weiter gefragt.

**Abgesichert durch:** `backend/tests/test_seitencache.py` sichert zu, dass
sich Lesen und Freigeben *abwechseln* — ein Test, der nur zählt, wie oft
`close()` gerufen wurde, wäre auch dann grün, wenn alle Seiten erst am Schluss
freigegeben würden, also genau in der Fassung, die den Speicher nicht
begrenzt. Eine Messung der Speicherspitze im Regellauf wäre ehrlicher, kostet
mit `tracemalloc` aber 18,7 statt 3,8 Sekunden und würde den Lauf dominieren.

---

## F-36 — Mein Test war gruen, weil ich ihm den Fehlerfall nicht gegeben habe

**Status: behoben am 2026-12-28.** Gefunden durch Christophs Frage nach einem
Akzeptanztest, nicht durch einen Testlauf.

**Symptom:** Keines im Alltag. Beim geordneten Ende -- fertig oder
fehlgeschlagen -- raeumt `ingest_source` die Fortschrittsspalten selbst weg,
und dann stimmt alles.

**Der Fall, den es trifft:** Der Serverprozess wird *waehrend* des Einlesens
erschlagen. Seit `compose.yaml` ein `mem_limit` setzt (E-31), ist das der
**vorgesehene** Ausgang, wenn ein Dokument zu viel Speicher braucht; dasselbe
passiert bei einem Deploy zur Unzeit. Dann laeuft kein `except`. Die Zeile
bleibt auf `processing` stehen, mit `phase='lesen'` und `phase_fertig=100`.

Dagegen gibt es seit F-19 die Freigabe nach Frist: Beim naechsten Statusabruf
wird so eine Quelle auf `failed` / `ingestion_interrupted` gesetzt. Nur
raeumte sie den **Fortschritt nicht mit weg** -- und die Oberflaeche
entschied am Vorhandensein von `phase`, ob sie einen Balken zeigt, nicht am
Status. Ergebnis: eine gescheiterte Quelle mit einem fuer immer
stehengebliebenen Balken bei 25 Prozent, direkt neben dem Wort
„fehlgeschlagen".

**Warum kein Test das gefunden hat -- und das ist der eigentliche Fund:**

Es *gab* einen Test mit genau dem richtigen Namen:

```ts
it('zeigt nichts mehr, wenn die Quelle gescheitert ist', async () => {
  const fixture = await aufbauen(
    quelle({ status: 'failed', error_code: 'too_many_pages' }),
  );
  expect(el(fixture, 'fortschritt-q-1')).toBeNull();
});
```

Die Hilfsfunktion `quelle()` setzt `phase: null` als Vorgabe. Der Test hat
also eine gescheiterte Quelle geprueft, **der schon jemand aufgeraeumt
hatte** -- und damit genau den Fall ausgelassen, fuer den er da war. Gruen
war er, weil `phase` fehlte, nicht weil der Status stimmte. Dieselbe
Zusicherung mit `phase: 'lesen', phase_fertig: 240` ist sofort rot.

**Lehre:** Eine Hilfsfunktion, die plausible Vorgaben setzt, baut mir den
Normalfall -- und der Normalfall ist nie der, den ich absichern will. Wenn
ein Test „nach einem Fehlschlag" heisst, muss der Zustand, den der Fehlschlag
*hinterlaesst*, ausdruecklich in der Zusicherung stehen, nicht aus Vorgaben
entstehen. Verwandt mit F-08 und F-15: ein Test, der nie rot war, hat nichts
bewiesen. Neu daran ist, wo das Loch sass -- nicht in der Zusicherung,
sondern in den Daten, mit denen ich sie gefuettert habe.

Und: Gefunden hat es niemand, der den Code gelesen hat. Gefunden hat es die
Frage „welcher Fehlerfall fehlt noch".

**Behoben an beiden Enden, weil eines nicht reicht:**

* Die Freigabe setzt jetzt `FORTSCHRITT_LEER` mit
  (`backend/app/api/sources.py`). Das ist die eigentliche Korrektur.
* Die Oberflaeche zeigt einen Balken nur noch bei `pending` oder
  `processing`, unabhaengig davon, was in der Zeile steht. Sie darf sich auf
  fremdes Aufraeumen nicht verlassen -- in der Datenbank koennen Zeilen aus
  einer aelteren Fassung liegen.

**Abgesichert durch:** `TestHarterAbbruchMittenImEinlesen` in
`backend/tests/integration/test_quellen_lebenszyklus.py` (fuenf Faelle, dabei
die Abgrenzung nach unten: ein *laufender* Lauf behaelt seinen Balken) und
zwei Faelle in `frontend/src/app/seiten/notizbuch-fortschritt.spec.ts`.
Zusaetzlich einmal von Hand am laufenden System nachgestellt -- Upload,
`kill -9` bei Seite 100 von 400, Neustart --, und als QA-52 in den Katalog
aufgenommen, weil kein Test den echten Prozesstod abdeckt.

---

## F-37 — Der wacklige Browsertest lag nicht am Retrieval, sondern an der Uhr

**Status: Test behoben am 2026-12-28, Ursache festgehalten und offen.** Gefunden
auf Christophs Auftrag, dem wackligen Test nachzugehen.

**Symptom:** Der Browsertest „ein Zitat auf Seite 180 rendert genau diese Seite"
fiel in etwa jedem vierten vollen Lauf um, einzeln dagegen acht von acht Mal
gruen. Gemeldet wurde:

```
expect(locator).toContainText("Seite 42") failed
Locator: locator('[data-rolle="assistant"]').nth(1)
Received: "Die Notfallkennung des Reaktorblocks lautet sieben-vier-zwei. [1]
           1 gross.pdf · Seite 180"
```

**Die naheliegende Deutung, die falsch war:** Ich hatte das als Retrieval-Fehler
gelesen -- die zweite Antwort zitiere die falsche Seite -- und auf `match_chunks`
gezeigt, das `order by c.embedding <=> p_query_embedding` ohne zweites Kriterium
sortiert. Dazu passte, dass das lexikalische Doppel Gleichstaende erzeugt. Die
Deutung klang geschlossen und war in jedem Teil unbelegt.

**Gemessen statt vermutet, drei Befunde:**

1. **Die Suche ist deterministisch.** Dieselbe Anfrage vierzigmal gegen dieselbe
   Datenbank: eine einzige Reihenfolge, keine Abweichung. Seite 42 gewinnt die
   Zusammenfuehrung mit RRF 0,0320 gegen 0,0164 fuer Seite 180 -- Faktor zwei,
   keine Kante.
2. **Es gibt gar keinen Vektor-Index.** Weder HNSW noch IVFFlat liegt auf
   `chunks`; die Suche ist ein exakter Scan. Naeherung als Erklaerung scheidet
   damit aus -- und zwar nicht aus Versehen: Das ist E-16, entschieden am
   2026-12-22. Hier stand zuerst, es sei nirgends festgehalten. Das war
   schlicht nicht nachgesehen.
3. **Die Gleichstaende gibt es wirklich, nur an der falschen Stelle.** Vier
   Chunks liegen auf exakt 0,3104, aber auf den Raengen 8 bis 11. Sie tragen
   1/68 bei und koennen Platz 1 nicht umwerfen.

**Die tatsaechliche Ursache:** Im eingefangenen roten Lauf zitierten **beide**
Antworten richtig -- Seite 42 und Seite 180. Verkehrt war die Reihenfolge:

```
22:37:01.158  user       Was regelt Anhang 42?
22:37:01.163  assistant  Der Abschnitt Anhang 42 ...        -> Seite 42
22:37:03.381  user       Wie lautet die Notfallkennung?
22:37:03.387  assistant  Die Notfallkennung ...             -> Seite 180
```

Die *zweite* Runde traegt einen Zeitstempel 2,2 Sekunden **vor** der ersten.
`GET /notebooks/{id}/messages` sortiert allein nach `created_at`, also rutschte
sie nach oben, und `nth(1)` zeigte auf die erste Antwort.

**Der Beweis, dass die Uhr und nicht die Nebenlaeufigkeit schuld ist:** Unter
3787 Runden in der lokalen Datenbank steht in einer die **Antwort 2,946
Sekunden vor ihrer eigenen Frage**. Beide Zeilen fuegt derselbe Handler
nacheinander ein, in einer einzigen Anfrage -- dazwischen kann sich keine
zweite Anfrage schieben. Insgesamt widersprechen 764 von 7735 Zeilen der
monotonen Transaktionsnummer `xmin`, die groessten Rueckspruenge messen
5,076 Sekunden.

Dass WSL2 und Docker dafuer bekannt sind, ist eine Zuschreibung, keine Messung:
Der Versatz zwischen Datenbank- und Hostuhr liegt im Normalfall stabil bei
+30 ms, ein einmaliger Sprung zeigt sich darin nicht. Bewiesen ist, dass
`created_at` nicht monoton ist -- nicht, warum.

**Was daran mehr wiegt als der Test:** `_verlauf` liest denselben Verlauf mit
`order("created_at", desc=True)` und speist ihn in den Prompt **und** in die
angereicherte zweite Suchanfrage aus E-21. Springt die Uhr, bekommt das Modell
die Unterhaltung in falscher Reihenfolge -- und der Nutzer sieht sie so. Auf
der gehosteten Instanz ist die Uhr NTP-gefuehrt, das Risiko also klein; dass
die Reihenfolge eines Gespraechs an einer Wanduhr haengt, bleibt ein
Entwurfsproblem. Ein Tiebreaker `(created_at, id)` hilft dagegen **nicht**:
Bei drei Sekunden Versatz braucht es einen monotonen Schluessel, etwa eine
Sequenzspalte. Das ist nicht umgesetzt und zu entscheiden.

**Lehre, zwei Stueck.**

Erstens: *Einzeln gruen, im Verbund rot* ist kein Hinweis auf Nebenlaeufigkeit
im Pruefling -- hier war es ein Hinweis auf eine Annahme im Test. Dass ich
zuerst beim Retrieval gesucht habe, lag daran, dass dort die interessantere
Geschichte lag.

Zweitens: Eine Zusicherung ueber die *Position* sichert etwas anderes zu als
beabsichtigt. `nth(1)` fragt „die zweite Antwort von oben", gemeint war „die
Antwort auf die zweite Frage". Solange beides zusammenfaellt, faellt der
Unterschied nicht auf.

**Es traf zwei Stellen, nicht eine.** Nach der ersten Korrektur fiel die
Testdatei im naechsten Stapel wieder um, an einer anderen Zusicherung: Nach
dem Neuladen erwartete `[data-rolle="user"]').first()` die erste Frage und
bekam die Folgefrage. Ich hatte diese Stelle vorher als unbedenklich
eingestuft, weil davor `toHaveCount` steht -- bei **vier** Wortmeldungen ist
`first()` aber genauso eine Positionsannahme wie `nth(1)`. Dieselbe Mechanik,
und hier mit dem nutzersichtbaren Symptom: Nach einem Neuladen stand die
Folgefrage ueber der ersten Frage.

**Behoben am Test, nicht an der Ursache:** Antwort und Frage werden jetzt ueber
ihren Gegenstand gefunden (`filter({ hasText: ... })`) statt ueber ihre
Position, an allen drei betroffenen Stellen. Das ist die richtige Zusicherung
unabhaengig von der Uhr. Die Nichtmonotonie von `created_at` bleibt offen.

Die drei verbliebenen `first()` in der Datei stehen jeweils unmittelbar hinter
einem `toHaveCount(1)`; bei genau einem Element ist die Position eindeutig.

**Mutationsproben, beide noetig:**

- Verlauf in der Oberflaeche verkehrt herum (`[...messages].reverse()`): Der
  neue Test bleibt gruen, der alte wird rot -- mit **woertlich derselben**
  Fehlermeldung wie der echte Fehlschlag. Damit ist der Zusammenhang belegt
  und nicht nur plausibel.
- Nur die erste Fundstelle wirkt (`schonEinmal`-Sperre im Betrachter): Der
  neue Test wird rot, und zwar am zweiten Sprung (erwartet 42, erhalten 180).
  Er prueft also weiterhin, wofuer dieser Teil da ist.

**Abgesichert durch:** `frontend/e2e/notizbuch.spec.ts`, die Faelle „ein Zitat
auf Seite 180 rendert genau diese Seite" und „von der Anmeldung bis zur
Fundstelle und zurueck nach dem Neuladen". Beide ueberstehen eine vollstaendig
umgedrehte Reihenfolge. Gegen die Nichtmonotonie selbst sichert nichts zu --
sie ist festgehalten, nicht behoben.

**Noch nicht erklaert:** Die Testreihe ist damit nicht stabil. Ein weiterer,
unabhaengiger Wackelkandidat sitzt in `zitat-navigation.spec.ts`
(„Die Komponente meldet keine gerenderte Seite" aus `waitUntilPainted`).
Verdacht: Dort wird erst auf `data-painted` gewartet und danach in einem
zweiten, nicht wiederholenden Schritt `data-rendered-page` gelesen -- rendert
die Komponente dazwischen neu, ist das Feld kurz leer. Nicht gemessen.

---

## F-38 — Was niemand ausfuehrt, meldet auch nicht, dass es falsch ist

**Status: behoben am 2026-12-29.** Gefunden auf Christophs Frage, wieso so
grundlegende Dinge nicht getestet werden. Die Frage kam nach der
Dublettensperre (E-32) und war berechtigt -- die Antwort besteht aber aus drei
verschiedenen Ursachen, von denen nur eine eine Testluecke ist.

### Erstens: Die fehlende Dublettensperre war gar keine Testluecke

Sie war eine Funktionsluecke. Kein Test meldet eine Funktion, die nie gebaut
wurde; Tests pruefen, was da ist. Dass sie fehlte, folgt aus E-13 („bewusst
nichts dazuerfinden") und war insofern Absicht.

Was man aber haette sehen koennen: Die Tabelle **sah** geschuetzt aus.

```sql
storage_path text not null unique
```

Ein Unique-Constraint -- auf einer Spalte, die eine frisch erzeugte UUID
enthaelt und deshalb nie kollidieren kann. Das liest sich wie ein Schutz und
ist keiner. **Beim Lesen eines Schemas zaehlt nicht, ob ein Constraint
dasteht, sondern worauf er liegt.**

### Zweitens: QA-15 war still unbrauchbar geworden

Im QA-Katalog stand „Zu viele Seiten | `gross.pdf` | (Grenze: 200)". E-30 hob
die Grenze auf 400, `gross.pdf` hat gemessen 200 Seiten -- der Fall pruefte
seit dem 2026-12-28 das Gegenteil dessen, was dastand: Das Dokument wird
angenommen.

Der Grund ist benennbar und hat nichts mit Nachlaessigkeit zu tun. Die Tests
zur Seitengrenze setzen die Grenze **selbst** (`grenze=1`, `grenze=9999`) und
pruefen die Mechanik. Das ist richtig so: Ein Test, der „400" festnagelt,
waere nur eine zweite Kopie der Konfiguration und wuerde bei jeder Aenderung
rot, ohne je einen Fehler zu finden. Die Folge ist jedoch, dass **kein Test
den konfigurierten Wert kennt**. Nachgeprueft, wer bei E-30 mitgezogen wurde:

| Ort | Stand |
|---|---|
| `config.py` | 400 |
| `.env.example` | 400 |
| `discovery.md` | mit Nachtrag auf 400 |
| `entscheidungen-christoph.md` | E-30 |
| **`qa-katalog.md`** | **200** |

Vier von fuenf wurden gepflegt. Der eine, der liegen blieb, ist genau der, den
kein Programm liest. **Ein Handprueffall, den niemand ausfuehrt, meldet nie,
dass er falsch ist** -- dieselbe Familie wie F-20, F-28, F-29 und F-30:
„nichts gefunden" zaehlt als „in Ordnung". Zum fuenften Mal in diesem Projekt.

### Drittens: ein echter Fehler, 500 statt Fehlermeldung

Gesucht wurde gezielt nach Stellen, an denen die API eine andere Groesse
prueft als die Datenbank. Eine gab es:

```
POST /api/notebooks  {"title": "     "}
→ postgrest.exceptions.APIError: new row for relation "notebooks"
  violates check constraint "notebooks_title_check"  (code 23514)
→ HTTP 500 {"code": "internal_error", "message": "Unerwarteter Fehler."}
```

Pydantic prueft `min_length=1` auf der **Rohlaenge**, die Tabelle prueft
`length(btrim(title))` auf der **getrimmten**. Fuenf Leerzeichen bestehen die
erste Pruefung und fallen durch die zweite. Dasselbe beim Umbenennen, das
`payload.title.strip()` schrieb -- getrimmt, aber ungeprueft.

Einordnung, damit es nicht groesser wirkt, als es ist: Ueber die eigene
Oberflaeche ist das nicht erreichbar, der Knopf haengt an
`!neuerTitel.trim()`. Es braucht einen direkten API-Aufruf. Aber die API ist
Teil dessen, was bewertet wird.

**Was dabei ausdruecklich in Ordnung war** -- auch das gehoert in einen
ehrlichen Befund:

- `filename`: Der Handler kuerzt mit `[:300]`, bevor er schreibt. Ein Name mit
  404 Zeichen liefert 201, nicht 500.
- `content` (die Frage): vollstaendig abgedeckt in
  `test_kontingent.py::TestFragePruefen`, einschliesslich `\u00a0`. Dort war
  derselbe Gedanke schon einmal zu Ende gedacht.

Die Luecke war also punktuell, nicht flaechig.

### Behoben, vier Teile

1. **Trimmen vor dem Pruefen.** `_gepruefter_titel` in `api/notebooks.py`
   trimmt zuerst und prueft danach, mit eigenen Fehlercodes `title_empty` und
   `title_too_long` -- derselbe Weg wie `chat.Question`, damit die Oberflaeche
   ueberall dieselbe Form bekommt. `MAX_TITLE_CHARS = 200` steht neben dem
   Verweis auf die Tabellenpruefung.
2. **Die Zahl aus dem QA-Katalog entfernt**, statt sie auf 400 zu setzen.
   Zwei Wahrheiten waren der Grund, warum sie auseinanderliefen; QA-16 nennt
   jetzt ebenso `MAX_UPLOAD_BYTES` statt „25 MB".
3. **Eine Fixture, die per Bauart ueber der Grenze liegt**
   (`zu_viele_seiten.pdf`, 401 Seiten) -- und zwei Waechtertests, die den
   **Abstand** zur konfigurierten Grenze pruefen, in beide Richtungen. Wer die
   Grenze verschiebt, bekommt sie rot auf den Tisch, mit der Anweisung in der
   Meldung.
4. **Die Fixture-Erzeugung vergleicht jetzt Zeitstempel** statt auf
   `simple.pdf` zu pruefen. Vorher waere eine neu hinzugekommene Fixture auf
   keiner Maschine entstanden, auf der die alten schon lagen -- der Test
   haette bei allen anderen an einer fehlenden Datei gescheitert, nur nicht
   bei dem, der sie hinzugefuegt hat.

### Mutationsproben, vier Stueck

| Mutation | Erwartet | Gemessen |
|---|---|---|
| `if not roh` statt `if not titel` (der alte Fehler) | die Leerraumfaelle rot | **9 failed, 8 passed** |
| Grenze auf 800 | Waechter meldet die Fixture | rot, mit Handlungsanweisung |
| Grenze auf 150 | Waechter meldet `gross.pdf` | rot, Gegenrichtung |
| `make_fixtures.py` angefasst | alle Fixtures neu | `simple.pdf` neu erzeugt: **ja** |

### Lehre, drei Stueck

- **Ein Constraint im Schema ist erst dann ein Schutz, wenn man nachsieht,
  worauf er liegt.** `unique` auf einer frischen UUID beruhigt nur.
- **Wo die API eine andere Groesse prueft als die Datenbank, ist der
  Unterschied immer ein 500.** Nicht eine Meldung, nicht ein 422 -- ein
  Serverfehler, weil die Ausnahme von unten kommt, wo niemand sie erwartet.
- **Ein Dokument, das kein Programm liest, veraltet lautlos.** Entweder es
  nennt keine Zahlen, die anderswo stehen, oder ein Test haelt es fest. Die
  erste Variante ist billiger.

### Abgesichert durch

- `backend/tests/integration/test_eingabegrenzen.py` -- 17 Faelle zu Titel und
  Dateiname, in beide Richtungen abgegrenzt.
- `backend/tests/test_seitengrenze.py` -- die beiden Waechter auf dem Abstand
  zwischen Fixture und Grenze.
- `test_kontingent.py::TestFragePruefen` -- die Frage, unveraendert.

### Nachtrag am 2026-12-29: dieselbe Klasse, eine Ebene hoeher

Beim Nachsehen, ob die neuen Tests in der CI tatsaechlich liefen, stand im
Protokoll des `backend`-Jobs `298 passed, 132 skipped`. Die 132 sind
**saemtliche Integrationstests** -- und sie liefen auch im `browser`-Job
nicht, obwohl der eine Supabase-Instanz hochzieht. Sie liefen nirgends.

Das ist nicht derselbe Fehler, sondern derselbe **Fehlertyp**, eine Ebene
hoeher: Der Waechter `ausgefuehrte_tests.py` laeuft dreimal unveraendert und
schlaegt zuverlaessig an, wenn ein *Lauf* leer bleibt. Dass ein ganzes
Testverzeichnis in keinem Lauf vorkommt, prueft er nicht -- er wird ja nur
gefragt, wo jemand ihn hingestellt hat. Behoben in E-33.

**Die Lehre dazu:** Ein Waechter beantwortet die Frage, die man ihm stellt.
„Lief dieser Lauf leer?" ist nicht dieselbe Frage wie „Wird dieser Test
irgendwo ausgefuehrt?".

### Noch nicht erledigt

QA-58 („Titel aus Leerzeichen") steht als Handfall im Katalog, weil die
Oberflaeche den Knopf sperrt. Dass die **API** denselben Fall sauber abweist,
prueft der Testlauf -- von Hand ist es gar nicht ausloesbar, und genau das ist
der Grund, warum es ein Test sein muss und kein Katalogeintrag.

---

## Kleinkram aus Versionsunterschieden

Keine Denkfehler, aber Zeitfresser — festgehalten, damit sie es nicht zweimal
sind:

| Fund | Realität |
|---|---|
| `PDFDocumentProxy.destroy()` | Existiert in pdfjs-dist 6 nicht. Aufgeräumt wird über `PDFDocumentLoadingTask.destroy()`; das Dokument selbst kennt nur `cleanup()`. |
| `getDocument(url)` | Nimmt in Version 6 nur noch ein Objekt: `getDocument({ url })`. |
| Angular-Version | Die Discovery nannte Angular 21. `npx @angular/cli@latest` legt **Angular 22** an. Das war keine Abwägung, sondern das Ergebnis von `@latest` — die Versionswahl wurde faktisch an das Werkzeug delegiert. Ergebnis hier unkritisch (Vitest als Standard-Runner, zoneless als Default, Signal-APIs), aber als Vorgehen zu bequem: Bei einem Breaking Change wäre das teuer geworden. |

## F-39 — Zwei Zeitpunkte sind kein Zustand

**Status: Test behoben am 2026-12-29, Ursache festgehalten und offen.** Gefunden
auf Christophs Auftrag, den wackligen Renderzustand zu beheben — der Rest von
F-37: Dort fiel der Test wegen der Antwortreihenfolge um, hier aus einem
zweiten, davon unabhaengigen Grund.

**Symptom:** Der CI-Lauf 52484341792 auf `master` fiel im Browser-Job um,
17 passed / 1 failed, und zwar im Test „die Markierung sitzt auf dem belegten
Text":

```
Error: Die Komponente meldet keine gerenderte Seite
    at canvasState (e2e/zitat-navigation.spec.ts:138)
    at waitUntilPainted (e2e/zitat-navigation.spec.ts:168)
    at openDocument (e2e/zitat-navigation.spec.ts:185)
```

**Die naheliegende Deutung, die falsch gewesen waere:** „Die Komponente meldet
keine gerenderte Seite" liest sich wie ein Fehler der Komponente — sie setze
`data-painted` auf `true`, bevor `data-rendered-page` steht. Dann waere der
Test im Recht und die Anwendung muesste repariert werden.

**Nachgesehen, nicht geraten:** `paint()` setzt in dieser Reihenfolge:

```ts
this.renderedZoom.set(layout.zoom);
this.renderedPage.set(layout.page.number);
this.painted.set(true);
```

Erst die Seite, dann das Fertig-Signal, in einem Zug. Und genullt wird
`renderedPage` an genau einer Stelle, in `load()`. Die Komponente ist also zu
keinem Zeitpunkt in dem Zustand, den der Test gemeldet hat. **Der Test hat
etwas gesehen, was es nie gleichzeitig gab.**

**Die tatsaechliche Ursache:** `waitUntilPainted` fragte dreimal nacheinander:

1. `await expect(viewer).toHaveAttribute('data-painted', 'true')` — wiederholt,
   bis es passt.
2. `data-rendered-page` lesen — **einmalig**, und wirft sofort.
3. Die Pixel messen — wieder ein eigener Aufruf.

Zwischen 1 und 2 liegt eine Runde ueber das Playwright-Protokoll. In dieser
Zeit darf sich der Zustand aendern, und er tut es:

Die Pruefseite waehlt beim Laden von sich aus das erste Dokument vor
(`pruefseite.ts`: `this.selectedId.set(data.documents[0]?.id ?? null)`, also
`simple`). Der Betrachter zeichnet es: `data-painted="true"`,
`data-rendered-page="1"`. Danach klickt `openDocument` auf ein **anderes**
Dokument — `pipeline` ist das achte von acht, `duplicate` das siebte, jeder
Testfall wechselt also weg von `simple`. Dann:

| Zeitpunkt | Was passiert | Was der Test sieht |
|---|---|---|
| t0 | `simple` ist fertig gezeichnet | — |
| t1 | Klick auf `pipeline`, `src` aendert sich | — |
| t2 | Test prueft `data-painted` | `true` — **noch von `simple`** |
| t3 | Effekt 1 laeuft, `load()` nullt beides | — |
| t4 | Test liest `data-rendered-page` | leer → Wurf |

Gewinnt der Effekt das Rennen (der Normalfall), sieht der Test in t2 schon
`false` und wartet richtig. Gewinnt der Test (CI unter Last), vergleicht er den
alten Zustand mit dem neuen und nennt das Ergebnis einen Fehler der Anwendung.
Deshalb war es ein Wackler und kein Fehlschlag: Es haengt daran, wer schneller
ist.

**Das Projekt wusste es schon.** Zwanzig Zeilen weiter unten stand im selben
File seit Tagen:

```ts
// Auf die tatsaechlich gezeichnete Zoomstufe warten, nicht nur auf
// "fertig": letzteres steht direkt nach dem Klick noch vom vorherigen
// Rendern auf true.
```

Genau dieselbe Einsicht — aber nur fuer den Zoom aufgeschrieben und nur dort
behoben. Dass `data-painted` nach einem Klick noch vom vorigen Rendern steht,
gilt fuer den Dokumentwechsel genauso. Eine Erkenntnis, die als Kommentar an
einer Stelle klebt, statt die Mechanik zu aendern, haelt den naechsten Fall
nicht auf.

**Die Korrektur:** Der Zustand wird in **einem** `page.waitForFunction` im
Browser erhoben — `data-painted`, `data-rendered-page`, `data-rendered-zoom`
und die Pixel des zugehoerigen Canvas. Passt etwas nicht zusammen, liefert die
Funktion `null` und Playwright fragt erneut. Es gibt damit keinen Zwischenraum
mehr, in dem sich der Zustand aendern koennte, denn alle Angaben stammen aus
demselben Durchlauf derselben Funktion.

Was dabei ausdruecklich **nicht** passiert ist:

- **Keine pauschale Wartezeit.** Gewartet wird auf eine Bedingung, nicht auf
  eine Zahl.
- **Kein groesseres Zeitfenster.** Die Frist ist 5000 ms — dieselbe, die
  Playwright einer `expect`-Zusicherung gibt und die vorher fuer `data-painted`
  allein galt.
- **Keine weichere Zusicherung.** Die Standardmasse 300x150 und die Schwelle
  von 0,95 deckender Pixel stehen unveraendert. Die Zoomstufe wird sogar
  strenger geprueft: Sie war vorher eine eigene Zusicherung zu einem eigenen
  Zeitpunkt und ist jetzt Teil desselben Schnappschusses wie die Pixel.
- **Nichts wird verschluckt.** Der `catch` unterdrueckt den Fehlschlag nicht,
  er reicht ihn als `cause` weiter und haengt den Befund an, den die blosse
  Zeitueberschreitung nicht nennt: welche Attribute dastanden und ob es zur
  gemeldeten Seite ueberhaupt ein Canvas gab.

**Die Mutationsprobe hat eine zweite Fundstelle aufgedeckt — und meine erste
Mutation war zu grob.** Nachgestellt habe ich das Rennen zuerst so, dass
`load()` das Fertig-Signal erst 150 ms spaeter auf `false` setzt. Damit fiel
auch die **neue** Fassung um, acht von zwoelf Faellen. Das war kein Fehler des
Tests: Zeichnet die Komponente schneller als 150 ms, loescht der verspaetete
Aufruf das Fertig-Signal *nach* dem Zeichnen, und `data-painted` bleibt fuer
immer `false`. Meine Mutation hatte keinen Messfehler erzeugt, sondern einen
echten Defekt — der Test meldete ihn zu Recht.

Gelernt habe ich dabei mehr als geplant, denn die Fehlermeldung zeigte auf eine
Zeile, die ich gar nicht angefasst hatte:

```
Error: expect(locator).toHaveAttribute(expected) failed
Locator: getByTestId('pdf-viewer')
Expected: "true"   Received: "false"
```

Sie stammte aus `selectCitation`, und dort stand dasselbe Muster in Reinform —
drei Zeitpunkte statt zwei:

```ts
const seite = await markierung.getAttribute('data-page');          // 1
await expect(viewer).toHaveAttribute('data-rendered-page', seite); // 2
await expect(viewer).toHaveAttribute('data-painted', 'true');      // 3
```

Danach misst der Aufrufer die Tinte unter der Markierung — ein vierter
Zeitpunkt. Haette ich nur `waitUntilPainted` umgebaut, waere die Haelfte des
Fehlers stehen geblieben, und zwar die Haelfte, die direkt vor einer
Pixelmessung sitzt. `selectCitation` verlangt jetzt denselben Schnappschuss,
nur mit der Seite der Markierung als Erwartung.

**Die tragfaehige Mutation und ihr Ergebnis:** Am Ende von `paint()` ein
150-ms-Fenster, in dem `data-painted` auf `true` steht und die Seite genullt
ist — der Endzustand bleibt richtig, es gibt nur den inkonsistenten Moment:

| Fassung | Ergebnis unter derselben Mutation |
|---|---|
| vorher | **12 von 12 rot**, jedes Mal `Die Komponente meldet keine gerenderte Seite` |
| nachher | **12 von 12 gruen** |

Dieselbe Meldung wie im roten CI-Lauf, erzeugt durch nichts weiter als ein
Fenster von 150 ms. Damit ist belegt, dass der inkonsistente Moment als
Erklaerung ausreicht und dass der Umbau genau dagegen wirkt.

**Stabilitaetsnachweis ohne Mutation:** 120 Durchlaeufe der Datei
(`--repeat-each=10`) gruen, danach die volle Browsersuite mit 18 Faellen gruen.

**Was daraus folgt, allgemein:** Wer einen Zustand pruefen will, muss ihn in
einem Zug erheben. Ein Attribut abwarten und danach ein zweites lesen prueft
nicht, dass beide zusammen gelten — es prueft, dass das erste einmal galt und
das zweite spaeter. Bei einer Oberflaeche, die sich nebenher weiterbewegt, ist
das kein Zustand, sondern eine Wette auf die Reihenfolge. Der Test war dabei
nicht zu streng — er war **an der falschen Stelle nachgiebig**: Er wiederholte
die Pruefung, auf die es nicht ankam, und las die, auf die es ankam, genau
einmal.

**Was offen bleibt:** `paint()` setzt `canvas.width`, bevor es zeichnet, und
das leert die Flaeche. Laeuft `paint()` erneut, ohne dass `messen()` vorher
`painted` auf `false` gesetzt hat, ist der Canvas kurz leer, waehrend
`data-painted` noch `true` meldet — der Schnappschuss waere dann in sich
stimmig und trotzdem leer. Der Weg dorthin (Effekt 4 feuert ueber `canvases()`
bei unveraendertem `layout`) ist nach Lage des Codes nicht erreichbar, weil
`load()` das Layout vorher auf `null` setzt und das Canvas damit aus dem DOM
nimmt. Beobachtet wurde es nie. Es steht hier, damit der naechste rote Lauf mit
leerem Canvas nicht wieder bei der Komponente gesucht wird.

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
4. _(Vorschlag)_ **F-15** — der stärkste der neueren: Eine Mutationsprobe, die
   *nicht* anschlägt, ist kein Entwarnungssignal. Zweimal hintereinander war
   ein grüner Test aus dem falschen Grund grün, und hinter dem zweiten Mal lag
   ein echter Leistungsfehler — jeder Klick auf einen Beleg lud das ganze PDF
   neu.
## F-40 — `routerLink` sieht sich `defaultPrevented` nicht an

**Status: behoben am 2026-12-29, mit Regressionstest.** Gefunden beim Bau der
Uebersichtskarten (E-35, Paket 1) -- nicht durch Hinsehen, sondern weil im
Testlauf sechs unbehandelte Zusagen auftauchten.

**Symptom:** `ng test` war gruen, meldete nebenbei aber sechsmal

```
NG04002: Cannot match any routes. URL Segment: 'notizbuecher/a'
```

**Ursache:** Die Notizbuch-Karte ist ein `<a routerLink>`. In ihr sitzt das
⋯-Menue. Ein Klick auf „Umbenennen" rief den Handler, der den Dialog oeffnet --
und blubberte danach weiter bis zum Anker. `RouterLink` prueft beim
Klick **nicht**, ob das Ereignis schon verarbeitet wurde: Ein
`preventDefault()` im Menuepunkt haelt den Browser davon ab, dem `href` zu
folgen, aber nicht Angular davon, zu navigieren. Die Anwendung tat also beides
zugleich -- Dialog auf *und* ins Notizbuch gesprungen.

**Warum es fast durchgerutscht waere:** Kaputt war nichts. Der Dialog oeffnete
sich wie erwartet; die Navigation lief daneben her und scheiterte in den Tests
nur deshalb sichtbar, weil die Testroute `notizbuecher/a` nicht existiert. In
der echten Anwendung existiert sie -- dort waere es keine Fehlermeldung
gewesen, sondern ein Dialog ueber der falschen Seite.

**Lehre:** `stopPropagation()` ist bei einem Bedienelement **innerhalb** eines
`routerLink` nicht optional, und `preventDefault()` ersetzt es nicht. Die
beiden halten verschiedene Dinge auf. Geprueft wird es jetzt daran, dass die
Route nach einem Menueklick unveraendert bleibt; die Gegenprobe ohne
`stopPropagation()` meldet `expected '/notizbuecher/a' to be '/'`.

**Und die allgemeinere Lehre:** Die Meldungen standen in einem gruenen Lauf.
Wer „gruen" liest und die Ausgabe nicht, uebersieht genau diese Sorte Fehler.

## F-41 — Zwei Pruefungen, die nichts mehr pruefen konnten

**Status: beide behoben am 2026-12-29.** Ebenfalls aus Paket 1 (E-35). Zwei
verschiedene Stellen, dieselbe Form von Fehler -- und beide waren gruen.

**Erstens: eine Fokusfalle, die nie zuschnappte.** Der Dialog sammelt seine
fokussierbaren Elemente ein, um Tab im Dialog zu halten. Gefiltert wurde dabei
auf `el.offsetParent !== null`, um Unsichtbares auszusortieren. Ausserhalb
eines echten Browsers macht jsdom aber kein Layout: `offsetParent` ist dort
immer `null`. Die Liste war also **immer leer**, die Falle wirkungslos -- und
weil eine leere Liste keinen Fehler wirft, fiel nichts auf. Sichtbar wurde es
erst, als zwei Tests die Falle tatsaechlich auf die Probe stellten.
Zusaetzlich gilt: Auch im Browser hat ein `position: fixed`-Element kein
`offsetParent`, der Filter war also selbst dort falsch. Er ist ersatzlos weg.

**Zweitens: eine Ueberbreiten-Pruefung, die auf null zurueckfiel.** Der
Browsertest mass, ob auf schmalen Geraeten etwas seitlich hinausragt:

```js
const haupt = document.querySelector('main');
return haupt ? haupt.scrollWidth - haupt.clientWidth : 0;
```

Seit die Notizbuch-Seite kein `<main>` mehr hat, griff der `: 0`-Zweig. Die
Pruefung meldete „keine Ueberbreite", weil sie nichts mehr gefunden hatte.
Jetzt liefert sie `null`, und der Test sichert ausdruecklich zu, dass das
Element gefunden wurde.

**Lehre:** Ein Vorgabewert an der Stelle, an der etwas fehlen koennte, macht
aus einem Fehler eine bestandene Pruefung. Wenn ein Selektor ins Leere greift,
muss der Test **rot** werden, nicht gleichgueltig gruen -- dasselbe Muster wie
bei pytest und `ng test`, wo ein Lauf ohne Tests Exit 0 meldet (F-28, und der
`testMatch`-Hinweis in `CLAUDE.md`). Die Frage lautet nicht „besteht die
Pruefung?", sondern „kann sie ueberhaupt fehlschlagen?".

## F-42 — Ein Klick auf eine gesperrte Schaltflaeche prueft gar nichts

**Status: Test behoben am 2026-12-30, bevor er eingecheckt war.** Gefunden in
einem **neuen** Test aus Paket 2 (E-35), und zwar nur, weil zu jedem neuen Test
eine Gegenprobe gehoert.

**Symptom:** Der Seitenwechsler der Quellenkarte hat eine Grenze: Seite 1 ist
die erste, die letzte ist die letzte. Zwei Tests sicherten das zu, beide gruen.
Dann wurde die Grenze in `blaettern` versuchsweise entfernt -- und **kein Test
fiel um**.

**Ursache:** Die Tests klickten auf die Schaltflaeche, die am Rand `disabled`
ist. Ein Klick auf ein gesperrtes Element erreicht den Handler nicht. Geprueft
war damit, dass das `disabled`-Attribut gesetzt wird; die Grenze dahinter war
nie beteiligt. Beide Zusicherungen waeren auch gruen geblieben, wenn
`blaettern` die Seite auf 0 oder 999 gesetzt haette.

**Warum das mehr ist als ein Testfehler:** Die Seite kommt seit Paket 2 von
aussen in den Betrachter (`model`). Die Sperre in der Oberflaeche ist damit
nicht mehr die einzige Tuer: Wer die Methode aufruft, umgeht sie. Genau diesen
Weg hat der Test nicht abgedeckt.

**Lehre:** Die gesperrte Schaltflaeche und die Grenze dahinter sind **zwei**
Zusicherungen. Die erste prueft man am Attribut, die zweite am Aufruf -- nicht
am Klick. Und allgemeiner: Ein neuer Test ist erst fertig, wenn er einmal rot
war. Die Gegenprobe meldet jetzt `expected 'Seite 0 / 2' to be 'Seite 1 / 2'`.

Dasselbe Muster wie F-41, nur andersherum: Dort fiel eine Pruefung ins Leere,
weil ihr Selektor nichts fand; hier, weil ihr Klick nichts ausloeste.

## F-43 — Der Abgleich mass alles ausser dem Layout

**Status: behoben am 2026-12-30.** Aus Paket 2 (E-35).

**Symptom:** Der Stilabgleich der Notizbuch-Ansicht gegen die Referenz meldete
ueber vier Aufloesungen und 27 Elemente **null Abweichungen**. Die eingeklappte
Karte war trotzdem falsch: Ihre Kopfleiste war 101 Pixel hoch statt 726 -- der
senkrechte Titel klebte oben statt die Leiste zu fuellen.

**Ursache, zweifach.**

Im Code: Die beiden neuen Karten hatten kein `:host { display: contents }`.
Damit war der Wirtskasten das Rasterkind, und die Karte darin bekam nur die
Hoehe ihres Inhalts. `.card.is-collapsed .card__head { height: 100% }` lief
gegen einen Elternteil ohne feste Hoehe und blieb wirkungslos. Dass diese Regel
noetig ist, stand seit Paket 1 im Kopf von `styles.css` -- aufgeschrieben und
trotzdem vergessen.

In der Messung: Der Abgleich verglich bewusst keine Geometrie. Breiten und
Hoehen haengen am Inhalt, und die App zeigt echte Daten, die Referenz
erfundene. Nur ist eine Hoehe, die aus einer **Regel** stammt, keine Frage des
Inhalts. Der Ausschluss war zu grob und machte den Abgleich blind fuer genau
die Art Fehler, fuer die er da ist.

**Gefunden hat es erst der zweite Abgleich** -- der, der Zustaende vergleicht
und dafuer in *beiden* Seiten dieselbe Schaltflaeche drueckt. Die Referenz
bringt ihr eigenes JavaScript mit; der eingeklappte Zustand liess sich deshalb
auf beiden Seiten wirklich herstellen, statt nur behauptet zu werden.

**Lehre:** Wer Geometrie aus einem Stilabgleich ausschliesst, prueft die
Gestaltung und nicht das Layout. Entweder misst man die Masse, die aus Regeln
folgen, mit -- oder man stellt den Zustand auf beiden Seiten her und vergleicht
ihn dort. Hier gilt beides.

**Eine zweite Luecke derselben Messung** fiel im Bild auf, nicht in den Zahlen:
Die Belegziffer ist eine Schaltflaeche, in der Referenz ein `<span>`. Der
Browser gab ihr einen zwei Pixel breiten schwarzen Rahmen, den niemand
zurueckgesetzt hatte -- `styles.css` tut es fuer `.cite` und `.src-tab`, fuer
`.fn` nicht, weil die Referenz dort nie eine Schaltflaeche hat. Die Messung sah
es nicht, weil `border-*` nicht in der Eigenschaftsliste stand. Sie steht
jetzt drin.

## F-44 — Escape traf zwei Schichten auf einmal

**Status: behoben am 2026-12-30.** Aus Paket 3 (E-35).

**Symptom, zweimal derselbe Tastendruck.** Im Dialog „Quellen verwalten“ oeffnet
das ⋯ ein Menue. Escape schloss nicht das Menue, sondern Menue **und** Dialog --
der Nutzer wollte eine Zeile zurueck und stand wieder in der Karte. Und als der
Dialog „Umbenennen“ ueber dem Verwalten-Dialog lag, raeumte ein Escape **beide**
ab, obwohl nur der obere gemeint war.

**Ursache.** `Dialog` horchte auf `keydown.escape` am Dokument und meldete
`schliessen`, ohne sich anzusehen, was sonst noch offen ist. Jede Instanz hoerte
dieselbe Taste, also reagierten alle. Das Menue wiederum horcht selbst, und beide
Zuhoerer feuerten beim selben Ereignis.

**Behebung.** Ein Stapel auf Modulebene: Jeder Dialog traegt sich im
Konstruktor ein und in `ngOnDestroy` wieder aus; auf Escape reagiert nur der
oberste. Steht in ihm ein offenes `.menu`, gibt er die Taste ab -- das Menue
schliesst sich, der Dialog bleibt.

**Gefunden hat es der Abgleich, nicht die Tests.** Beides sind Zustaende, die
nur entstehen, wenn man die Oberflaeche wirklich bedient: zwei Dialoge
uebereinander, ein Menue darin. Die Unit-Tests pruefen Dialoge einzeln, und
einzeln war jeder richtig.

**Lehre:** Wer am Dokument horcht, hoert auch das, was einem anderen gilt. Ein
Modal braucht eine Antwort auf die Frage „bin ich ueberhaupt dran?“ -- sonst ist
jede weitere Schicht ein Fehler, den erst der Nutzer bemerkt. Beide Faelle haben
jetzt einen Test und eine bestaetigte Gegenprobe.

## F-45 — Eine Gegenprobe, die nichts unterschied

**Status: behoben am 2026-12-30.** Aus Paket 3 (E-35).

**Symptom:** Uploads laufen nacheinander, nicht parallel -- das Backend liest
jede Datei ganz in den Speicher. Dafuer hat `Uploads` eine Sperre
(`sendetGerade`). Zur Gegenprobe wurde sie entfernt. **Die Tests blieben
gruen.**

**Ursache.** Meine drei „nacheinander“-Tests gaben dem Dienst eine Liste und
sahen nach, dass die Dateien in der richtigen Reihenfolge ankommen. Die
Reihenfolge kam aber gar nicht von der Sperre, sondern davon, dass `weiter()`
sich nach jedem fertigen Upload selbst erneut aufruft. Die Sperre schuetzt einen
anderen Fall: einen **zweiten Anstoss von aussen**, waehrend schon gesendet
wird. Genau den hatte kein Test.

**Behebung.** Zwei Tests, die unterscheiden: ein zweites `annehmen` waehrend ein
Upload laeuft, und ein `erneut` mitten im Lauf. Danach wurde die Gegenprobe rot.

**Lehre:** Eine Gegenprobe prueft nicht den Code, sondern die Tests. Bleibt sie
gruen, ist nicht der Code in Ordnung, sondern die Zusicherung leer. Und sie muss
den Fall treffen, den die entfernte Zeile wirklich abdeckt -- eine Sperre gegen
Gleichzeitigkeit zeigt sich nur dort, wo zwei Anstoesse zusammenkommen.

**Zweiter Fall derselben Art, im selben Paket.** Ein Lauf meldete „225 passed“
und daneben „1 error“: eine unbehandelte Abweisung aus
`upload-weg.spec.ts`. Das Testdoppel bekam ihre Antwort als
`Promise.reject(...)` **zugewiesen** -- die Abweisung entstand also lange bevor
der Test sie abwartete, und Node sah sie als unbehandelt. Vitest sagt dazu
woertlich, der Lauf koenne falsch gruen sein. Das Doppel liefert seine Antwort
jetzt als Erzeuger, nicht als fertige Zusage. Wer nur auf die Zahl vor „passed“
sieht, uebersieht diese Zeile.

## F-46 — Zehn gemeldete Abweichungen, von denen keine eine war

**Status: behoben am 2026-12-30.** Aus Paket 3 (E-35).

**Symptom:** Der Stilabgleich von Paket 3 gegen `zustaende.html` meldete im
ersten Lauf zehn Abweichungen. Keine davon lag am Produkt. Jede einzelne war
ein Fehler der Messung -- und zwar fuenf verschiedene:

1. **Verschiedene Zustaende.** Der Leerzustand „wird verarbeitet“ war „in der
   App nicht gefunden“, weil im Betrachter eine *bereite* Quelle stand und
   folglich ein PDF -- den Zustand gab es dort nicht. Ebenso verglich die
   Upload-Zeile eine fertige gegen eine abbrechbare, und der Knopf „Erneut
   verarbeiten“ fehlte, weil die einzige gescheiterte Quelle einen dauerhaften
   Fehler hatte und deshalb richtigerweise keinen bekam.
2. **Ein Rest aus dem vorigen Lauf.** Der zweite Durchgang lud dieselbe Datei
   noch einmal hoch, bekam eine Dublettenmeldung und mass den Fehlerzustand
   statt des Fortschritts -- rote Schrift, kein Balken, fuenf Meldungen auf
   einmal.
3. **Ein Zustand, der sich nicht hielt.** „Wird verarbeitet“ liess sich nicht
   einmal setzen und dann vergleichen: Der Waechter im Backend stempelt eine
   stehengebliebene Verarbeitung auf `ingestion_interrupted` um. Der Abgleich
   setzt ihn jetzt unmittelbar vor dem Lauf.
4. **Ein Selektor, der etwas anderes traf.** `.input` war nicht das Namensfeld
   im Dialog, sondern das Frageeingabefeld der Chatkarte dahinter. Gemessen
   wurde der Unterschied zwischen fokussiert und nicht fokussiert.
5. **Eine Geometrie, die sich dreht.** Der Spinner mass 28 Pixel gegen 34 --
   dasselbe Element. `getBoundingClientRect` liefert das achsenparallele
   umschliessende Rechteck, und das waechst mit dem Drehwinkel bis auf das
   1,41-Fache. Gemessen wird jetzt `offsetHeight`.

**Die einzige echte Abweichung fand sich erst danach:** `.src-list` hatte in der
App einen eigenen `margin-top`, die Referenz gibt der Liste gar keinen Abstand,
sondern stellt sie in einen Rahmen mit `padding: 4px 20px 8px`. Jetzt tut es die
App genauso -- die geteilte Klasse bleibt damit woertlich die der Referenz.

**Lehre:** Ein Abgleich, der viel meldet, ist erst einmal ein Verdacht gegen den
Abgleich. Bevor eine Zeile Produktionscode faellt, gehoert jede Meldung
auseinandergenommen: Steht links und rechts derselbe Zustand? Trifft der
Selektor, was er soll? Haelt der Zustand bis zur Messung? Und misst die
Eigenschaft ueberhaupt etwas, das vom Layout kommt? Die Messliste aus F-43 ist
richtig -- sie kostet nur jedes Mal diese Arbeit. Was auf beiden Seiten
bauartbedingt nicht gleich sein *kann*, steht jetzt mit Begruendung und
gemessener Zahl im Skript; stillschweigend ausgeschlossen wird nichts.

**Nachtrag, am selben Tag.** Noch eine Falle derselben Messung: Die vier
Referenzseiten **betten eine eigene Kopie von `styles.css` ein** statt sie zu
verknuepfen -- ihr Kopf sagt das („Fuer die Vorschau ist styles.css hier
eingebettet"). Kommt in `design-reference/styles.css` ein Abschnitt dazu, haben
die Seiten ihn also nicht, und ein Abgleich gegen sie misst die alte Fassung.
Aufgefallen ist es am Abschnitt „Scrollbars": `document.styleSheets` lieferte
genau ein Blatt mit `href: null`. Wer einen neuen Abschnitt gegen die Referenz
prueft, laedt `styles.css` dort nach -- oder vergleicht gegen eine Seite, deren
Kopie nachgezogen wurde.

## F-47 — Ein freundlicheres Double als die Wirklichkeit

**Status: behoben am 2026-12-30.** Aus Paket 4 (E-35).

**Symptom:** Auf der neuen Anmeldeseite stand nach einem Fehlversuch

> **Anmeldung fehlgeschlagen.**
> Anmeldung fehlgeschlagen. E-Mail oder Passwort stimmt nicht.

Die Ueberschrift zweimal, einmal fett und einmal im Fliesstext. Elf Unit-Tests
zur Anmeldeseite waren gruen, darunter einer, der ausdruecklich das Banner
prueft.

**Ursache, zwei Haelften.** Die erste: `Auth.anmelden` wirft seit E-17 die
Meldung `"Anmeldung fehlgeschlagen. E-Mail oder Passwort stimmt nicht."` --
Ueberschrift und Grund in einem Satz, weil die alte Oberflaeche nur eine Zeile
hatte. Das neue Banner der Referenz hat zwei Felder, `titel` und `text`; die
Seite setzte den Titel fest und reichte die ganze Dienstmeldung als Text durch.

Die zweite Haelfte ist die interessante: Das `AuthDouble` im Test warf
`new Error('E-Mail oder Passwort stimmt nicht.')` -- den Text, den ich beim
Schreiben des Tests fuer richtig *hielt*, nicht den, den der Dienst wirklich
wirft. Der Test prueft `toContain` auf beide Teile und war damit gruen, waehrend
die Anwendung die Ueberschrift doppelt zeigte. Das Double war freundlicher als
die Wirklichkeit.

**Warum der Stilabgleich es zuerst verdeckte.** Der erste Lauf des Abgleichs
meldete null Abweichungen am Banner. Dabei lief das Backend auf Port 8001,
waehrend der Entwicklungsserver `/api` auf 8000 weiterleitet -- die Anmeldung
scheiterte also an der Verbindung und zeigte eine *andere*, kuerzere Meldung,
die zufaellig genauso hoch umbrach wie die der Referenz. Erst mit laufendem
Backend standen dort 89 statt 68 Pixel.

**Behebung.** Die Meldung heisst jetzt `ANMELDUNG_FEHLGESCHLAGEN` und steht
exportiert in `auth.ts` -- nur der Grund, ohne Ueberschrift. Der Test benutzt
dieselbe Konstante statt eines ausgedachten Texts und grenzt nach oben ab:
jeder der beiden Saetze **genau einmal** im Banner. In `auth.spec.ts` kommt
dazu, dass die Dienstmeldung die Ueberschrift *nicht* enthaelt. Gegenprobe: Mit
dem alten Text faellt beides (zwei Tests rot), mit dem neuen ist es gruen.

**Lehre:** Ein Double, dessen Werte man sich beim Testschreiben ausdenkt, prueft
die eigene Vorstellung. Wo der Wortlaut selbst die Zusicherung ist, gehoert er
in eine Konstante, die Produktionscode und Test teilen -- sonst beschreibt der
Test eine Anwendung, die es nicht gibt. Das ist F-09 noch einmal, von der
anderen Seite: dort log das Double ueber sein Verhalten, hier ueber seine Daten.
Und: `toContain` grenzt nur nach unten ab. „Der Satz steht da" ist auch erfuellt,
wenn er zweimal dasteht.

## F-48 — Dieselben Tests, mal gruen, mal acht rot

**Status: behoben am 2026-12-30.** Aus Paket 4 (E-35).

**Symptom:** Nach den neuen Unit-Tests zur Anmeldeseite schlug etwa jeder
dritte Lauf von `ng test` fehl -- immer dieselben acht Faelle, immer in
`auth.spec.ts`, immer mit der Beschwerde, der Supabase-Client sei nicht das
erwartete Double. Nichts am Code dazwischen hatte sich geaendert.

**Ursache:** `@angular/build:unit-test` setzt die Option `isolate`
**standardmaessig auf `false`**. Alle Testdateien eines Arbeiters teilen sich
dann eine Modulregistrierung. `auth.spec.ts` ersetzt `@supabase/supabase-js`
per `vi.mock`; `anmeldung.spec.ts` zieht ueber die echte `Auth` dasselbe Modul
herein, ohne es zu ersetzen. Wer zuerst laed, gewinnt -- und die Reihenfolge
haengt daran, welcher Arbeiter wann fertig wird. Gefunden durch Hin- und
Herschieben der drei neuen Dateien: ohne sie zwanzig gruene Laeufe, mit ihnen
die Schwankung.

**Behebung:** `"isolate": true` in `angular.json`. Der Lauf dauert dadurch
6,6 statt 4,0 Sekunden; ueber acht Laeufe hintereinander blieb er stabil bei
265 gruenen Tests.

**Lehre:** Ein Lauf, der *manchmal* gruen ist, ist rot. Und die Voreinstellung
eines Werkzeugs ist eine Entscheidung, auch wenn niemand sie getroffen hat:
`isolate: false` ist schnell, solange keine Datei globale Module ersetzt --
sobald eine es tut, haengt das Ergebnis an der Laufreihenfolge. Der Hinweis
steht jetzt in `CLAUDE.md`, damit die naechste Schwankung nicht wieder bei
null anfaengt.

## F-49 — Eine Gegenprobe, die sich selbst aufhob

**Status: behoben am 2026-12-30.** Beim Nachruesten der Tests zu Paket 4.

**Symptom:** Zwei frisch geschriebene Tests zur Wischgeste waren gruen -- und
blieben gruen, als ich zur Gegenprobe erst die Begrenzung auf Griff und Kopf
und dann die Schwelle von 40 Pixeln aus dem Produktionscode nahm. Zwei
Zusicherungen, die sich mit abgeschaltetem Schutz genauso verhielten wie mit.

**Ursache:** Beide Tests wischten **hin und zurueck** und sahen erst danach
nach:

```ts
wischen(fixture, '.sheet__head', 400, 361);   // 39 Pixel nach oben
wischen(fixture, '.sheet__head', 400, 439);   // 39 Pixel nach unten
expect(blase(fixture)).toMatchObject({ offen: true, voll: false });
```

Mit abgeschalteter Schwelle vergroesserte der erste Wisch die Blase und der
zweite verkleinerte sie wieder. Unterm Strich stand derselbe Zustand da wie
ohne jede Wirkung. Der Test prueft also nicht „nichts ist passiert", sondern
„am Ende ist es wieder wie vorher" -- und das ist etwas ganz anderes.

Dass die Gegenprobe gruen blieb, habe ich zunaechst der Ersetzung angelastet
und nach einem Tippfehler im Muster gesucht. Erst eine absichtlich falsche
Erwartung (`offen: 'ZEIGMIR'`) zeigte im Diff, dass der Zustand wirklich
unveraendert war -- die Ersetzung hatte gegriffen, der Test war blind.

**Behebung:** Nach **jedem** Schritt nachsehen, mit einer Meldung, die sagt,
welcher Schritt gemeint ist. Dann faellt der erste Wisch sofort auf.

**Lehre:** F-45 sagt, eine Gegenprobe muss etwas unterscheiden. Hier kommt die
Ergaenzung dazu: Zwei gegenlaeufige Schritte in einer Pruefung heben einander
auf. Wo eine Zusicherung lautet „das bewegt nichts", gehoert hinter jede
einzelne Bewegung eine Erhebung -- nicht eine am Schluss. Und wenn eine
Gegenprobe wider Erwarten gruen bleibt, ist die erste Frage nicht „hat meine
Aenderung gegriffen?", sondern „was sieht der Test ueberhaupt?". Eine
absichtlich falsche Erwartung beantwortet das in einem Lauf.

**Zwei weitere Luecken derselben Art**, gefunden beim Nachruesten und hier
vermerkt, damit die naechste Pruefrunde sie nicht fuer neu haelt:

- Ein Test am breiten Fenster („ein Wisch bewegt dort gar nichts") liess sich
  **gar nicht** zum Scheitern bringen: Die Klasse `is-full` haengt ohnehin an
  `alsSheet() && voll()`, die Sperre in `wischStart` ist Guertel zum
  Hosentraeger. Ein Test, der nichts unterscheiden *kann*, ist geloescht
  statt geschrieben worden.
- „Eine leere Frage wird nicht gestellt" wird an **zwei** Stellen verhindert
  (`kannFragen()` in der Chatkarte und `!inhalt` in der Ansicht). Die
  Gegenprobe faellt erst, wenn beide fallen. Das ist in Ordnung -- aber es
  gehoert gemessen und nicht vermutet, sonst haelt man eine doppelte
  Absicherung fuer einen blinden Test.

---

## F-50 — Eine Komponente, deren Leben an einer CSS-Regel haengt, die es nicht gab

**Status: behoben am 2026-12-30.** Beim ersten Browserlauf nach den drei
Toast-Paketen von E-35.

**Symptom:** 333 Unit-Tests gruen, `tsc` sauber, Prettier sauber -- und der
erste Browserlauf meldete vier Fehlschlaege, alle als Zeitueberschreitung,
drei davon auf dem schmalen Geraet. Die Laufzeit stieg von 50 Sekunden auf
2,4 Minuten. Im Seitenabzug stand der Dialog „PDFs hinzufuegen" offen, und
unten lag ein Toast „Notizbuch angelegt" -- nach 30 Sekunden, obwohl er nach
vier gehen sollte. Playwright wartete auf die Taste „Fertig", die darunter
lag.

**Ursache:** Abschnitt 7 des Referenzblattes war nie ins Produkt gewandert.
Die Komponente war 1:1 nach der Referenz gebaut -- Markup, Klassennamen,
Testkennungen --, aber `frontend/src/styles.css` hatte noch die alten
Toast-Regeln von der geloeschten Hinweisleiste. Gezaehlt: `.toast__timer`
null statt drei Vorkommen, `toast--success` null statt eins, `--toast-offset`
null statt zwei, und alle Animationen fehlten.

Entscheidend war `.toast__timer > i`:

```css
animation: toast-timer var(--toast-duration, 4s) linear forwards;
```

Daran haengt `(animationend)`, und daran haengt das Schliessen. Ohne die Regel
feuert nie ein `animationend` -- **kein Toast ging je von allein weg**. Sie
stapelten sich und legten sich ueber die Bedienelemente darunter.

Warum kein Test das sah: Die Unit-Tests laufen in jsdom, und jsdom kennt weder
Stilblaetter noch Animationen. Sie taeuschen das Ereignis vor
(`i.dispatchEvent(new Event('animationend'))`) und pruefen damit den Handler,
nicht die Kopplung. Der Handler war in Ordnung. Fehlte das, was ihn aufruft.

**Behebung:** Beide Abschnitte woertlich uebernommen -- „Toast" und „Toast ·
klein" --, dazu die vier Zeilen fuer reduzierte Bewegung, und die zwei alten
Zeilen aus der Mobilabfrage entfernt. Danach 21 von 21 gruen, Laufzeit wieder
55 Sekunden.

**Lehre, und sie ist die teurere von zweien:**

1. **Wo der Lebenszyklus einer Komponente an einer CSS-Regel haengt, ist sie
   ohne Browserlauf nicht geprueft.** Ein vorgetaeuschtes `animationend` ist
   eine Annahme ueber das Blatt, kein Beleg. Die Browserpruefung dazu steht
   jetzt in `notizbuch.spec.ts` („ein PDF ohne Text sagt, woran es lag") und
   wartet darauf, dass der Toast **von allein** geht -- nimmt man die
   Animationszeile weg, ist sie rot.
2. **Beim Uebernehmen einer Referenz ist das Blatt so sehr Teil der Lieferung
   wie das Markup.** Drei Pakete lang habe ich Klassennamen gesetzt, die es
   nirgends gab. Ein Abzaehlen der Klassen gegen die Referenz -- zwoelf
   Namen, zwei Spalten -- haette das in einer Minute gezeigt.

Verwandt mit F-03 (ein ungezeichnetes Canvas misst als tiefschwarz): In beiden
Faellen meldete die Pruefung Erfolg, weil sie an der Stelle, wo nichts war,
gar nicht hinsah.

## F-51 — Drei PDFs auf einmal, zwei davon verloren

**Status: behoben am 2026-12-30.** Beobachtet von Christoph mit den
Geschaeftsberichten der Deutschen Bahn.

**Symptom:** Mehrere grosse PDFs zugleich hochgeladen, und ein Teil endet auf
„fehlgeschlagen". Einzeln laeuft jedes davon durch. Nachgestellt mit drei
Berichten (312, 318, 355 Seiten) und echtem Anbieter: zwei von drei verloren,
nach drei Minuten, mit `embedding_failed`.

**Ursache:** Das Hochladen laeuft nacheinander, das Einlesen lief es nicht. Die
Antwort auf den Upload geht raus, bevor das Einlesen beginnt, also schickt der
Browser sofort die naechste Datei, und nichts begrenzte, wie viele
Einlesevorgaenge daraus wurden. Die drei Berichte haben zusammen 1,55 Mio.
Token, das Limit des Einbettungsmodells liegt bei 1,0 Mio. je Minute. OpenAI
antwortete mit 429 und „try again in 493ms". Das SDK versuchte es dreimal, dann
war das Dokument samt der Extraktion verloren.

**Behebung, vier Teile, und keiner davon reicht allein:**

1. Hoechstens `INGESTION_CONCURRENCY` Dokumente zugleich, Vorgabe eins
   (`app/rag/einlesegrenze.py`). Gewartet wird in der Ereignisschleife: Ein
   Semaphor in den Threads haette bei vierzig Dateien die ganze API angehalten.
2. Der Waechter fuer abgebrochene Quellen laesst in Ruhe, was dieser Prozess in
   Arbeit hat. Sonst waere eine Quelle nach zehn Minuten *Warten*
   „abgebrochen".
3. Die Oberflaeche zaehlt das Warten nicht als Stillstand. Sonst haette sie nach
   90 Sekunden „Die Verarbeitung scheint zu stehen" gemeldet -- der dritte
   Bericht wartete im Nachweis rund 165.
4. Der Einbettungsaufruf wiederholt sechsmal statt zweimal und hat ein
   Zeitlimit. Vorher hatte er gar keins, und ein haengender Aufruf hielte jetzt
   alle folgenden Dokumente auf.

**Nachweis:** Derselbe Lauf noch einmal, dieselben Dateien, echter Anbieter:
drei von drei `ready` nach 236 Sekunden, alle Textstellen vollstaendig, kein
429.

**Lehre:**

1. **Die plausible Ursache war die falsche.** Aus dem Code gelesen sah es nach
   Speicher aus, und die Messungen aus E-30 und E-31 schienen das zu stuetzen.
   Erst der nachgestellte Lauf zeigte das Token-Kontingent.
2. **Die Testdatenbank ist kein Betriebsprotokoll.** 487 Quellen mit
   `ingestion_interrupted` sahen aus wie der gesuchte Beleg. Alle stammten aus
   Tests, die genau diesen Zustand von Hand herstellen.
3. **Eine Warteschlange aendert die Bedeutung von „nichts bewegt sich".** Zwei
   Stellen schlossen aus Stille auf Abbruch, eine im Backend, eine im Frontend.
   Wer Warten einfuehrt, muss alle suchen, die Stille deuten.

## F-52 — Zwei Spalten, ineinander gelesen

**Status: behoben am 2026-12-31**, fuer neu eingelesene Dokumente. Gemeldet von
Christoph: Die Markierung lief quer ueber beide Spalten eines
Geschaeftsberichts.

**Symptom:** Der Beleg stand in der linken Spalte, markiert waren ganze Zeilen
ueber die volle Seitenbreite. Es sah nach einem Fehler beim Zeichnen aus.

**Ursache:** Die Markierung war richtig, der Text darunter war es nicht.
`extract_words()` fasst zusammen, was auf einer Hoehe steht, und auf einer
zweispaltigen Seite sind das zwei verschiedene Saetze. Im Index stand „Das Port-
Bildungsmarkt. DB Training bietet", und genau das bekam auch das Modell.

**Warum gefaehrlich:** Alle Zusicherungen hielten. Jedes Wort lag an seinem
Offset, jedes Rechteck umschloss die Woerter seines Chunks, kein Zeichen fehlte.
Alle Fixtures waren einspaltig. AP-M3 hatte die Verschraenkung bereits als
Ursache falscher Antworten benannt; sichtbar wurde sie erst in der Oberflaeche.

**Behebung:** `app/pdf/spalten.py` sucht einen Streifen, der ueber mehrere Zeilen
frei bleibt, und liest links davon vor rechts davon. Im Zweifel wird nicht
geteilt, denn zwischen Beschriftung und Zahlen einer Tabelle liegt derselbe
Streifen.

**Nachweis**, gemessen an drei Geschaeftsberichten mit 985 Seiten. Das Mass kennt
die Spaltenerkennung nicht: Ergibt ein am Zeilenende getrenntes Wort zusammen mit
dem naechsten Wort im Text eines, das im selben Dokument vorkommt?

| | vorher | nachher |
|---|---|---|
| GB2025 | 11 % | 63 % |
| IB2023 | 11 % | 60 % |
| IB2024 | 10 % | 60 % |

100 % sind nicht erreichbar, weil nicht jedes getrennte Wort anderswo ungetrennt
steht. Die Kennzahlentabelle auf GB2025 S. 30, an der ein blinder Schnitt in
AP-M3 scheiterte, ist unveraendert.

**Grenzen:**

- Bereits eingelesene Dokumente behalten den alten Text. Sie muessen entfernt und
  neu hochgeladen werden; Belege in alten Unterhaltungen bleiben, wie sie waren.
- Auf 39 der 985 Seiten stehen zusammen 97 Zahlenzeilen ohne ihren frueheren
  Nachbartext (Stand nach dem Nachtrag unten). Angesehen sind die neun Seiten mit
  mindestens drei davon: Sechs sind Diagramme oder Summenzeilen und in Ordnung,
  auf IB2023 S. 107 und GB2025 S. 216 fehlt Zahlen weiterhin ihre Beschriftung,
  GB2025 S. 274 ist ein mehrzeiliger Tabellenkopf.
- Tabellen, deren Zellen selbst aus umbrochenem Text bestehen, werden wie Spalten
  gelesen. Vorher lagen ihre Zellen zeilenweise ineinander.
- Bei einer von zehn Fragen aus AP-M3 findet die Suche den Wert seitdem
  schlechter (F-07, Rang 4 auf 122). Insgesamt sind sechs statt drei richtig
  beantwortet, siehe `docs/messungen/ap-m3-nach-spaltentrennung.md`.

**Nachtrag vom 2026-12-31: Die Trennung zerriss selbst Tabellen.** Aufgefallen
beim Vergleich einer Markierung auf GB2025 S. 62. „Umsatz bereinigt in Mrd. EUR
26,2" stand getrennt von „>27 >27 27,0". Die Regel, die Tabellenzeilen
zusammenhaelt, kannte als Zahl nur Ziffern mit `+`, `-`, `–` oder `~` davor. Die
Berichte schreiben auch `>27`, `‒224` mit Ziffernstrich, `63‒67` und `12/2023`.
Jetzt zaehlen diese Schreibweisen mit. Die abgerissenen Zahlenzeilen gingen von
167 auf 97 zurueck, die Spaltentrennung bleibt gleich gut (nach einem
nachgebauten Mass wie oben 73,7, 70,2 und 70,0 %, vorher wie nachher). Der Preis:
Auf wenigen Seiten haengt eine Diagrammzeile wieder am Satz daneben, etwa auf
IB2023 S. 121. AP-M3 ist danach wiederholt: weiterhin sechs von zehn richtig,
siehe `docs/messungen/ap-m3-nach-tabellenkorrektur.md`.

**Lehre:**

1. **Eine Markierung ist auch eine Anzeige fuer den Text darunter.** Wo sie
   seltsam aussieht, zuerst den Chunk lesen und nicht das Rechteck.
2. **Eine gruene Fixture sagt nur etwas ueber ihre eigenen Masse.** Die Tabelle
   neben Fliesstext war mit acht Zeilen gruen. Mit fuenf lief der Schnitt mitten
   durch sie hindurch, zwischen den beiden Zahlenspalten. Aufgefallen ist es nur,
   weil eine Mutationsprobe dazu zwang, die Fixture noch einmal anzufassen.
3. **Eine Grenze, die „einzeln geprueft sind sie nicht" lautet, ist eine offene
   Aufgabe.** Die zerrissenen Tabellen standen von Anfang an in dieser Zahl.

---

## F-53 — Ein Programm von 2024, belegt auf 2025 datiert

**Status: behoben am 2026-12-31.** Beobachtet von Christoph beim Testen im Chat.

**Symptom:** Auf die Frage nach Foerderprogrammen fuer Fuehrungskraefte schrieb die
Anwendung „Volles Funktionieren" dem Jahr 2025 zu. Das Programm steht nur im Bericht
2024. Beide Belege waren gueltig und fuehrten an die richtige Stelle. Kein
Einzelfall: 11 von 30 Wiederholungen.

**Ursache:** Das Modell bekam acht nummerierte Textstellen ohne Herkunft. Stelle 1
nennt ein Programm fuer 2025, Stelle 5 ein anderes unter der Ueberschrift „Was haben
wir 2024 bereits erreicht?". Das Jahr stand also da, das Modell uebertrug trotzdem das
aus Stelle 1. Dass die beiden aus verschiedenen Berichten stammen, stand nirgends.

**Behebung:** Vor jeder Textstelle stehen Dateiname und Seite, dazu eine Regel gegen
das Zusammenfuehren (E-40). Danach 0 von 60. Dass die Antwort das Programm von 2024 oft
gar nicht nennt, ist damit nicht behoben.

**Lehre:**

1. **Ein gueltiger Beleg schuetzt nicht vor einer falschen Verknuepfung.** Beide
   Stellen stimmten, falsch war der Satz, der sie verband.
2. **Auch zehn Wiederholungen koennen taeuschen.** F-01 fiel im ersten Lauf von
   sieben auf zwei falsche Antworten je zehn, die Wiederholung mit demselben Prompt
   ergab zwoelf von zwanzig. Einen Gewinn vor dem Einbau noch einmal messen.

---

## F-54 — Hochladen in ein Notizbuch, das es nicht mehr gibt

**Status: behoben am 2026-12-31.** Aufgefallen im Log, als Christoph in einem Tab
hochlud, der noch auf einem geloeschten Notizbuch stand.

**Symptom:** Sechs Uploads hintereinander, alle mit 404 abgewiesen. Die Seite zeigte
oben „Nicht gefunden." und darunter die vollstaendige Ansicht: Chat, Quellen, Upload.
Jede Datei scheiterte fuer sich, mit demselben Satz.

**Ursache:** Jeder Ladefehler landete im selben Banner, und unter einem Banner bleibt
die Ansicht stehen. Bei einem ueberlasteten Server ist das richtig, denn gleich geht es
weiter. Ein fehlendes Notizbuch kommt nicht wieder. Die Warteschlange kannte den
Unterschied ebenso wenig und schickte nach dem ersten 404 die naechste Datei los.

**Behebung:** `not_found` ist ein eigener Zustand. Statt der Ansicht steht dort ein
Hinweis mit dem Weg zur Uebersicht, beim Laden, beim Hochladen und beim Fragen. Die
Warteschlange hoert nach dem ersten 404 auf, auch wenn er von einer Frage kommt: Mit
dem Dialog verschwinden die Knoepfe zum Abbrechen, wartende Dateien waeren sonst nicht
mehr aufzuhalten (gefunden im Review). Der Hinweis sagt nur „Vielleicht wurde es
geloescht": Fremde Notizbuecher meldet das Backend mit Absicht genauso.

**Lehre:** Ein Fehler, der vorbeigeht, und einer, der bleibt, brauchen verschiedene
Oberflaechen. Die Frage ist nicht, ob eine Meldung erscheint, sondern was daneben noch
bedienbar ist.

---

## F-55 — Ein Lebenslauf, von dem drei Achtel ankamen

**Status: behoben am 2026-12-31.** Gemeldet von Christoph mit zwei Fragen: Warum
haengt ein Beleg an „Das geht aus der Textstelle nicht hervor"? Und warum rechnet das
Modell die Berufsjahre nicht zusammen?

**Symptom:** Beides sah nach einer Schwaeche des Modells aus.

**Ursache:** Dreimal die Anwendung.

1. **Suche:** Die Mindestaehnlichkeit von 0,25 filterte einzelne Stellen. Von acht
   kamen drei an. Zwei Jahre Festanstellung lagen mit 0,238 darunter, waehrend fuenf
   Plaetze frei blieben. Der Antwort war das nicht anzusehen.
2. **Prompt:** „Steht die Antwort nicht in den Textstellen, sage genau das" liest sich
   als Verbot zu rechnen. Das heutige Datum fehlte, „seit Maerz 2026" war damit keine
   Dauer.
3. **Zitatvertrag:** Antworten ohne Beleg werden verworfen. Eine Verweigerung kam also
   nur im Wortlaut durch, wenn sie einen Beleg trug, der nichts belegt.

**Behebung:** Die Schwelle entscheidet nur noch, ob geantwortet wird; freie Plaetze
werden aufgefuellt. Rechnen ist erlaubt, bei Betraegen nur innerhalb eines Dokuments.
Verweigert wird mit einem Signalwort, den Text setzt die Anwendung (E-41). Messung:
`docs/messungen/f55-suche-rechnen-verweigern.md`.

**Lehre:**

1. **Bevor das Modell schuld ist, nachsehen, was es zu lesen bekam.** Mit einer
   Aenderung am Prompt allein haette es gerechnet, ohne die Festanstellung zu kennen.
2. **Wer dem Modell etwas erlaubt, muss messen, wo es das nicht tun soll.** Die erste
   Fassung loeste den gemeldeten Fall und erfand nebenbei einen Umsatzrueckgang von 18
   Mrd. €, mit gueltigen Belegen. Keine der AP-M3-Fragen haette das gezeigt.
3. **Eine Pruefung, deren Gegenstand fehlt, besteht immer.** Die Wiederholung von F-53
   war zunaechst fehlerfrei, weil ohne den Gespraechsverlauf die kritische Stelle gar
   nicht im Kontext lag. Dieselbe Familie wie F-20 und F-28.

---

## F-56 — Ein Menue, von dem ein halber Eintrag zu sehen war

**Status: behoben am 2026-12-31.** Gefunden von Christoph in der Abnahme von Hand
(QA-04).

**Symptom:** Ab drei Notizbuechern war das Drei-Punkte-Menue auf der Karte unten
abgeschnitten, am Telefon schon beim ersten. „Umbenennen" war halb zu sehen,
„Notizbuch loeschen" gar nicht. In „Quellen verwalten" fehlte ebenso „Aus Notizbuch
entfernen". Mit der Tastatur schloss Enter das Menue, statt den Eintrag zu waehlen.

**Ursache:**

1. `.card` und `.dialog` haben `overflow: hidden`, und das Menue lag darin. Mit ein
   oder zwei Notizbuechern fiel es nicht auf: Die Kachel „+ Neues Notizbuch" steht dann
   in derselben Zeile und streckt die Karten auf 220 Pixel.
2. Der Fokus wurde in einem `queueMicrotask` gesetzt, bevor die Eintraege im Dokument
   standen. Er blieb auf dem Ausloeser.

**Behebung:** Das Menue liegt als `popover` in der obersten Ebene des Browsers, richtet
sich an seinem Knopf aus und geht nach oben auf, wenn darunter kein Platz ist. Den
Fokus setzt es nach dem Rendern.

**Lehre:**

1. **Playwright bedient, was ein Mensch nicht erreicht.** Die Tests in
   `notizbuch.spec.ts` loeschen ihr Notizbuch ueber genau dieses Menue, auch auf
   schmalen Geraeten, und waren gruen: `click()` rollt den Eintrag vorher ins Bild,
   selbst in einem Behaelter, der sich von Hand nicht rollen laesst. Ob etwas zu sehen
   ist, sagt `elementFromPoint`, nicht ein gelungener Klick.
2. **`detectChanges()` im Unit-Test kann einen Zeitfehler verdecken.** Der Test zum
   Fokus rendert selbst, gleich nach dem Klick. In der Anwendung kommt das Rendern
   spaeter.

## F-57 — Der Upload-Dialog lag hinter dem Dialog, der ihn oeffnet

**Status: behoben am 2026-12-31.** Gefunden von Christoph in der Abnahme von Hand.

**Symptom:** „PDFs hinzufuegen" in „Quellen verwalten" tat scheinbar nichts. Der
Upload-Dialog war offen, lag aber verdeckt hinter der Liste.

**Ursache:** Alle Dialoge haben denselben `z-index`. Dann entscheidet die Reihenfolge
in der Vorlage, nicht die des Oeffnens, und der Upload-Dialog stand vor „Quellen
verwalten".

**Behebung:** Er steht jetzt dahinter. Der Test fragt den Browser, was in der Mitte des
Dialogs obenauf liegt; `toBeVisible()` war auch mit dem Fehler erfuellt.

**Lehre:** Wer aus einem Dialog einen zweiten oeffnet, stellt ihn in der Vorlage hinter
den ersten.

## F-58 — Sternchen statt Fettschrift

**Status: behoben am 2026-12-31.** Gefunden von Christoph in der Abnahme von Hand.

**Symptom:** Eine Antwort begann mit `**2023:**`, und was im Verlauf ein eigener Absatz
war, lief in derselben Zeile weiter.

**Ursache:** Das Modell gliedert laengere Antworten mit Markdown. Der Chat setzte den
Text unveraendert in einen einzigen Absatz.

**Behebung:** `wortmeldung.ts` gliedert die Antwort in Absaetze, Listen, Fettschrift und
Ueberschriften. Alles andere bleibt als Text stehen, HTML entsteht dabei nie. Den Prompt
haben wir nicht angefasst: Die Gliederung hilft beim Lesen, und jede Aenderung dort
braucht eine neue Messung.

**Lehre:** Das Chatmodell-Double antwortet immer in einem schlichten Satz. Wie eine
echte Antwort aussieht, zeigt kein Lauf damit.

## F-59 — Ein totes Backend, das trotzdem antwortet

**Status: behoben am 2026-12-31.** Gefunden von Christoph in der Abnahme von Hand
(QA-45, QA-46).

**Symptom:** Backend beendet, Frage gestellt: Ueberall stand „Unerwarteter Fehler" statt
„Verbindung zum Server nicht möglich". Nach dem Neustart blieb die Meldung stehen, und
einen Knopf „Erneut versuchen" gab es nicht.

**Ursache:** Das Verbindungsbanner erschien nur, wenn `fetch` wirft. Vor dem Backend sitzt
aber immer ein Proxy, und der antwortet auch dann, wenn das Backend weg ist. Gemessen:
502 mit `text/plain` beim Dev-Server, 502 mit `text/html` bei nginx. Fuer die Oberflaeche
war das eine Antwort, also stand die Verbindung.

**Behebung:** 502 und 503 ohne JSON gelten als Ausfall (`istBackendWeg`), auch beim
Upload. Das Backend meldet dieselben Status selbst, aber immer als JSON; seine Saetze
bleiben stehen. 504 zaehlt nicht dazu: Da war das Backend erreichbar, nur zu langsam.

**Lehre:** Die Tests warfen den Netzwerkfehler selbst und waren deshalb gruen. Wer einen
Ausfall nachstellt, muss einmal den echten ausgeloest und nachgesehen haben, was dabei
ankommt.

## F-60 — Die Fehlermeldung lag auf „Fragen"

**Status: behoben am 2026-12-31.** Gefunden in der Abnahme von Hand.

**Symptom:** Scheiterte eine Frage, stand die Meldung am Rechner genau auf dem Knopf
„Fragen": bei Fenstern von 800 bis 1280 Pixeln ganz, bei 1920 zum Teil. Ein Fehler bleibt
stehen, bis man ihn schliesst. Im selben Durchgang fielen drei weitere Stellen auf:

* Das Verbindungsbanner schob das Fragefeld unten aus dem Fenster.
* Mehrere Belege unter einer Antwort klebten ohne Abstand aneinander.
* Im Vollbild auf dem Telefon lag „Zurueck zur Antwort" auf „Fundstelle 1 von 2".

**Ursache:** Bis auf den Abstand der Belege stand es so in der Design-Referenz. Mobil weicht
die Meldung dem Fragefeld aus, am Rechner nicht. Die Hoehe der Ansicht rechnet nur die
Kopfleiste ab, kein Banner. Den Abstand der Belege macht in der Referenz ein Leerzeichen im
Markup, das Angular entfernt.

**Behebung:** Nur in `styles.css`, jede Abweichung ist dort vermerkt. Die Meldung sitzt jetzt
auch am Rechner ueber dem Fragefeld. Solange ein Dialog offen ist, bleibt sie ganz unten,
sonst laege sie auf dessen Knoepfen.

**Lehre:** Die Referenz zeigt jeden Zustand fuer sich. Was passiert, wenn zwei zusammentreffen,
steht dort nicht, und eine woertliche Uebernahme erbt genau das.

## F-61 — Der Service-Client haette in Produktion nichts schreiben duerfen

**Status: behoben am 2026-12-31**, bevor die Produktivinstanz ihre Tabellen bekam.

**Symptom:** Keines. Alle Tests waren gruen, lokal wie in der CI.

**Ursache:** `service_role` umgeht Row Level Security, braucht aber trotzdem Rechte auf den
Tabellen. Die Migrationen vergaben sie nur an `authenticated`. Lokal bekam `service_role` sie
aus den Voreinstellungen, die neuen Tabellen in `public` alle Rechte mitgeben. Im neuen
gehosteten Projekt fehlen darin Lesen, Anlegen, Aendern und Loeschen.

**Warum gefaehrlich:** Anmelden und Notizbuecher anlegen haetten funktioniert, erst der erste
Upload waere gescheitert. Auch die Pruefung vor dem Start haette nichts gemerkt: Sie fragt eine
Tabelle mit dem oeffentlichen Schluessel ab, und der wird in beiden Faellen abgewiesen.

**Gefunden durch:** Einen Blick in `pg_default_acl` beider Instanzen vor `db push`.

**Behebung:** Eine Migration mit ausdruecklichem `grant` fuer `service_role`, und
`auto_expose_new_tables: false` in `supabase/config.jsonc`. Damit gibt auch eine frische lokale
Instanz und die in der CI nichts mehr stillschweigend mit. Nachgewiesen an einer solchen
Instanz: ohne die Migration 141 von 177 Integrationstests rot, mit ihr alle gruen.

**Lehre:** Eine lokale Instanz prueft nur, was sie mit der echten gemeinsam hat. Rechte, die
aus einer Voreinstellung kommen, stehen in keiner Migration und fallen deshalb erst dort auf,
wo die Voreinstellung eine andere ist.

## F-62 — Ein grosser Bericht liess sich in Produktion nicht speichern

**Status: behoben am 2026-12-31.** Gefunden von Christoph am ersten Tag in Produktion.

**Symptom:** Ein Geschaeftsbericht mit 355 Seiten wurde gelesen und eingebettet, dann stand
dort „Verarbeitung fehlgeschlagen". Im Log: `canceling statement due to statement timeout`
(`57014`).

**Ursache:** Alle Textstellen gingen in einem einzigen Insert an die Datenbank, bei diesem
Bericht rund 3300 Zeilen mit je einem Vektor aus 1536 Zahlen, zusammen 116 MB. Supabase bricht
eine Anweisung nach acht Sekunden ab.

**Behebung:**

* Gespeichert wird in Paketen zu 100. Scheitert eines, werden die schon gespeicherten wieder
  geloescht. „Wird gespeichert" hat jetzt einen Balken.
* `match_chunks` findet nur noch Quellen mit Status `ready`. Der eine Insert hatte nebenbei
  zugesichert, dass nie ein halbes Dokument in der Datenbank liegt. Mit Paketen gilt das nicht
  mehr, und nach einem Absturz mitten im Speichern bliebe die Haelfte sogar durchsuchbar.
* `citations.chunk_id` hat einen Index. Das Loeschen einer grossen Quelle ist ebenfalls eine
  einzige Anweisung unter demselben Limit. Gemessen bei 3281 Textstellen und rund 4700 Zitaten:
  33 statt 1158 ms.

**Warum es vorher nicht auffiel:** Lokal gilt dasselbe Limit, aber die Datenbank ist schneller;
derselbe Insert braucht dort keine drei Sekunden. Und mit dem Embedding-Double faellt es erst
recht nicht auf: Seine Vektoren bestehen fast nur aus Nullen, der Insert ist viel kleiner.
Nachgestellt ist der Fehler mit dicht besetzten Vektoren und einem Limit von 1,5 Sekunden: Der
alte Code scheitert mit demselben `57014`, der neue speichert alles. Im Betrieb hat Christoph
denselben Bericht danach erneut verarbeitet: Er wird fertig, und der Beleg fuehrt zur Stelle.

**Lehre:** Ein Zeitlimit prueft man nicht auf dem schnelleren Rechner. Und wer eine einzelne
Anweisung in mehrere teilt, muss fragen, was sie nebenbei zugesichert hat.

## F-63 — Ein PDF von zehn Kilobyte beendete den Server

**Status: behoben am 2026-12-31.** Gefunden beim Security-Audit.

**Symptom:** Ein PDF mit einer Seite und 5,7 KiB brauchte beim Einlesen 961 MB. Eines mit
9,9 kB beendete den Container an seiner Grenze von 1500 MB, und damit die Anwendung fuer alle.

**Ursache:** Text in einem PDF ist gepackt, und derselbe Satz hunderttausendmal packt sich
fast auf nichts. pdfminer legt fuer jedes ausgepackte Zeichen ein Objekt an. Dateigroesse und
Seitenzahl waren begrenzt, der Inhalt einer Seite nicht.

**Behebung:** Ein eigener Prozess liest das PDF (`app/pdf/leser.py`), mit hoechstens 600 MB und
fuenf Minuten. So stand es schon in der Discovery (R7), gebaut war es nicht. Reicht das nicht
oder kommen mehr als 8000 Textstellen heraus, scheitert das Dokument mit
`pdf_too_complex`. Damit enden auch PDFs, an denen pdfminer haengen bleibt.

**Nachweis:** im gebauten Image mit 1500 MB. Alter Stand: Container vom Kernel beendet. Neuer
Stand: nach 5 Sekunden abgelehnt, das naechste PDF geht durch. Drei Geschaeftsberichte mit 312
bis 355 Seiten ergeben unveraendert dieselben Textstellen und brauchen dabei hoechstens 211 MB.

**Lehre:** Eine Obergrenze muss an der Groesse haengen, die den Schaden macht. Dateigroesse und
Seitenzahl waren bequem zu pruefen, bezahlt wurde in Zeichen.

## F-64 — Das Fragenkontingent liess sich loeschen

**Status: behoben am 2026-12-31.** Gefunden beim Security-Audit.

**Symptom:** Wer sein Notizbuch loeschte, hatte wieder alle Fragen frei. Und von zehn
gleichzeitigen Fragen kamen bei einem Limit von drei alle zehn durch.

**Ursache:** Gezaehlt wurden die gespeicherten Nachrichten. Die verschwinden mit dem Notizbuch,
und gespeichert werden sie erst, wenn das Modell geantwortet hat. Uploads hatten gar kein
Limit, eine Modellantwort auch nicht.

**Behebung:** Eine Tabelle `verbrauch`, an die Nutzer nicht herankommen, und eine
Datenbankfunktion, die in einem Schritt zaehlt und bucht, bevor das erste Modell gefragt wird.
Uploads zaehlen genauso, erneutes Verarbeiten mit. Eine Modellantwort endet bei 4000 Token;
gemessen brauchte die laengste von acht Antworten 731. Wird eine abgeschnitten, bekommt der
Nutzer eine Fehlermeldung statt des halben Satzes.

**Folge:** Auch eine gescheiterte Frage ist verbraucht. Zurueckbuchen hiesse, dass sich
bezahlte Aufrufe wieder umsonst ausloesen lassen.

**Lehre:** Wer den Verbrauch an Daten abliest, die der Nutzer loeschen darf, laesst ihn den
Zaehler fuehren. Die alten Tests zeigten das sogar: Sie setzten das Kontingent zurueck, indem
sie den Verlauf leerten.

## F-65 — „Quellen verwalten“ lief am Telefon aus dem Bild

**Status: behoben am 2027-01-01.** Gefunden von Christoph am Telefon.

**Symptom:** Der Dialog hinter den drei Punkten war oben abgeschnitten und liess sich nicht
rollen. Nachgestellt mit neun Quellen bei 390 x 844: Die Oberkante lag 264 Pixel ueber dem
Fenster, die ersten Quellen waren nicht zu erreichen. Am Rechner traf es auch „PDFs
hinzufügen“: Nach neun Dateien lag „Fertig“ unter dem Fensterrand.

**Ursache:** `.dialog` hatte keine Hoechsthoehe und `overflow: hidden`. Er wuchs mit der
Liste, am Telefon nach oben, weil er dort unten sitzt. Die Referenz zeigt nur kurze Dialoge.

**Behebung:** Kein Dialog wird hoeher als das Fenster, und in beiden Listen rollt der Inhalt,
waehrend „Fertig“ stehen bleibt. „Quellen verwalten“ fuellt am Telefon auf Christophs Wunsch
das ganze Fenster. Damit weicht es von der Referenz ab, die dort ein Bottom-Sheet vorsieht.
Die Regeln stehen in `dialog.css` und nicht in der woertlich uebernommenen `styles.css`.

**Warum es vorher nicht auffiel:** Der Browsertest zu genau diesem Dialog lud eine einzige
Quelle hoch, und eine lange Quellenliste kommt im QA-Katalog nicht vor.

**Lehre:** Eine Liste prueft man mit so vielen Eintraegen, dass sie nicht mehr passt.
