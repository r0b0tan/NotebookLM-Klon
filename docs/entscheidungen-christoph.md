# Entscheidungen von Christoph

Persönliches Entscheidungs-Logbuch zum NotebookLM-Klon.

**Zweck:** Jede nennenswerte technische Entscheidung mit ihrer Begründung festhalten, solange sie frisch ist — damit ich den Gedankengang im Loom-Video und im Gespräch in eigenen Worten wiedergeben kann, statt ihn Wochen später zu rekonstruieren.

**Spielregel:** Entscheidungen treffe ich. Claude protokolliert und schlägt vor. Was Claude vorgeschlagen und ich noch nicht bestätigt habe, steht als `offen` drin — nicht als meine Entscheidung getarnt.

**Arbeitsweise mit diesem Dokument:**
- *Kursiver Text* ist Claudes Entwurf der Begründung. Den ersetze ich durch meine eigene Formulierung, sobald ich die Entscheidung treffe. Was ich nicht in eigenen Worten sagen kann, habe ich nicht verstanden.
- Nach jedem Arbeitspaket: neue Entscheidungen eintragen, Status aktualisieren.
- Die Zeile „Im Video in einem Satz" ist der Satz, den ich vor der Kamera sage. Wenn er nicht in einen Atemzug passt, habe ich die Entscheidung noch nicht auf den Punkt.

**Status-Legende:** `entschieden` · `offen` (Vorschlag liegt vor, ich habe noch nicht entschieden) · `revidiert` (ursprüngliche Entscheidung später geändert — bleibt stehen, Änderung wird darunter ergänzt)

Detailanalyse zu allem hier: [discovery.md](discovery.md)

---

## Übersicht

| ID | Entscheidung | Status |
|---|---|---|
| E-01 | Supabase als Plattform statt Eigenbau | **entschieden** |
| E-02 | Separater Python-Service statt reiner Supabase-Lösung | **entschieden** |
| E-03 | LangChain nur teilweise einsetzen | **entschieden** · *revidiert* |
| E-04 | Zitate über serverseitige Indizes statt LLM-Angaben | **entschieden** |
| E-05 | Koordinaten normalisiert speichern | **entschieden** |
| E-06 | Seitentext aus der Wortliste erzeugen | **entschieden** |
| E-07 | Chunking seitenweise, nicht seitenübergreifend | **entschieden** |
| E-08 | Upload durch die API statt direkt in den Storage | **entschieden** |
| E-09 | Ein Container statt zwei Deploy-Ziele | **entschieden** · *revidiert* |
| E-10 | Riskantes zuerst: Spikes vor Produktcode | **entschieden** |
| E-11 | LLM- und Embedding-Provider | **entschieden** |
| E-12 | Supabase-Plan | **entschieden** |
| E-13 | MVP-Schnitt: bewusst nichts dazuerfinden | **entschieden** |
| E-14 | Wie ich den Coding Agent steuere | entschieden |
| E-15 | pdfplumber statt PyMuPDF (Lizenz) | **entschieden** |
| E-16 | Exakte Vektorsuche statt HNSW-Index | **entschieden** |
| E-17 | Registrierung geschlossen, zwei Prüfer-Accounts | **entschieden** |
| E-18 | Viewer rendert bedarfsweise statt durchgehend scrollbar | **entschieden** |
| E-19 | Chunk-Groesse 600 statt 1200 Zeichen (gemessen) | **entschieden** |
| E-20 | Modell-Doubles liegen im Anwendungspaket, nicht unter tests/ | **entschieden** |
| E-21 | Folgefragen: ausformulieren, zwei Suchen, zusammengefuehrt ueber RRF | **entschieden** · *revidiert* |
| E-22 | Das Tageslimit wird serverseitig durchgesetzt, in einem gleitenden Fenster | **entschieden** |
| E-23 | Eine abgebrochene Verarbeitung loest sich beim Nachfragen selbst | **entschieden** |
| E-24 | Alte Belegziffern verlassen den Prompt | **entschieden** |
| E-25 | Supabase-Clients werden wiederverwendet | **entschieden** |
| E-26 | Der Ausstellungszeitpunkt eines Tokens wird nicht geprueft | **entschieden** |
| E-27 | Zwei Bereiche statt drei; Dokument zeigt sich ungefragt | **entschieden** |
| E-28 | Deployment-Artefakte: ein Image, ein Worker, Anbieter abfragbar | **entschieden** |
| E-29 | Testmechanik laeuft im Unit-Lauf mit, getrennt durch die Dateiendung | **entschieden** |
| E-30 | Die Seitengrenze steigt von 200 auf 400 | **entschieden** |
| E-31 | Einlesen beschleunigen: eine Idee gebaut, eine verworfen, zwei vertagt | **entschieden** |
| E-32 | Dieselbe Datei nicht zweimal im selben Notizbuch | **entschieden** |
| E-33 | Lokal darf uebersprungen werden, im CI-Schritt nicht | **entschieden** |
| E-34 | Chatmodell gpt-6-luna mit Denkaufwand `low` | **entschieden** |
| E-35 | Spectrum Glow: die Oberflaeche kommt aus fertigen Referenzen, paketweise | **entschieden** |
| E-36 | Eine Sitzung, die von aussen endet, fuehrt zur Anmeldung | **entschieden** |
| E-37 | Dokumente werden nacheinander eingelesen | **entschieden** |
| E-38 | Die Uebersicht bleibt stehen, bis das letzte Dokument eingelesen ist | **entschieden** |
| E-39 | Werkzeugleiste am Dokument: Zoom und Markierung ausblenden | **entschieden** |
| E-40 | Das Modell erfaehrt Dateiname und Seite jeder Textstelle | **entschieden** |
| E-41 | Schwelle als Tor, Rechnen mit Schranke, Verweigern ohne Beleg | **entschieden** |
| E-42 | Zwoelf statt acht Textstellen | **entschieden** |

---

## E-01 — Supabase als Plattform statt Eigenbau

**Status:** entschieden am 2026-12-22

**Entscheidung:** Supabase als Plattform. Supabase und LangChain kamen im
Bewerbungsgespräch ohnehin zur Sprache — so kann ich zeigen, dass ich mir neue
Sachen zügig draufschaffe.

**Warum:**
*Auth ist der Teil, bei dem Eigenbau am meisten kosten und am wenigsten bringen würde — er wird explizit als Sicherheitskriterium bewertet. Supabase liefert dazu RLS, Storage mit Signed URLs und pgvector im selben Postgres. Relationale Daten und Vektoren in einer Datenbank heißt: keine zweite Datenhaltung, keine Konsistenzprobleme zwischen Chunk und Embedding, eine Migration.*

**Verworfene Alternative:** Eigenes Postgres plus eigenes Auth (Variante C in der Discovery). Mehr Code, mehr Betrieb, zusätzliches Sicherheitsrisiko genau an der Stelle, die bewertet wird.

**Ehrlichkeitshinweis an mich selbst:** Supabase kam im Gespräch zur Sprache. Ich muss sagen können, *welches Problem* es löst — sonst wirkt es wie Gefälligkeit statt Entscheidung. Die Antwort ist: Auth, RLS, Storage und pgvector aus einer Hand.

**Im Video in einem Satz:** _(von mir)_

---

## E-02 — Separater Python-Service statt reiner Supabase-Lösung

**Status:** entschieden am 2026-12-22 · *die wichtigste Architekturentscheidung des Projekts*

**Entscheidung:** Variante B. Angular kann ich, und für die PDF-Verarbeitung
ergibt FastAPI Sinn.

**Warum:**
*Ich habe zuerst geprüft, ob Supabase allein reicht — also Edge Functions statt eigenem Backend. Das Limit ist hart: 2 Sekunden CPU-Zeit pro Worker, 256 MB Speicher, keine nativen Multithreading-Bibliotheken. PDF-Parsing ist CPU-gebunden, und PyMuPDF ist eine C-Bibliothek, die dort gar nicht läuft. Für ein 100-Seiten-PDF reicht das nicht. Die Umgehungen — eine Function pro Seitenbereich, parallel aufgerufen — wären mehr Komplexität als der eigene Container.*

*Gegenprobe: Was von der Pipeline wäre in Edge Functions kein Problem? LLM- und Embedding-Aufrufe, weil async I/O nicht auf die CPU-Zeit angerechnet wird. Es ist also wirklich nur die Extraktion, die einen eigenen Laufzeitort braucht — aber die ist nicht verhandelbar.*

**Verworfene Alternative:** Alles in Edge Functions (Variante A). Scheitert am CPU-Limit und liefert über TypeScript-PDF-Bibliotheken schlechteren Zugriff auf Wortkoordinaten — also genau dort schwächer, wo das Produkt seinen Kern hat.

**Warum das wichtig ist:** Hier zeigt sich, ob ich eine Technologie geprüft oder nur gewählt habe. Die Entscheidung fällt nicht wegen meiner Python-Vorliebe, sondern wegen einer Zahl in der Dokumentation.

**Im Video in einem Satz:** _(von mir)_

---

## E-03 — LangChain nur teilweise einsetzen

**Status:** entschieden am 2026-12-22

**Entscheidung:** LangChain für Chatmodell, Embeddings und die Test-Doubles.
Die Suche läuft direkt über pgvector.

**Warum:**
*Ich nutze aus LangChain den Textsplitter, die Modell-Abstraktion und die Fake-Modelle für Tests. Nicht den Vektorstore, nicht die Document Loader, keine Chains.*

*Der Textsplitter bringt mit `add_start_index` genau die Zeichen-Offsets, die ich für das Koordinaten-Mapping brauche — das ist kein Zufallsnutzen, sondern passt exakt. Die Modell-Abstraktion gibt mir die Provider-Austauschbarkeit mit einheitlichem Streaming, Retries und Token-Usage.*

*Der Vektorstore fliegt raus, weil er ein eigenes Schema mit JSONB-Metadaten mitbringt. Das kollidiert mit typisierten Spalten, Fremdschlüsseln und RLS-Policies — also mit der gesamten Sicherheitsarchitektur. Eine eigene SQL-Funktion sind 20 Zeilen und lässt RLS greifen.*

*Chains lasse ich weg, weil die Pipeline aus drei expliziten Schritten besteht. Eine Abstraktion darüber macht Debugging und Tests schwerer, nicht leichter.*

**Verworfene Alternativen:** LangChain komplett (Vektorstore-Konflikt mit RLS) und LangChain gar nicht (hieße Textsplitter und Provider-Abstraktion selbst bauen, ohne Gewinn).

**Warum das wichtig ist:** Die Aufgabenstellung fragt ausdrücklich, *wo* ich auf Bibliotheken setze und *wo* ich selbst baue. Eine gemischte Antwort mit Begründung pro Baustein ist die bessere Antwort als „nutze ich" oder „nutze ich nicht".

**Revidiert, nachgetragen am 2026-12-30: Textsplitter und Test-Doubles sind
selbst gebaut.** Der Wortlaut oben gibt den Plan vom 2026-12-22 wieder.
Umgesetzt wurde er an diesen beiden Stellen nie.

**Textsplitter:** `langchain-text-splitters` war zu keinem Zeitpunkt eine
Abhaengigkeit, zerlegt wird seit dem ersten Stand in
`backend/app/pdf/chunking.py`.

*Der Grund ist derselbe, der oben fuer den Splitter sprach: die Offsets. Die
Markierung im PDF sitzt nur richtig, wenn ausnahmslos
`content == page.text[char_start:char_end]` gilt. Der eigene Code rechnet
deshalb durchgehend mit Index-Paaren und schneidet den Text erst am Ende heraus.
Die Offsets sind damit der Ausgangspunkt und keine Zusatzangabe. Geprueft wird
die Gleichung in `backend/tests/test_chunking.py`.*

**Test-Doubles:** `HashingEmbeddings` und `LexicalChatModel` in
`backend/app/rag/fakes.py` sind eigene Klassen. Aus LangChain kommen nur die
Schnittstellen, die sie erfuellen (`Embeddings`, `BaseChatModel`).

*Der Grund: Mit Zufallsvektoren waere jeder Treffer der Suche gleich
wahrscheinlich, und ein Chatmodell mit festen Antworten wuerde die Zitatpruefung
nie auf die Probe stellen. Die eigenen Doubles rechnen mit den Woertern der
Texte. Der Preis: Sie koennen selbst Fehler haben (F-09), und fuer Aussagen
ueber die Suchqualitaet taugen sie nicht (F-32).*

**Was dabei unveraendert gilt:** Chat- und Embedding-Modell laufen ueber die
LangChain-Schnittstellen, die Suche laeuft direkt ueber pgvector, Chains gibt es
keine. Die Antwort bleibt also gemischt, nur stehen Splitter und Doubles jetzt
auf der Seite „selbst gebaut".

**Was ich nicht behaupten darf:** dass der LangChain-Splitter hier gescheitert
waere. Ein Vergleich der beiden ist nirgends festgehalten.

**Im Video in einem Satz:** _(von mir)_

---

## E-04 — Zitate über serverseitige Indizes statt LLM-Angaben

**Status:** entschieden am 2026-12-22 · *Kern der Anforderung „Zitate müssen echt sein"*

**Entscheidung:** Das Modell kann nur auf Chunks verweisen, die es bei der Frage
auch bekommen hat. Welche Datei das ist, auf welcher Seite die Stelle steht und
wo die Markierung hinmuss, kommt aus der Datenbank. Bleibt am Ende kein gültiger
Beleg übrig, sagt die App das — statt eine Antwort ohne Beleg auszugeben.

**Warum:**
*Das Modell bekommt die abgerufenen Chunks als `[1]` bis `[k]` und darf ausschließlich diese Indizes ausgeben — keine Seitenzahlen, keine Dateinamen. Welche Chunk-ID hinter welchem Index steckt, weiß nur der Server. Dokument, Seite und Koordinaten schlage ich allein aus der Datenbankzeile nach.*

*Damit kann das Modell strukturell keine Fundstelle erfinden. Es kann höchstens auf eine falsche echte Stelle zeigen — das ist ein Qualitätsproblem, kein Integritätsproblem. Der Unterschied ist mir wichtig: Ich validiere die Ausgabe nicht nachträglich, ich mache den Fehler unmöglich.*

*Zweite Stufe: Das Modell gibt zusätzlich ein kurzes wörtliches Zitat aus, und ich prüfe per Substring-Vergleich, ob es wirklich im Chunk steht. Schlägt das fehl, verwerfe ich das Zitat und behalte die Chunk-Referenz.*

**Verworfene Alternative:** Das Modell Seitenzahlen nennen lassen und diese validieren. Funktioniert meistens — und „meistens" ist bei Quellenangaben die falsche Zuverlässigkeit.

**Im Video in einem Satz:** _(von mir)_

---

## E-05 — Koordinaten normalisiert speichern

**Status:** entschieden am 2026-12-22

**Entscheidung:** _(von mir)_

**Warum:**
*Ich speichere Rechtecke als Werte zwischen 0 und 1, relativ zu Seitenbreite und -höhe, Ursprung oben links. Das Frontend multipliziert nur noch mit der gerenderten Seitengröße.*

*Grund: Zwischen PyMuPDF, PDF-User-Space und dem PDF.js-Viewport liegen drei Koordinatensysteme mit unterschiedlichem Ursprung, dazu Zoom und Seitenrotation. Ein Vorzeichenfehler erzeugt Highlights, die „fast" sitzen — und so ein Fehler fällt im Test leicht durch. Mit normalisierten Werten gibt es keine Umrechnung, in der der Fehler stecken könnte.*

**Verworfene Alternative:** Punkt-Koordinaten speichern und im Frontend mit `convertToViewportPoint` umrechnen. Üblicher Weg, aber verlagert eine ganze Fehlerklasse in Code, der bei jedem Zoomwechsel wieder richtig sein muss.

**Prinzip dahinter:** Fehlerklassen durch das Datenformat ausschließen, nicht durch Sorgfalt im Code.

**Im Video in einem Satz:** _(von mir)_

---

## E-06 — Seitentext aus der Wortliste erzeugen

**Status:** entschieden am 2026-12-22

**Entscheidung:** _(von mir)_

**Warum:**
*PyMuPDF kann Seitentext als String liefern und Wörter mit Koordinaten als Liste. Der naheliegende Weg wäre, beides abzurufen: den String zum Chunken, die Liste für die Koordinaten. Das geht schief, weil sich die Whitespace-Behandlung der beiden Ausgaben unterscheidet und die Zeichen-Offsets auseinanderdriften.*

*Stattdessen baue ich den Seitentext selbst aus der Wortliste zusammen und schreibe für jedes Wort seinen Offset mit. Dann ist die Abbildung Offset → Wort → Rechteck exakt statt ungefähr.*

**Verworfene Alternative:** Beide Extraktionen nutzen und die Differenz per Fuzzy-Matching überbrücken. Das wäre ein System, das in 95 % der Fälle funktioniert und dessen Fehler niemand bemerkt.

**Im Video in einem Satz:** _(von mir)_

---

## E-07 — Chunking seitenweise, nicht seitenübergreifend

**Status:** entschieden am 2026-12-22

**Entscheidung:** Chunks bleiben auf einer Seite, und die Wortpositionen gehen
direkt mit. Genau dafür gibt es den Test mit dem Satz, der zweimal vorkommt.

**Warum:**
*Ein Chunk gehört immer zu genau einer Seite. Damit hat jedes Zitat eine eindeutige Zielseite, und das Datenmodell bleibt einfach.*

*Der Preis ist real und ich benenne ihn: Ein Absatz über einen Seitenumbruch wird geteilt, der Kontext an Seitengrenzen ist etwas schlechter. Dafür ist das Zitatmodell deutlich einfacher und testbar. Für ein MVP ist das die richtige Seite des Tauschs; es ist eine Entscheidung, keine Schlamperei.*

**Verworfene Alternative:** Chunks über Seitengrenzen mit einer Liste aus Seite-plus-Rechteck-Paaren. Besserer Kontext, deutlich komplexeres Zitatmodell.

**Im Video in einem Satz:** _(von mir)_

---

## E-08 — Upload durch die API statt direkt in den Storage

**Status:** entschieden am 2026-12-22

**Entscheidung:** Upload über FastAPI in den privaten Bucket. Größe und Dateityp
werden gleich beim Upload geprüft, die Seitenzahl beim Einlesen. Geht etwas
schief, muss in der Oberfläche stehen, woran es lag.

**Warum die Prüfungen an zwei Stellen liegen:** Größe und Dateityp lassen sich
aus den Bytes sofort entscheiden, bevor irgendetwas gespeichert wird. Die
Seitenzahl steht erst fest, wenn das Dokument geparst ist — die Prüfung gehört
also in die Ingestion, nicht in den Upload-Handler.

**Warum:**
*Die Datei geht durch FastAPI, nicht direkt vom Browser in den Supabase Storage. So habe ich einen einzigen Kontrollpunkt für Magic-Byte-Prüfung, Größenlimit, Seitenzahl-Limit und Rate Limiting — und zwar bevor überhaupt etwas gespeichert wird.*

*Der Direktupload wäre der skalierende Weg, und für größere Dateien würde ich ihn nehmen. Bei MVP-Größen ist der Proxy einfacher zu sichern und einfacher zu testen.*

**Verworfene Alternative:** Direktupload mit RLS-Policy und Validierung erst bei der Ingestion. Dann liegt die ungeprüfte Datei schon im Storage und muss im Fehlerfall wieder aufgeräumt werden.

**Im Video in einem Satz:** _(von mir)_

---

## E-09 — Ein Container statt zwei Deploy-Ziele

**Status:** entschieden am 2026-12-22

**Entscheidung:** Docker und Caddy auf Hetzner — kenne ich schon. Angular und
FastAPI kommen in denselben Container.

**Warum:**
*FastAPI liefert das gebaute Angular-Bundle als statische Dateien aus. Eine URL, eine Deploy-Pipeline, keine CORS-Konfiguration. Weniger bewegliche Teile als getrenntes Frontend- und Backend-Hosting.*

**Verworfene Alternative:** Angular bei einem Static-Host, API separat. Üblicher, aber hier zwei Deploy-Ziele und CORS für genau null Mehrwert.

**Revidiert am 2026-12-27: nicht Caddy, sondern der nginx auf dem Host.**
Gehostet wird auf eigener Infrastruktur, auf der nginx ohnehin laeuft -- ein
zweiter Webserver im Compose-Aufbau waere ein Dienst mehr, der dasselbe tut,
und zwei Stellen, an denen TLS konfiguriert wird. Der Container veroeffentlicht
deshalb nur `127.0.0.1:8000`; TLS, Zertifikatserneuerung und der oeffentliche
Port liegen beim Host.

**Was dabei unveraendert gilt:** der Kern von E-09 selbst. Ein Artefakt, eine
URL, keine CORS-Konfiguration, weil FastAPI das Angular-Bundle ausliefert.
Revidiert ist der Webserver, nicht die Architektur.

**Was die Revision gekostet hat:** `deploy/Caddyfile` und den Caddy-Dienst in
`compose.yaml`. Beides war geschrieben, aber nie auf einem Server gelaufen --
der Verlust ist also eine Stunde Arbeit und kein Betriebswissen. Haette der
Aufbau schon produktiv gestanden, waere die Rechnung eine andere gewesen; das
ist das Argument dafuer, solche Entscheidungen frueh zu treffen und nicht
spaet.

**Im Video in einem Satz:** _(von mir)_

---

## E-10 — Riskantes zuerst: Spikes vor Produktcode

**Status:** entschieden am 2026-12-22

**Entscheidung:** Arbeitspaket 0a klein halten und ziemlich früh ausprobieren,
ob der Sprung im PDF sauber sitzt. Testmatrix von mir vorgegeben: gedrehte
Seite, versetzte CropBox, zwei Zoomstufen, und derselbe Satz zweimal auf einer
Seite — dann sieht man direkt, ob man beim richtigen landet.

**Warum:**
*Bevor eine Zeile Produktcode entsteht, baue ich zwei Spikes: die Zitat-Navigation (inklusive rotiertem Fixture-PDF und zwei Zoomstufen) und Auth plus RLS mit einem Cross-User-Test, der fehlschlagen muss.*

*Das sind die beiden Stellen, an denen ein falscher Architekturentscheid teuer wird. Danach sind die Unbekannten weg, und der Rest ist Handwerk. Die umgekehrte Reihenfolge — erst CRUD und UI, weil das schnell etwas Vorzeigbares ergibt — hieße, das Risiko ans Ende zu schieben, wo es am meisten kostet.*

**Im Video in einem Satz:** _(von mir)_

---

## E-11 — LLM- und Embedding-Provider

**Status:** entschieden am 2026-12-22

**Entscheidung:** Erst mal OpenAI für beides — Chat und Embeddings. Ein API-Key
reicht mir. Embeddings mit `text-embedding-3-small` und 1536 Dimensionen, das
Chatmodell über die ENV austauschbar.

**Warum nicht zwei Provider:** Claudes Vorschlag war Claude für den Chat und
OpenAI für die Embeddings, um die Provider-Abstraktion gleich zu belegen. Für
die Testaufgabe ist mir ein Schlüssel und ein Abrechnungskonto wichtiger. Die
Abstraktion bleibt trotzdem sichtbar, weil das Chatmodell über die ENV läuft.

**Im Video in einem Satz:** _(von mir)_

---

## E-12 — Supabase-Plan

**Status:** entschieden am 2026-12-22 · *abgabekritisch*

**Entscheidung:** Lokal entwickeln, fürs Staging Free. Pro dann zur Abgabe,
wenn die Demo ein paar Wochen erreichbar sein soll.

**Worum es geht:** Free-Tier-Projekte werden nach längerer Inaktivität pausiert. Die Prüfer sehen sich die Anwendung womöglich Wochen nach der Abgabe an. Eine tote Demo-URL ist bei einer Bewerbung der teuerste Fehler überhaupt — unabhängig davon, wie gut der Code ist.

**Im Video in einem Satz:** _(wahrscheinlich kein Videothema, aber eine Entscheidung, die ich bewusst treffe)_

---

## E-13 — MVP-Schnitt: bewusst nichts dazuerfinden

**Status:** entschieden am 2026-12-22

**Entscheidung:** Streaming, Passwort-Reset und HNSW lasse ich für die
Testaufgabe weg. Quelle löschen bleibt drin.

**Warum:**
*Der Arbeitgeber schreibt ausdrücklich: „Was nicht in dieser Liste steht, erwarten wir nicht." Also baue ich die neun genannten Funktionen und nichts darüber hinaus. Kein Audio Overview, keine Mind Map, keine Zusammenfassungen, kein Teilen, kein OCR, kein Reranking.*

*Features dazuzuerfinden würde hier nicht Fleiß zeigen, sondern dass ich die Aufgabe nicht gelesen habe. Die freie Zeit geht stattdessen in Tests, Sicherheit und Fehlerfälle — also in die Kriterien, die tatsächlich bewertet werden.*

*Drei Grenzfälle habe ich bewusst abgewogen statt reflexhaft entschieden: Quelle löschen (nicht gefordert, aber ohne sie wirkt das Produkt kaputt), Antwort-Streaming (nicht gefordert, im Video aber wirkungsvoll), Passwort-Reset (kommt mit Supabase Auth praktisch geschenkt).*

**Im Video in einem Satz:** _(von mir)_

---

## E-14 — Wie ich den Coding Agent steuere

**Status:** entschieden

**Entscheidung:** Erst Discovery und Architekturplanung, Freigabe, dann Implementierung in kleinen Arbeitspaketen mit Akzeptanzkriterien. Pro Arbeitspaket ein Commit und eine eigene Prüfung durch mich. Keine großen Feature-Blöcke am Stück, keine eigenmächtigen Architekturänderungen, keine Commits ohne meine Freigabe. Die Regeln dafür stehen in `AGENTS.md`, nicht nur im Chatverlauf.

**Warum:**
Ein Agent, der ein ganzes Feature in einem Rutsch baut, erzeugt Code, den ich nicht mehr sinnvoll prüfen kann — und ein unlesbares Git-Log. Kleine Pakete mit vorher definierten Akzeptanzkriterien halten die Prüfbarkeit bei mir. Die Anforderung formuliere ich, bevor Code entsteht; danach prüfe ich gegen das Kriterium, nicht gegen mein Bauchgefühl.

**Konkret bei diesem Projekt:**
- Die Discovery lief als erster Schritt mit explizitem Implementierungsverbot.
- Claude musste Varianten vergleichen und meine eigenen Stack-Vorschläge kritisch hinterfragen, statt sie zu bestätigen.
- Recherche gegen aktuelle Dokumentation statt gegen Modellwissen — das CPU-Limit der Edge Functions (E-02) stammt aus der Doku, nicht aus einer Vermutung. Unverifizierte Punkte sind als solche markiert und werden in Arbeitspaket 0a mit echten Befehlen geprüft.
- Entscheidungen landen hier und in ADRs, nicht nur im Chat.

**Im Video in einem Satz:** _(von mir — vermutlich der wichtigste Satz des ganzen Videos)_

---

## E-15 — pdfplumber statt PyMuPDF

**Status:** entschieden am 2026-12-22

**Entscheidung:** pdfplumber, nicht PyMuPDF. Positionen gleich aus der Wortliste
mitnehmen.

**Warum:**
Die Lizenz. PyMuPDF steht unter AGPL oder kommerziell, und der
Netzwerkdienst-Paragraph der AGPL greift genau bei einer gehosteten Demo — dann
müsste die ganze Anwendung unter AGPL stehen. pdfplumber und pdfminer.six sind
MIT, ohne Auflagen. Für eine Bewerbung will ich diesen Nebensatz nicht.

PyMuPDF wäre schneller, aber die Ingestion läuft ohnehin asynchron im
Hintergrund. Geschwindigkeit ist hier kein Kriterium, Lizenzfreiheit schon.

**Was der Spike dabei zutage gefördert hat:** zwei Eigenheiten von pdfplumber,
die beide zu stillen Fehlern geführt hätten — die ignorierte CropBox und
umgedrehte Zeichen bei 180°/270°-Rotation. Beides steht in ADR 0001 und ist
durch Tests abgedeckt. Genau dafür macht man einen Spike.

**Im Video in einem Satz:** _(von mir — eignet sich gut, weil es eine
Entscheidung aus einem nicht-technischen Grund ist, die technisch Folgen hatte)_

---

## E-16 — Exakte Vektorsuche statt HNSW-Index

**Status:** entschieden am 2026-12-22

**Entscheidung:** Für die paar PDFs reicht erst mal die exakte Suche im
jeweiligen Notebook. Kein HNSW-Index.

**Warum:**
*Bei einer Handvoll Dokumenten pro Notebook ist ein sequentieller Scan über
wenige hundert Chunks schneller als die Indexpflege rechtfertigen würde — und er
ist exakt statt approximativ. Ein HNSW-Index hätte hier nur Nachteile: er kann
bei selektiven Filtern weniger Treffer liefern als angefordert, was zusätzliche
Konfiguration nach sich zieht.*

**Wann das kippt:** Ab einigen zehntausend Chunks. Dann HNSW mit
`vector_cosine_ops` nachziehen — eine Migration, keine Umbaumaßnahme.

**Im Video in einem Satz:** _(von mir)_

---

## E-17 — Registrierung geschlossen, zwei vorbereitete Accounts

**Status:** entschieden am 2026-12-22

**Entscheidung:** Die Registrierung bleibt zu. Für die Prüfer lege ich zwei
Accounts vorbereitet an.

**Warum:**
Gefordert ist ein Login, damit jeder Nutzer nur seine eigenen Notebooks sieht —
nicht eine offene Registrierung. Zwei Accounts reichen den Prüfern, und sie
erlauben ihnen sogar, die Mandantentrennung selbst nachzuvollziehen. Eine offene
Registrierung auf einer öffentlichen URL wäre dagegen zusätzliche
Missbrauchsfläche ohne Gegenwert.

**Im Video in einem Satz:** _(von mir)_

---

## E-18 — Viewer rendert bedarfsweise statt durchgehend scrollbar

**Status:** entschieden am 2026-12-22 · *umgesetzt am 2026-12-23*

**Entscheidung:** Vor der Abgabe auf bedarfsweises Rendern umstellen. Klick auf
ein Zitat auf Seite 180 zeigt direkt diese Seite mit Markierung. Einen
durchgehend scrollbaren Viewer brauchen wir dafür nicht.

**Warum:**
Der jetzige Stand rendert alle Seiten auf einmal. Bei den Testdokumenten mit
ein bis zwei Seiten fällt das nicht auf, bei einem realistischen PDF schon.
Virtualisierung eines Scroll-Viewers wäre der aufwendige Weg; die Anforderung
lautet aber „vom Zitat zur Stelle springen", nicht „durch das Dokument
blättern". Eine Seite zu rendern erfüllt die Anforderung vollständig und ist
deutlich weniger Code.

**Nachtrag vom 2026-12-23 — der Fall, den die Umstellung mitbringt:**

Ja, der Zitatsprung kann auf eine noch nicht gerenderte Seite zeigen. Er tut es
schon heute im Kleinen: Der Beleg des Durchlauf-Fixtures liegt auf Seite 2 von
3. Bei einem realistischen Dokument ist es Seite 180 von 300.

Solange alle Seiten vorab gerendert werden, ist das harmlos — das Canvas
existiert bereits, wenn die Markierung gezeichnet wird. Mit bedarfsweisem
Rendern kehrt sich die Reihenfolge um: Beim Klick auf das Zitat gibt es die
Zielseite noch nicht. Genau diese Konstellation hat schon einmal Zeit gekostet
(F-03): Gezeichnet wurde, bevor das Canvas im DOM war, und die Komponente
meldete trotzdem „fertig".

Die Umstellung muss deshalb enthalten:

1. Klick auf ein Zitat rendert **zuerst** die Zielseite, dann die Markierung.
   Nicht umgekehrt, und nicht parallel.
2. Der Zustand „fertig" muss sagen, *welche* Seite fertig ist — ein globales
   Flag ist nach einem Seitenwechsel sofort wieder irrefuehrend, wie bei der
   Zoomstufe (F-04).
3. Ein Browsertest, der auf eine Seite jenseits der ersten springt und
   nachmisst, dass dort tatsaechlich Tinte unter der Markierung liegt. Dass die
   Markierung im DOM steht, genuegt als Nachweis nicht.

Punkt 3 gibt es bereits in der heutigen Form: „die Markierung landet auf der
Seite, die die API genannt hat". Der Test bleibt nach der Umstellung gueltig
und wird dann zur eigentlichen Absicherung.

**Umgesetzt am 2026-12-23.** Der Betrachter rendert genau eine Seite, dazu eine
Blaetterleiste fuer den Fall, dass jemand ohne Zitat hineinsieht. Die
Komponente meldet mit `data-rendered-page`, *welche* Seite auf dem Canvas
steht — Punkt 2 der Liste.

Geprueft am Fall aus der Anforderung: 200 Seiten, Fundstelle auf Seite 180.
Der Browsertest stellt fest, dass **genau ein** Canvas im DOM ist, dass es das
der Seite 180 ist, dass dort Tinte liegt (95 % deckende Pixel) und dass die
Markierung weniger als die halbe Seitenhoehe einnimmt.

Zwei Dinge sind dabei schiefgegangen, beide in `fundstuecke.md`:

- Der erste Entwurf blieb beim Sprung von Seite 180 auf Seite 42 stehen. Der
  Zeichenschritt wartete auf ein Canvas, das Angular gar nicht neu erzeugt
  (F-14).
- Der Test war zunaechst aus dem falschen Grund gruen, zweimal hintereinander.
  Dahinter lag, dass jeder Belegklick das gesamte Dokument neu herunterlud —
  der Gewinn des bedarfsweisen Renderns war damit zur Haelfte wieder weg
  (F-15).

**Im Video in einem Satz:** _(von mir)_

---

## E-19 — Chunk-Groesse 600 statt 1200 Zeichen

**Status:** entschieden am 2026-12-23

**Entscheidung:** Chunks umfassen hoechstens 600 Zeichen mit 100 Zeichen
Ueberlappung, Standardwerte in der Konfiguration, ueber ENV aenderbar.

**Warum:** Nicht geraten, sondern gemessen. Dasselbe dreiseitige Dokument,
dieselbe Frage, nur die Chunk-Groesse variiert:

| Chunk-Groesse | Rang des richtigen Chunks | Anteil der markierten Seitenhoehe |
|---|---|---|
| 1200 Zeichen | 3 | 39 % |
| 600 Zeichen | **1** | 18 % |
| 400 Zeichen | 1 | 11 % |

Bei 1200 Zeichen geht eine einzelne Tatsachenangabe zwischen Fuelltext unter —
der Chunk mit der Antwort wird gar nicht erst gefunden. Zwei Dinge verbessern
sich also gleichzeitig: die Trefferquote und die Genauigkeit der Markierung.

Warum dann nicht 400? Weil kleinere Chunks dem Modell weniger Zusammenhang
geben und die Zahl der Embedding-Aufrufe steigt. 600 ist der Punkt, an dem der
richtige Chunk sicher gefunden wird; darunter wird es nur noch teurer.

**Ehrlichkeitshinweis:** Gemessen wurde mit dem lexikalischen Test-Double, nicht
mit einem echten Embedding-Modell. Die Richtung halte ich fuer belastbar — ein
seltener Begriff verduennt sich in einem grossen Chunk —, die konkreten Zahlen
gelten nur fuer dieses Double. Mit einem echten Modell erneut zu messen, steht
aus.

**Im Video in einem Satz:** _(von mir)_

---

## E-20 — Modell-Doubles liegen im Anwendungspaket

**Status:** entschieden am 2026-12-23

**Entscheidung:** Die deterministischen Ersatzmodelle stehen in
`app/rag/fakes.py`, nicht unter `tests/`. Eingeschaltet werden sie ueber
`LLM_PROVIDER=fake`.

**Warum:** Zwei Gruende.

Erstens sollen die Integrationstests die *echte* Verdrahtung pruefen — Upload,
Einlesen, Suche, Prompt-Aufbau, Zitatpruefung. Wuerden die Modelle von aussen
in den Test injiziert, bliebe die Fabrik, die sie im Betrieb auswaehlt,
ungetestet. Genau an so einer Stelle ist schon etwas schiefgegangen (F-03).

Zweitens soll jemand, der das Repository auscheckt, den vollstaendigen
Durchlauf ohne OpenAI-Schluessel und ohne Kosten sehen koennen.

**Der Preis, den ich dafuer zahle:** Testcode im ausgelieferten Paket. Das ist
ein echter Nachteil und mir bewusst. Abgesichert ist es dadurch, dass die
Fabrik beim Einschalten laut warnt und der Standardwert `openai` ist.

**Was ich dadurch gelernt habe:** Dass ein Double Produktionscode ist, war
keine Theorie — das Double hatte selbst einen Fehler, der die Integrationstests
grün und wertlos machte (F-09). Seitdem hat es eigene Tests.

**Im Video in einem Satz:** _(von mir)_

---

## E-21 — Folgefragen: zwei Suchen, zusammengefuehrt ueber RRF

**Status:** entschieden am 2026-12-28 · *umgesetzt am 2026-12-28* · *revidiert am
2026-12-31*: Das Modell formuliert die Folgefrage fuer die Suche aus, und bei
eigenstaendigen Fragen entfaellt die zweite Suche (ganz unten)

**Gewaehlt ist S2b:** Jede Frage mit Verlauf loest zwei Suchen aus — eine mit
dem blossen Wortlaut, eine mit der um den Verlauf angereicherten Anfrage — und
die beiden Trefferlisten werden ueber Reciprocal Rank Fusion (`1/(60+Rang)`)
zusammengefuehrt und auf dasselbe `retrieval_top_k` gekuerzt.

Der Ausschlag gab nicht die hoechste Zahl, sondern ihre Unabhaengigkeit: S2b
erreicht 11 von 12 unter **beiden** Historienvarianten. Die Entscheidung ueber
den Gespraechsverlauf (F-31) soll nicht an der Retrieval-Strategie haengen, und
umgekehrt. S2a ist unter H1 gleichauf, faellt unter H0 aber auf 9 zurueck — wer
S2a nimmt, entscheidet zwei Fragen mit einer.

**Woraus die Entscheidung folgt, und woraus nicht.** Sie steht auf der Messung
weiter unten: zwoelf Dialoge, eine Fixture, `text-embedding-3-small`, und die
Antworten kamen weiterhin vom lexikalischen Doppel. Gemessen ist die
Trefferqualitaet an der erwarteten Seite, **nicht** die Guete der erzeugten
Antwort. Das ist ausdruecklich *kein* allgemeiner Nachweis, dass RRF der
Zusammenfuehrung ueber die Aehnlichkeit ueberlegen ist — es ist die begruendete
Wahl auf der vorliegenden Datenlage. Faellt eine breitere Messung anders aus,
ist das kein Widerspruch zu dieser Entscheidung, sondern ihre Fortschreibung.

**Lage:** Der Gespraechsverlauf wandert in den Prompt, damit das Modell
sprachlich anknuepfen kann. Die *Suche* laeuft aber weiterhin nur mit dem
Wortlaut der aktuellen Frage.

**Folge:** „Und wie lange gilt das?" findet fuer sich genommen wenig — die
entscheidenden Begriffe stehen in der vorherigen Frage.

**Moeglichkeiten:**

1. Die letzte Frage-Antwort-Runde an die Suchanfrage anhaengen. Billig, kein
   zusaetzlicher Modellaufruf, hilft aber nur manchmal.
2. Ein zusaetzlicher Modellaufruf, der die Folgefrage zu einer eigenstaendigen
   Suchanfrage umformuliert. Der uebliche Weg, kostet aber bei jeder Frage
   einen weiteren Aufruf.

**Warum noch offen:** Beides laesst sich erst sinnvoll beurteilen, wenn die
Chatoberflaeche steht und man sieht, wie Folgefragen tatsaechlich formuliert
werden. Vorher waere es eine Entscheidung ins Blaue.

**Nachgemessen am 2026-12-23.** Drei Bauteile, je eines pro Seite, jedes mit
eigenem Wartungsintervall und eigenem Preis. Die Preissaetze sind bis aufs
Bauteil gleich formuliert — es entscheidet also allein der Bauteilname, welcher
Abschnitt gemeint ist. Genau der fehlt in einer Folgefrage.

| Schritt | Ergebnis |
|---|---|
| „Wie oft muss das Druckventil gewartet werden?" | Beleg auf Seite 1, richtig |
| „Und was kostet der Austausch?" (Schwelle 0,25) | `no_relevant_passage` |
| Rangfolge dazu | S.2 0,2219 · S.2 0,2140 · S.1 0,2017 · S.3 0,2017 · S.1 0,1936 |
| Dieselbe Frage ohne Schwelle | „Der Austausch der Steuerplatine kostet 1250 Euro. [1]", Beleg auf Seite 2 |

Das falsche Bauteil steht also **oben** in der Rangfolge, nicht unten. Die
Mindestaehnlichkeit von 0,25 ist das Einzige, was diese Antwort verhindert —
und sie verhindert sie aus dem falschen Grund: nicht, weil die Stelle falsch
waere, sondern weil keine Stelle gut genug passt.

**Das ist die unangenehmste Sorte Fehler, die dieses System machen kann.** Eine
falsche Antwort mit einem echten Beleg, der sauber auf eine echte Stelle im
Dokument zeigt. Wer nachprueft, sieht dort tatsaechlich „1250 Euro" stehen. Nur
eben beim falschen Bauteil.

Festgehalten in `backend/tests/integration/test_folgefragen.py`: ein Test, der
die erste Frage absichert, und zwei mit `xfail(strict=True)` fuer die Luecke.
Wird die Umformulierung gebaut, schlagen sie als XPASS fehl und erzwingen, dass
jemand den Test anfasst. Die Luecke meldet sich dann von selbst.

**Breiter nachgemessen am 2026-12-28.** Zwölf Dialoge, fünf Strategien, zwei
Historienvarianten; vollständige Tabelle in
`docs/messungen/e21-folgefragen.md`. Die Dialoge decken explizite und implizite
Folgefragen ab, Pronomen, mehrdeutige Rückbezüge, Bezüge über mehrere Runden,
Themenwechsel, Rückkehr zu einem früheren Thema, Vergleichsfragen, eigenständige
Fragen trotz Historie und die Folgefrage auf eine falsch belegte Antwort. Eigene
Fixture mit vier Bauteilen, zwei davon mit gemeinsamem Wortstamm —
`folgefrage.pdf` blieb unangetastet, damit die Zahlen oben reproduzierbar
bleiben.

**Zuerst ein Messfehler, der die erste Auswertung wertlos machte.** Der erste
Lauf zeigte die Anreicherung weit vorn: 4 von 12 für den heutigen Zustand gegen
9 von 12 für die Anreicherung. Das war ein Artefakt des Doppels.
`HashingEmbeddings` ist Bag-of-Words, und eine längere Anfrage überlappt
mechanisch mit mehr Wörtern des Textes. Gemessen an *derselben* Textstelle:

| Anfrage | Wörter | Ähnlichkeit |
|---|---|---|
| nur die Frage | 7 | 0,2951 |
| mit einer Runde Vorgeschichte | 14 | 0,3904 |

Die feste Mindestähnlichkeit von 0,25 belohnt also jede Verlängerung der
Anfrage, unabhängig davon, ob sie besser trifft. Seitdem misst die Auswertung
zweimal: die Rangfolge ohne Schwelle (vergleichbar) und das Verhalten mit
Schwelle (so handelt die Anwendung).

**Danach kehrt sich das Bild um.** Erwartete Seite auf Rang 1, ohne Schwelle:

| Historie | S0 heute | S1 anreichern | S2a vereinigen | S2b RRF | S3 bedingt |
|---|---|---|---|---|---|
| H0 (beide Rollen, heute) | 9/12 | **7/12** | 8/12 | 8/12 | **10/12** |
| H1 (nur Nutzerfragen) | 9/12 | 9/12 | **11/12** | 9/12 | 10/12 |

> Auch diese Zahlen sind weniger fest, als sie aussehen: Sie stammen aus einem
> Lauf, und spätere Läufe desselben Codes wichen um bis zu einen Fall je Zelle
> ab. Grund und Spanne stehen in **F-32**.

**Die bedingungslose Anreicherung ist unterm Strich schlechter als nichts zu
tun.** Sie repariert genau die zwei Fälle, für die sie gedacht ist — implizite
Folgefrage und Pronomen — und bricht dabei vier, die heute funktionieren:
Themenwechsel, Rückkehr zu einem früheren Thema, eigenständige Frage trotz
Historie, und die Folgefrage nach einer falsch belegten Antwort. Möglichkeit 1
aus der Liste oben ist damit erledigt.

**Empfehlung: die bedingte Anreicherung (S3).** Nur anreichern, wenn der
Wortlaut der Frage nichts über der Mindestähnlichkeit findet.

> **Diese Empfehlung ist zurückgezogen.** Die Nachmessung mit dem echten
> Embedding-Modell (weiter unten, „Mit `text-embedding-3-small` nachgemessen")
> hat ihr die Grundlage entzogen: Die Bedingung von S3 trifft im Betrieb nie zu.
> Was in diesem Abschnitt steht, bleibt als Protokoll stehen — es zeigt, wie
> weit eine Messung unter dem lexikalischen Doppel tragen kann, nämlich nicht
> bis zu einer Empfehlung.

* 10 von 12 gegen 9 von 12 heute. Wichtiger als die eine Zahl ist das
  Verhältnis von Gewinn zu Schaden: S3 repariert zwei Fälle (implizite
  Folgefrage, Pronomen) und bricht **einen** (eigenständige Frage trotz
  Historie). Die bedingungslose Anreicherung repariert dieselben zwei und bricht
  **vier**. Der Grund liegt in der Bauart: Wo die Rohsuche über der Schwelle
  trägt, greift die Anreicherung gar nicht erst ein — und das ist in neun von
  zwölf Fällen so.
* Beim Beleg auf der erwarteten Seite: 8 von 12 gegen 4 von 12 heute.
* Von 12 Fällen gingen bisher 8 ohne Ergebnis aus („keine passende Stelle"),
  danach noch einer.
* Kosten: ein zweites Embedding, und nur in den Fällen, in denen heute ohnehin
  nichts herauskäme. **Kein zusätzlicher Chataufruf.** Möglichkeit 2 kostet
  einen — bei jeder Folgefrage, dauerhaft.

Die zwei Fehlschläge sind erklärbar. Der eine ist alt und nicht durch mehr
Zusammenhang zu heilen: Der Bezug liegt drei Runden zurück, angereichert wird
eine. Der andere ist der neue — eine eigenständige Frage, deren Rohsuche
zufällig unter der Schwelle bleibt; S3 reichert daraufhin an, obwohl die Frage
es nicht nötig hätte, und zieht sie auf die falsche Seite. **Das ist die
Schwäche der Bedingung**: Sie fragt „hat die Rohsuche etwas gefunden", nicht
„braucht diese Frage Zusammenhang". Eine Frage kann aus ganz anderen Gründen
unter der Schwelle liegen — zum Beispiel, weil sie kurz ist.

**S2a ist knapp besser, aber nur unter H1** (11/12). Das ist ein Hinweis, keine
Empfehlung: Der Vorsprung hängt an einem einzigen Fall, zwei nicht vergleichbare
Ähnlichkeitsmaße stehen dabei in einer Rangfolge nebeneinander, und es kostet in
*jeder* Frage ein zweites Embedding statt nur in den aussichtslosen.

**RRF bringt hier nichts** — 8/12 und 9/12, in beiden Historienvarianten nicht
besser als die einfache Zusammenführung über die Ähnlichkeit. Der erhoffte
Vorteil, von nicht vergleichbaren Ähnlichkeiten unabhängig zu sein, wiegt den
Nachteil nicht auf: RRF wirft weg, *wie gut* ein Treffer war. Als Versuch
abgeschlossen, nicht weiterverfolgt.

> **Auch das war falsch.** Mit echten Vektoren ist RRF die beste und als einzige
> gegen beide Historienvarianten stabile Strategie. Der Satz oben steht
> stellvertretend dafür, wie gründlich das Doppel in die Irre geführt hat: Der
> „erhoffte Vorteil" ist genau der, der sich dann eingestellt hat.

**Möglichkeit 2 bleibt bewusst unbewertet.** Nicht aus Bequemlichkeit: Die von
Hand umformulierte Idealfrage („Was kostet der Austausch des Druckventils?")
landet mit dem Doppel **unter** der Schwelle, weil sie kurz ist. Das Doppel kann
einen Vorteil der Umformulierung also gar nicht zeigen, nur ihren
Längennachteil. Gegen Möglichkeit 2 spricht unabhängig davon der Preis: ein
Chataufruf je Folgefrage, dauerhaft.

Der Halbsatz, echte Embeddings seien nicht messbar, weil `AGENTS.md` den Aufruf
einer kostenpflichtigen API ausschließt, war übrigens voreilig. Die Regel
verbietet, dass ein *automatisierter* Lauf bezahlt — nicht, dass man eine
Messung von Hand anstößt. Genau das tut jetzt der Marker `kostet`.

**Was die Messung nicht sagen kann.** Die Kennzahl „falsch belegte Aussage"
steht in jeder Zeile auf null — und das heißt hier *nicht* „tritt nicht auf".
Das Doppel antwortet immer mit einem wörtlichen Satz aus dem Block, den es
zitiert; behaupteter Wert und Beleg stimmen bauartbedingt überein. Der Fehler,
um den es in E-21 geht, ist mit diesem Werkzeug nicht beobachtbar. Aussagekräftig
ist stattdessen, ob der Beleg auf der erwarteten Seite liegt — bei einem echten
Modell wäre ein Beleg auf der falschen Seite genau die belegte Fehlaussage.

**Unabhängiger Nebenbefund:** Dieselbe Messung hat gezeigt, dass eine
Tatsachenbehauptung aus einer früheren Antwort auch dann im Prompt steht, wenn
die zugrunde liegende Quelle inzwischen neu eingelesen wurde und die Angabe dort
nicht mehr vorkommt. Festgehalten als **F-31**, mit dem Vorschlag, den Verlauf
nur noch aus den Wortmeldungen des Nutzers zu bauen. Die Messung hat diese
Variante als H1 mitgeführt; mit echten Vektoren ist sie der Trefferqualität
sogar deutlich zuträglich (siehe unten).

### Mit `text-embedding-3-small` nachgemessen, am 2026-12-28

Christophs Einwand gegen die Empfehlung oben: Zwölf Fälle unter einem
Bag-of-Words-Doppel tragen keine Aussage über das Retrieval des Produkts. Also
dieselben zwölf Dialoge noch einmal, durch denselben Code, nur mit echten
Vektoren im Index — `backend/tests/integration/test_eval_e21_echt.py`, Marker
`kostet`, abgewählt und nur von Hand aufzurufen. Gemessen hat der Lauf 49
bezahlte Einbettungen, also Bruchteile eines Cents. Geantwortet hat weiterhin
das Doppel: gemessen ist das Retrieval, nicht die Antwort.

Erwartete Seite auf Rang 1, zwölf Fälle. In Klammern der Wert des Doppels:

| Historie | S0 heute | S1 anreichern | S2a vereinigen | S2b RRF | S3 bedingt |
|---|---|---|---|---|---|
| H0 (beide Rollen) | 7 (8) | 7 (7) | 9 (8) | **11** (8) | 7 (10) |
| H1 (nur Nutzerfragen) | 7 (8) | 10 (9) | **11** (10) | **11** (9) | 7 (10) |

Die Klammerwerte schwanken um bis zu einen Fall je Zelle, die linken nicht: Drei
Läufe mit echten Vektoren ergaben dieselben Zahlen, drei mit dem Doppel wichen
von zwei früheren ab. Warum, steht in **F-32** — bei der Pronomenfrage haben 13
von 16 Chunks die Ähnlichkeit *exakt* null, und `match_chunks` sortiert ohne
zweites Ordnungskriterium. Ernst zu nehmen sind deshalb nur Unterschiede ab zwei
Fällen; genau die liegen bei S2b und S3 vor.

**Vier Felder weichen um mindestens zwei Fälle ab, und es sind genau die
beiden Strategien, um die es ging.** Das Doppel hat nicht ungenau gemessen,
sondern in die falsche Richtung. Drei Schlüsse von oben sind damit hinfällig:

1. **S3 hat im Betrieb keine Wirkung.** Seine Bedingung lautet „die Rohsuche
   findet nichts über der Mindestähnlichkeit" — und die trifft mit echten
   Vektoren nie zu. Gemessen, Fall für Fall:

   | | niedrigste Top-1-Ähnlichkeit der blanken Frage | Schwelle | S3 weicht aus |
   |---|---|---|---|
   | zwölf Fälle | **0,3408** | 0,25 | **0 von 12** |

   Der schlechteste Fall liegt noch um ein Drittel über der Schwelle, der beste
   bei 0,7846. S3 ist damit nicht „die vorsichtige Variante", sondern **exakt
   S0** — die Spalten sind Fall für Fall identisch. Unter dem Doppel sah das
   anders aus, weil dort acht von zwölf Rohsuchen unter der Schwelle blieben.
   Die Empfehlung beruhte also auf einer Eigenschaft des Messwerkzeugs, nicht
   auf einer des Produkts.

2. **Die bedingungslose Anreicherung ist nicht schlechter als nichts zu tun.**
   Unter H0 gleichauf (7 zu 7), unter H1 klar besser (10 zu 7). Der gemessene
   Schaden von vier gebrochenen Fällen war ein Artefakt des Doppels.

3. **RRF ist die beste Strategie, nicht die nutzlose.** 11 von 12 unter *beiden*
   Historienvarianten — als einzige. Genau das, wofür es gedacht war: Es
   vergleicht Ränge statt Ähnlichkeiten und ist deshalb unempfindlich dagegen,
   dass zwei verschiedene Suchanfragen verschieden hohe Werte liefern.

**Ein vierter Befund stützt F-31 von einer ganz anderen Seite.** H1 — Verlauf nur
aus Nutzerfragen — ist mit echten Vektoren nicht neutral, sondern besser: S1
+3 Fälle, S2a +2, S2b ±0, und keine Strategie wird schlechter. Die Maßnahme aus
F-31, die dort mit der Konsistenz begründet ist, zahlt sich hier ein zweites Mal
aus. Die Begründungen bleiben getrennt, wie Christoph es verlangt hat — aber sie
zeigen in dieselbe Richtung.

**Daraus folgt die Entscheidung: S2b, die Zusammenführung über RRF.** Zwei
Suchen, die blanke Frage und die um den Verlauf angereicherte, zusammengeführt
über `1/(60+Rang)`, gekürzt auf dasselbe `retrieval_top_k`. Festgehalten oben im
Kopf dieses Eintrags.

* 11 von 12 gegen 7 von 12 heute, und zwar **unabhängig davon, wie E-21 und
  F-31 über die Historie entscheiden.** Das ist der Hauptgrund: Die Entscheidung
  über H steht noch aus, und S2b ist die einzige Strategie, die sie nicht
  vorwegnehmen muss.
* S2a ist unter H1 gleichauf (11), fällt unter H0 aber auf 9 zurück. Wer S2a
  nimmt, entscheidet damit zugleich über die Historie — zwei Fragen in einer.
* Kosten: ein zweites Embedding je Frage mit Verlauf, rund 20 Token. Kein
  Chataufruf. Das ist teurer als S3, dessen Bedingung aber nie greift — der
  scheinbar billigere Weg kauft schlicht nichts.
* Gegen S0 bleiben: F05 (Bezug drei Runden zurück, angereichert wird eine).

**Und was diese Zahlen wiederum nicht tragen.** Es bleiben zwölf Fälle, eine
Fixture, ein Embedding-Modell, und geantwortet hat das Doppel. Die Umkehrung
oben ist selbst die beste Mahnung: Eine Empfehlung aus dieser Messung ist eine
begründete Wahl, keine erwiesene. Was sie **ausschließt**, ist belastbarer als
das, was sie empfiehlt — dass S3 nichts bewirkt, hängt an einer einzigen Zahl
(0,3408 gegen 0,25) und nicht an einer Rangfolge.

### Umgesetzt am 2026-12-28

`angereicherte_anfrage`, `fuse_rrf` und die Konstante `RRF_K = 60` liegen in
`app/rag/retrieval.py`; `search_chunks` ist unverändert geblieben und weiß von
der Zusammenführung nichts. Zusammengesetzt wird in `chat.ask`: Der Verlauf wird
jetzt **vor** der Suche gelesen, weil aus ihm die zweite Anfrage entsteht.

**Ohne Verlauf bleibt alles beim Alten** — eine Frage, ein Embedding, eine
Suche. Der Handler vergleicht dafür die angereicherte Anfrage mit dem Wortlaut;
sind sie identisch, gibt es keinen zweiten Durchgang. Das ist nicht nur eine
Ersparnis: Es hält die Zusicherung, dass die erste Frage eines Notizbuchs
denselben Weg nimmt wie vorher.

Die beiden `xfail`-Marken sind weg. Sie haben getan, wofür sie da waren — als
die Umsetzung griff, schlugen sie ins Gegenteil um und haben sich mit
`XPASS(strict)` gemeldet. Geprüft wird jetzt:

| | |
|---|---|
| Die Folgefrage trifft das richtige Bauteil | `test_folgefrage_bleibt_beim_bauteil` |
| Ohne Verlauf genau ein Embedding, eine Suche | zählender Test am echten Ablauf |
| Mit Verlauf genau zwei, nicht drei | derselbe, über die Differenz gemessen |
| RRF rechnet richtig (Gleichstand, Budget, Dubletten, Wirkung von `k`) | 13 Unit-Tests ohne Datenbank |

**Was ausdrücklich nicht behoben ist:** Die Rohsuche mit dem blossen Wortlaut
der Folgefrage bevorzugt weiterhin das falsche Bauteil. Ein eigener Test hält
das fest, damit aus „die Anwendung antwortet richtig" nicht „die Suche trifft
richtig" gelesen wird. Schlägt dieser Test eines Tages um, ist der zweite
Suchlauf neu zu begründen statt mitzuschleppen.

347 ausgeführte Tests, 7 abgewählt (die Messungen), **keine `xfail` mehr**.
Sieben Mutationsproben, jede einzeln rot an der erwarteten Stelle.

**F-31 und F-32 blieben unangetastet.** Der Verlauf wird weiter aus beiden
Rollen gebaut, und `match_chunks` hat weiterhin kein zweites
Ordnungskriterium.

**Drei Dinge bleiben ausdrücklich getrennt** — keines davon wird nebenbei
miterledigt:

| | |
|---|---|
| **E-21** (dieser Eintrag) | entschieden: S2b. Umsetzung offen. |
| **F-31** — Historie nur aus Nutzerfragen | eigenständige Entscheidung, offen. Dass H1 der Trefferquote nützt, ist ein Nebenbefund und kein Grund, die Historienbehandlung im Zuge von E-21 zu ändern. |
| **F-32** — zweites Ordnungskriterium in `match_chunks` | sinnvoll, aber eine Migration. Nicht in diesem Branch. |

**Und hier ist Schluss mit Messen.** Man könnte zehn weitere PDFs nehmen,
hundert Fragen formulieren und drei Embedding-Modelle vergleichen. Das Ziel ist
ein NotebookLM-Klon als Bewerbungsaufgabe, kein eigenes Retrieval-Framework. Die
Datenlage trägt eine begründete Wahl; mehr soll sie nicht tragen.

### Revidiert am 2026-12-31: Möglichkeit 2 kommt dazu

Anlass ist die Frage „Welche Informationen gibt es zum Baufortschritt in den
jeweiligen Jahren?" nach „Welche Berichte erwähnen Stuttgart 21?". Die Antwort
überging 2024, obwohl der Bericht dazu eine Stelle hat.

Das Modell formuliert die Folgefrage für die Suche aus. Das Ergebnis ersetzt den
Wortlaut in der ersten der beiden Suchen; die angereicherte Suche und die
Zusammenführung über RRF bleiben. Beantwortet und gespeichert wird die Frage, wie
sie gestellt wurde. Scheitert das Ausformulieren, wird mit dem Wortlaut gesucht.
Messung: [e21-ausformulieren.md](messungen/e21-ausformulieren.md).

* **Dafür:** Im gemeldeten Gespräch steht 2024 in 10 von 10 Antworten statt in
  keiner. „Und wie sah es ein Jahr später aus?" ist 9 von 9 statt 0 von 9 Mal
  richtig; vorher kam dort meist das falsche Jahr mit gültigem Beleg.
* **Dagegen:** Rund eine Sekunde und ein Modellaufruf mehr je Folgefrage. In den
  zwölf Dialogen oben ändert sich nichts, dort trifft S2b mit echten Antworten
  im Verlauf schon 12 von 12.

### Ergänzt am 2026-12-31: keine zweite Suche bei eigenständigen Fragen

Nach der Entscheidung oben gefunden. Wechselte der Nutzer das Thema, suchte die
angereicherte Anfrage weiter nach dem alten und verdrängte die richtigen
Textstellen. Das lag an S2b und bestand seit dem 2026-12-28; das Ausformulieren
allein behob es nicht.

Deshalb gilt jetzt: Gibt das Modell die Frage unverändert zurück, ist sie
eigenständig, und die angereicherte Suche entfällt. Missglückt das Ausformulieren,
laufen weiter beide Suchen. Fünf Fragen nach einem Themenwechsel, je zehn Antworten:
22 von 50 richtig mit S2b, 20 mit der Entscheidung oben, **42 mit der Ergänzung**.
Bei den Folgefragen ging keine Textstelle verloren.

**Was bleibt:** Manchmal ergänzt das Modell das alte Thema, wo es nicht hingehört.
„Wer führt den Vorstand seit Oktober 2025?" war vorher 10 von 10 Mal richtig, jetzt 7.

**Im Video in einem Satz:** _(von mir)_

---

## E-22 — Das Tageslimit wird serverseitig durchgesetzt, in einem gleitenden Fenster

**Status:** entschieden am 2026-12-23

**Lage:** `MAX_QUESTIONS_PER_DAY=50` stand in der `.env.example` und sonst
nirgends. Die Variable war nicht einmal in der Konfigurationsklasse — eine
Obergrenze, die niemand durchsetzt, ist Deko. Die Kosten dieser Anwendung
entstehen aber genau hier: je Frage ein Embedding und ein Modellaufruf.

**Entscheidung:**

1. Gezaehlt wird **vor** dem Einbetten, nicht erst vor dem Chatmodell. Das
   Embedding ist bereits ein bezahlter Aufruf; ein 429 danach kostet Geld.
2. Gezaehlt wird ueber ein **gleitendes Fenster von 24 Stunden**, nicht ab
   Mitternacht. Sonst waeren um 23:59 und um 00:01 zusammen 100 Fragen
   moeglich, in zwei Minuten — genau der Fall, gegen den die Grenze schuetzt.
3. Gezaehlt wird ueber den **Nutzer-Client**, also ueber RLS. Ueber den
   Service-Client gezaehlt traefe die Grenze alle zusammen, und ein einzelner
   Nutzer koennte den Dienst fuer alle abschalten.
4. Die Antwort ist ein `429` mit `Retry-After` — berechnet aus dem Zeitpunkt,
   zu dem die aelteste gezaehlte Frage aus dem Fenster faellt.

**Nachtrag 2026-12-31** · *von Christoph am 2027-01-01 bestaetigt* — Punkt 3
gilt nicht mehr. Gezaehlt wird in der Tabelle `verbrauch`, je Nutzer-ID aus dem
geprueften Token, weil sich der alte Zaehler durch Loeschen und durch
gleichzeitige Fragen umgehen liess (F-64). Neu sind drei Werte: 50 Uploads am
Tag, 8000 Textstellen je Dokument und 4000 Token je Modellantwort. Eine
gescheiterte Frage zaehlt mit.

**Wie geprueft:** Nicht nur der Status, sondern dass **kein Aufruf hinausgeht**.
Die Modellzugaenge werden im Test durch Doubles ersetzt, die beim Aufruf
scheitern. Verschiebt man die Pruefung hinter das Einbetten, wird genau dieser
Test rot — nachgeprueft.

**Nebenbei behoben:** Eine Frage aus lauter Leerzeichen meldete „Die Frage ist
zu lang". Jetzt gibt es `question_empty`, und die Laengenpruefung liegt im
Handler statt in der Pydantic-Validierung, damit die Fehlerform ueberall
dieselbe ist.

**Im Video in einem Satz:** _(von mir)_

---

## E-23 — Eine abgebrochene Verarbeitung loest sich beim Nachfragen selbst

**Status:** entschieden am 2026-12-23

**Lage:** Das Einlesen laeuft als Hintergrundaufgabe im selben Prozess. Stirbt
der Prozess mittendrin — Neustart, Deployment, OOM —, bleibt die Quelle in
`processing` stehen. Niemand setzt ihren Status mehr: Die Aufgabe, die das tun
wuerde, ist gerade gestorben. Die Oberflaeche zeigte dann endlos „wird
verarbeitet", und aus dem Zustand fuehrte nur ein Datenbankeingriff heraus.

**Entscheidung:** Die Statusabfrage selbst gibt haengende Quellen frei. Wer
`GET /api/sources/{id}` oder die Quellenliste abruft, loest den Zustand auf:
Steht die Quelle laenger als `INGESTION_TIMEOUT_SECONDS` (zehn Minuten) in
`pending` oder `processing`, wird sie auf `failed` mit
`ingestion_interrupted` gesetzt. Dazu ein Endpunkt
`POST /api/sources/{id}/reingest`, der aus `failed` heraus erneut einliest —
ohne neuen Upload, die Datei liegt ja im Storage.

**Verworfene Alternative:** Ein Hintergrunddienst, der regelmaessig aufraeumt.
Braeuchte einen zweiten Prozess oder einen Scheduler fuer einen Fall, der
selten eintritt. Der Preis der gewaehlten Loesung: Eine Quelle, die niemand
abfragt, wird auch nicht befreit — was niemanden stoert, weil es dann auch
niemanden gibt, den der Zustand aufhaelt.

**Worauf es ankam:** Die Frist darf nicht zu knapp sein. Zehn Minuten, nicht
zehn Sekunden — ein laufendes Einlesen mit 200 Seiten ist sonst der Normalfall
fuer einen Abbruch. Der Test dazu grenzt ausdruecklich **nach oben** ab: Eine
Quelle, die seit einer Sekunde in Arbeit ist, bleibt in Arbeit. Entfernt man
die Fristpruefung, wird genau dieser Test rot.

**Zweites, kleineres Ergebnis:** Die Oberflaeche fragt nach einem Neuladen
wieder nach dem Status. Vorher hing das Abfragen am Upload-Vorgang — und den
gab es in einer frisch geladenen Seite nicht.

**Im Video in einem Satz:** _(von mir)_

---

## E-24 — Alte Belegziffern verlassen den Prompt

**Status:** entschieden am 2026-12-23

**Lage:** Der Gespraechsverlauf wandert in den Prompt, Belegziffern inklusive.
Die Nummerierung gilt aber immer nur fuer *einen* Durchgang: `[2]` ist die
zweite Textstelle, die zu dieser Frage gefunden wurde. Im naechsten Durchgang
wird neu nummeriert, und `[2]` ist eine andere Stelle.

**Das Problem:** Uebernimmt das Modell die Ziffer aus der vorigen Antwort — und
das liegt nahe, im Gespraech geht es ja um dieselbe Sache —, loest die Anwendung
sie gegen die **neue** Trefferliste auf. Ergebnis: eine sauber gesetzte
Markierung an der falschen Stelle. Der Zitatvertrag faengt das nicht ab, im
Gegenteil: Die Ziffer *ist* formal gueltig. Dass sie gueltig ist, macht es
schlimmer.

**Entscheidung:** `ohne_belegmarker` entfernt Belegziffern aus allem, was aus
frueheren Durchgaengen in den Prompt geht — beide Rollen. Auch aus der aktuellen
Frage: Eine von Hand eingetippte `[2]` ist derselbe stehengebliebene Verweis.
Die Ziffern **vor** den uebergebenen Textstellen bleiben selbstverstaendlich;
ohne sie koennte das Modell gar nicht belegen.

**Wie geprueft:** Zwei Durchgaenge am Stueck mit einem Modelldouble, das die
Ziffer aus dem Verlauf uebernimmt. Im ersten Durchgang meint `[2]` das
Wartungsintervall, im zweiten den Preis eines anderen Bauteils. Ohne die
Bereinigung entsteht der Beleg auf das falsche Bauteil; mit ihr findet das
Double nichts zum Uebernehmen und die Anwendung meldet „kein gueltiger Beleg".
Baut man die Bereinigung aus, werden vier Tests rot — nachgeprueft.

**Nebenbei:** Der Kommentar in `answer.py` behauptete, eine erfundene
Quellenangabe koenne „gar nicht erst entstehen". Das stimmt so nicht und stimmte
nie. Zugesichert ist: Jede Markierung zeigt auf eine Textstelle, die dem Modell
*bei dieser Frage* vorlag. **Nicht** zugesichert ist, dass diese Stelle die
Aussage traegt — das Modell kann `[1]` unter einen Satz setzen, der so nicht in
`[1]` steht. Dagegen hilft allein, dass der Beleg anklickbar ist und die
Markierung genau dorthin fuehrt. Der Kommentar sagt das jetzt.

**Im Video in einem Satz:** _(von mir)_

---

## E-25 — Supabase-Clients werden wiederverwendet

**Status:** entschieden am 2026-12-23

**Lage:** `user_client()` rief bei jeder Anfrage `create_client()` auf. Das baut
intern gleich mehrere Clients auf — PostgREST, Auth, Storage, Realtime,
Functions —, jeden mit eigenem Verbindungspool. Eine einzelne Frage legte drei
solcher Saetze an, das Statuspolling der Oberflaeche einen pro Sekunde. Keine
Verbindung wurde wiederverwendet.

**Entscheidung:** Ein Client **je Token**, in einem LRU-Speicher mit 32
Plaetzen. Der Service-Client wird einmal je Prozess gebaut.

**Ausdruecklich verworfen:** Ein gemeinsamer Client, dessen
`Authorization`-Kopfzeile pro Anfrage gesetzt wird. FastAPI fuehrt synchrone
Endpunkte in einem Threadpool aus; zwei gleichzeitige Anfragen kaemen sich beim
Umsetzen der Kopfzeile ins Gehege, und eine Anfrage liefe dann unter dem Token
einer anderen Person. Das waere aus einem Leistungsproblem ein
Sicherheitsproblem gemacht. Ein Client je Token kann das nicht: Sein
`Authorization` steht beim Bauen fest und wird nie veraendert.

**Im Video in einem Satz:** _(von mir)_

---

## E-26 — Der Ausstellungszeitpunkt eines Tokens wird nicht geprueft

**Status:** entschieden am 2026-12-24

**Lage:** Supabase stempelt `iat` mit der Uhr seines Containers, geprueft wurde
es gegen die Uhr des API-Prozesses. Stehen die beiden auseinander — unter WSL2
springt die Uhr sogar rueckwaerts —, dann gilt ein gerade erst ausgestelltes
Token als „noch nicht gueltig". Beobachtet wurde das nicht nur im Testlauf: Im
Browser kam nach erfolgreicher Anmeldung dreimal `401` zurueck, und die Seite
zeigte „Nicht angemeldet." auf einem Notizbuch des angemeldeten Nutzers. Das
kann einem Pruefenden genauso passieren. Hergang in F-11.

**Entscheidung:** `verify_iat` aus. `iat` sagt nur, *wann* das Token entstanden
ist, nicht wie lange es gilt. Dass es echt ist, sagt die Signatur; wie lange es
gilt, sagen `exp` und `nbf`; fuer wen es gilt, sagen `aud` und `iss`. Alle vier
bleiben geprueft, ebenso bleibt `exp` Pflichtfeld.

**Ausdruecklich verworfen:** Ein pauschales `leeway`. Es haette dieselbe
Toleranz auch auf `exp` gelegt und damit abgelaufene Token verlaengert — aus
einem Uhrenproblem waere ein Sicherheitsproblem geworden. Das ist keine
Mutmassung: Setzt man `leeway=600` statt der Option, wird
`test_abgelaufenes_token_ergibt_401` rot, ein Test, der vorher schon da war.

**Was dagegen *nicht* folgt:** Dass Zeitpruefungen generell weicher werden
duerfen. Zwei der drei neuen Tests grenzen nach oben ab, damit die Lockerung
genau an dieser einen Stelle bleibt.

**Im Video in einem Satz:** _(von mir)_

---

## E-27 — Zwei Bereiche statt drei, und das Dokument zeigt sich ungefragt

**Status:** entschieden · *Vorschlag umgesetzt am 2026-12-27, von Christoph
am 2026-12-30 bestaetigt*

**Lage:** Die Notizbuchseite hatte drei Spalten — Quellen, Unterhaltung,
Fundstelle. Die Quellenliste ist aber nur eine Handvoll Zeilen Metadaten und
kostete eine ganze Spalte; das Dokument behielt rund 40 Prozent der Breite, zu
wenig fuer eine A4-Seite. Die Fundstelle blieb ausserdem leer, bis jemand auf
eine Belegziffer klickte — man konnte das hochgeladene PDF also gar nicht
lesen, nur nachschlagen.

**Entscheidung (vom Entwickler am 2026-12-27 so beantwortet):**

1. Zwei Bereiche. Quellen und Fundstelle liegen zusammen im Dokumentbereich,
   weil beides dieselbe Frage beantwortet: welches Dokument sehe ich gerade.
2. Das Dokument oeffnet sich von selbst, **wenn genau eine Quelle bereit ist**.
   Bei mehreren wird gewaehlt. *Seit E-38 zusaetzlich erst, wenn nichts mehr
   hochgeladen oder eingelesen wird.*
3. Die Unterhaltung bekommt Messenger-Geometrie — Blasen links und rechts —,
   aber die Farben der Anwendung, kein fremdes Messenger-Gruen.

**Warum nicht bei jeder Quellenzahl automatisch:** Jede Datei, die hier
ungefragt aufginge, ist ein vollstaendiger Download. Bei einem Notizbuch mit
mehreren grossen PDFs waere das Oeffnen der Seite teurer als alles, was man
darin tut. Bei genau einer Quelle gibt es dagegen nichts zu entscheiden.

**Ungeprueft:** Ob pdf.js ueber die Signed URLs des Storage Range-Requests
nutzt und damit nur die gebrauchten Bytes holt, ist nicht gemessen. Trifft es
zu, faellt der Einwand oben weitgehend weg und Punkt 2 koennte grosszuegiger
ausfallen.

**Offen bleibt:** Ob der Betrachter die Seite auf die Spaltenbreite skalieren
soll. Heute rendert er mit Zoom 1; in der breiten Spalte bleibt links und
rechts Rand stehen. Eine Anpassung an die Breite braucht einen ResizeObserver
und erneutes Zeichnen bei jeder Fensteraenderung — nicht viel Code, aber
Zustand, den es heute nicht gibt.

**Im Video in einem Satz:** _(von mir)_

---

## E-28 — Deployment-Artefakte: ein Image, ein Worker, und der Anbieter wird abgefragt

**Status:** entschieden · *Vorschlag umgesetzt am 2026-12-27, von Christoph
am 2026-12-30 bestaetigt*

**Lage:** E-09 hatte den Weg festgelegt -- ein Container, FastAPI liefert das
Angular-Bundle, Caddy davor. Gebaut war davon noch nichts: `main.py` kannte nur
die API. Dieses Arbeitspaket legt die Artefakte an (Dockerfile, `compose.yaml`,
Caddyfile) und haengt die Auslieferung ein. In Betrieb ist nichts.

**Drei Festlegungen darin, die ueber E-09 hinausgehen:**

1. **Ein Uvicorn-Worker.** Das Einlesen laeuft als Background-Task im selben
   Prozess. Mehrere Worker brechen daran nichts -- der Zustand liegt in der
   Datenbank --, aber der Container saehe nach einer Skalierung aus, die er
   nicht hat.
2. **`compose.yaml` setzt `LLM_PROVIDER=openai` fest.** Damit kann kein `fake`
   aus einer kopierten Entwicklungs-`.env` unbemerkt in die Produktion wandern.
   Der Preis: Ein Browserlauf gegen Compose riefe das kostenpflichtige Modell.
3. **`/api/config` nennt den Anbieter.** Das ist die Folge von Festlegung 2 und
   kein Zufall: Ein Browserlauf gegen eine schon laufende Instanz konnte sonst
   nicht feststellen, ob er gerade abgerechnet wird. Gefragt wird die
   Gegenstelle, nicht die eigene Umgebung -- ein Flag im Testaufruf waere aus
   einer Shell in die naechste gewandert, wie schon bei `PRUEFKONTEN_ZIEL`.
   Hergeleitet aus einem eigenen Fehler, siehe F-24.

**Kein Vorgabewert fuer das Bundle-Verzeichnis.** `FRONTEND_DIST` ist entweder
gesetzt oder die Anwendung bleibt eine reine API. Ein Vorgabewert auf
`frontend/dist/...` machte das Verhalten davon abhaengig, ob jemand zufaellig
einmal `ng build` aufgerufen hat.

Dass die Variable in der `.env`-Vorlage **auskommentiert** steht und nicht leer
zugewiesen, ist kein Schoenheitsfehler: Eine leere Zuweisung wandert ueber
`env_file` in den Container und sticht dort die `ENV` des Images. Der Container
antwortet dann auf `/api/health` mit 200 und liefert trotzdem keine
Oberflaeche aus. `compose.yaml` nagelt den Wert deshalb zusaetzlich fest. Siehe
F-25.

**Offen bleibt:** Die Produktivinstanz, der Hostname und die beiden
Pruefkonten darauf -- siehe E-12.

**Was dieses Arbeitspaket an AP 13 abgegeben hat** (Entscheidung vom
2026-12-27, waehrend der Durchsicht):

1. **Die CI baut das Image nicht.** Ein Dockerfile, das niemand baut, rostet.
   Alle acht Befunde dieses Pakets kamen aus der Durchsicht, nicht aus der
   Pipeline -- die war durchgehend gruen.
2. **`modellanbieterPruefen` wird aus dem `globalSetup` herausgeloest und
   bekommt eigene Faelle:** leer, Leerzeichen, `fake`, `FAKE`, `openai`, nicht
   erreichbar. Die Sperre haengt heute an einer `if`-Bedingung, die kein Test
   abdeckt; belegt wurde sie jedes Mal von Hand gegen einen Container oder
   einen toten Port. Dreimal hatte sie ein Loch, einmal davon entstand beim
   Stopfen des vorigen (F-24). Testmechanik ist Produktionscode -- siehe F-09.
3. Dazu die ohnehin fehlenden **Frontend-Unit-Tests**: Es gibt bis heute keine
   einzige `.spec.ts` unter `frontend/src`, obwohl die Teststrategie in
   `discovery.md` Abschnitt 11 Vitest dafuer vorsieht.

**Erledigt:** Punkt 1 in AP 13b (Job `image`), Punkt 3 in AP 13a (27 Faelle in
`frontend/src/app/core/`), Punkt 2 in AP 13c — dazu `auth.ts`, das als einziges
Stueck des Kerns noch ohne Tests war. Wie die Trennung der beiden Testlaeufer
dafuer aussieht, steht in E-29.

**Nachtrag (2026-12-30): Caddy kommt in diesem Eintrag noch vor, im Projekt
nicht mehr.** Die Lage oben gibt den Stand von E-09 wieder -- ein Container,
Caddy davor --, und das Arbeitspaket legte entsprechend einen `Caddyfile` an.
Noch am selben Tag wurde E-09 revidiert: Es ist der nginx des Hosts, und der
`Caddyfile` samt Caddy-Dienst ist dabei wieder entfallen. Die Revision steht
bei E-09; hier bleibt der urspruengliche Wortlaut stehen, weil ein Logbuch den
Stand seines Tages festhaelt und nicht rueckwirkend aufgeraeumt wird.

**Im Video in einem Satz:** _(von mir)_

---

## E-29 — Testmechanik laeuft im Unit-Lauf mit, getrennt durch die Dateiendung

**Status:** entschieden · *Vorschlag umgesetzt am 2026-12-28, von Christoph
am 2026-12-30 bestaetigt*

**Lage:** `modellanbieterPruefen` ist die Sperre, die verhindert, dass ein
Browserlauf gegen eine fremde Instanz das kostenpflichtige Modell befragt. Sie
lag im `globalSetup` von Playwright und war dort nicht pruefbar: Das laeuft nur
als Teil eines Browserlaufs, und der braucht eine Supabase-Instanz. Belegt wurde
sie jedes Mal von Hand, gegen einen Container oder einen toten Port — also genau
so oft, wie jemand daran dachte. Dreimal hatte sie ein Loch, eines davon entstand
beim Stopfen des vorigen (F-24).

**Entscheidung:** Die Funktion zieht nach `frontend/e2e/modellanbieter.ts` und
bekommt dreizehn Faelle daneben. Welcher Laeufer eine Datei nimmt, entscheidet
die Endung: `.spec.ts` gehoert Playwright (`testMatch`), `.test.ts` dem
Unit-Lauf (`include: ['**/*.spec.ts', '../e2e/**/*.test.ts']`).

**Was dagegen sprach, und warum es trotzdem so ist:**

- *Ein zweiter Testlaeufer mit eigener Vitest-Konfiguration* waere die saubere
  Trennung gewesen — Node-Code zum Node-Laeufer. Das haette eine zweite
  Konfiguration gekostet, ein zweites npm-Skript, einen zweiten CI-Schritt und
  einen zweiten Waechter davor. Gemessen: Der vorhandene Lauf findet die Datei
  mit einer Zeile.
- *Die Funktion nach `src/` verschieben* haette den Import ohne `../` erlaubt,
  aber Harnischcode in das Anwendungsverzeichnis gelegt. Was im Bundle landen
  kann, gehoert nach `src`; was nur im Testlauf lebt, nicht.
- *Beide Laeufer auf `.spec.ts`* geht nicht. Playwrights Voreinstellung
  (`**/*.@(spec|test).?(c|m)[jt]s?(x)`) greift auch nach `.test.ts`, also muss
  eine der beiden Seiten ausdruecklich eingeschraenkt werden. Eingeschraenkt
  wurde Playwright, weil seine Voreinstellung die breitere ist.

**Der Preis, und was dagegen steht:** `include` zeigt mit `../e2e` aus dem
Quellverzeichnis heraus; die Option ist als „relativ zum source root"
dokumentiert, das ist also nicht ihr vorgesehener Gebrauch. Faellt die
Faehigkeit weg — andere Angular-Version, geaenderte Voreinstellung —,
verschwinden die dreizehn Faelle lautlos. **Gemessen:** mit auf `src`
beschraenktem `include` laufen 41 statt 54 Tests, `ng test` meldet Exit-Code 0,
und der vorhandene Waechter sagt „41 Tests ausgefuehrt." Er zaehlt, er weiss
nicht, was fehlen koennte. Die CI sieht deshalb ausdruecklich nach, ob die Datei
im Bericht steht; die Gegenprobe mit entferntem `include` laesst diesen Schritt
fehlschlagen. Dieselbe Familie wie F-20, F-28 und F-29 — ein Lauf, der weniger
prueft als gedacht, sieht aus wie ein Lauf, der alles geprueft hat.

---

## Was ich bewusst *nicht* getan habe

Für das Gespräch oft wertvoller als die Liste dessen, was ich gebaut habe:

- **Kein eigener Vektorstore, keine Vektor-Datenbank daneben.** pgvector im selben Postgres reicht und hält die Daten konsistent.
- **Kein eigenes Auth.** Wird als Sicherheitskriterium bewertet — genau deshalb nicht selbst bauen.
- **Keine Chain-Abstraktion über drei Schritte.** Hätte Debugging und Tests erschwert.
- **Kein LangChain-Vektorstore.** Sein Schema hätte gegen die RLS-Architektur gearbeitet.
- **Keine Features über die Anforderungsliste hinaus.** Siehe E-13.
- **Kein Queue-System, kein Celery, kein Redis.** Ein Statusfeld und ein Background-Task reichen für die Ingestion-Größenordnung.
- **Keine Microservices.** Ein Container, zwei klar getrennte Schichten.
- **Kein HNSW-Index.** Siehe E-16 — bei dieser Datenmenge wäre er langsamer und ungenauer.
- **Kein AGPL-Code.** Siehe E-15 — die Lizenz war hier das Auswahlkriterium, nicht die Geschwindigkeit.

---

## Mögliche Rückfragen im Gespräch

Hier die Antworten vorformulieren — und zwar so, dass ich sie frei sprechen kann.

| Frage | Mein Ansatz |
|---|---|
| „Warum FastAPI, wenn Supabase doch Edge Functions hat?" | → E-02. Mit der Zahl antworten, nicht mit der Vorliebe. |
| „Woher weißt du, dass die Zitate echt sind?" | → E-04. Auf *strukturell unmöglich* hinaus, nicht auf *validiert*. |
| „Wie verhinderst du, dass ein Nutzer fremde Notebooks sieht?" | Zwei Schichten: RLS in der Datenbank und explizite Prüfung in der API. Dazu eine eigene Testsuite nur für RLS. |
| „Warum LangChain, wenn du den halben Funktionsumfang nicht nutzt?" | → E-03. Pro Baustein begründen. |
| „Was passiert bei einem kaputten PDF?" | Fehlercode, verständliche Meldung, Quelle auf `failed`, Test dafür. Siehe Fehlertabelle in der Discovery. |
| „Wie teuer wird das im Betrieb?" | Rate Limits pro Nutzer, harte Obergrenzen für Seiten, Chunks, Kontextgröße und Antwort-Tokens. |
| „Was würdest du als Nächstes bauen?" | Hybrid-Suche und Reranking für bessere Trefferqualität, Direktupload für größere Dateien, OCR. Bewusst außerhalb des MVP. |
| „Was hat am längsten gedauert?" | _(nach der Implementierung ehrlich eintragen — nicht vorher erfinden)_ |
| „Wo hat dich der Agent in die Irre geführt?" | _(während der Umsetzung mitschreiben; diese Frage kommt fast sicher, und eine ehrliche Antwort ist mehr wert als „lief alles glatt")_ |

---

## Notizen während der Umsetzung

Interessante Fehler werden in [fundstuecke.md](fundstuecke.md) protokolliert —
mit Symptom, Ursache und Lehre. Hier nur, was dort nicht hineinpasst.

- _(laufend ergänzen)_

---

## E-30 — Die Seitengrenze steigt von 200 auf 400

**Status:** entschieden · *Von Christoph am 2026-12-28 angewiesen, der
Eintrag am 2026-12-30 bestaetigt*

**Lage:** 200 Seiten standen seit der Discovery als Startwert (Frage 7). Sie
waren faktisch die Absicherung gegen einen Speicherengpass: Ohne
`page.close()` hielt pdfplumber jede angefasste Seite im Cache, und ein
Geschaeftsbericht mit 318 Seiten trieb den Serverprozess auf 3,2 GB. Dieser
Grund ist mit F-35 entfallen.

**Entscheidung:** `MAX_PAGES_PER_PDF` steht auf 400.

**Die Begruendung, die *nicht* traegt:** Der Browsertest nennt eine Fundstelle
auf Seite 180, und daraus liesse sich auf uebliche Dokumentlaengen schliessen.
Das waere ein Zirkelschluss: `gross.pdf` ist eine selbst erzeugte Fixture mit
200 Seiten, und die 180 wurde gewaehlt, um zu belegen, dass der Betrachter
nicht alle Seiten rendert -- sie musste nur weit hinten liegen. Ueber die
Praxis sagt die Zahl nichts.

**Die Begruendung, die traegt:**

- *Der Anlass aus der Praxis:* Der Geschaeftsbericht der Deutschen Bahn, den
  Christoph tatsaechlich hochladen wollte, hat 318 Seiten bei 8 MB. 400 deckt
  ihn mit 26 Prozent Luft.
- *Fremde Erhebungen zur Groessenordnung:* FTSE-350-Geschaeftsberichte lagen
  in EYs Durchsicht 2016/17 im Mittel bei 186 Seiten, US-amerikanische 10-K
  bei rund 152. 400 liegt also beim Doppelten des Mittels. (Beides keine
  aktuellen oder direkt vergleichbaren Zahlen -- als Groessenordnung
  brauchbar, als Zusicherung nicht.)
- *Der gemessene Preis:* Ein Dokument mit 400 Seiten und 16 MB, viel
  Vektorgrafik, am laufenden System: **75,9 Sekunden**, Speicherspitze
  **629 MB**. Waehrend der gesamten Lesephase steht der Speicher **still**
  (404 MB ueber alle 400 Seiten) -- der Zuwachs entsteht erst beim Schreiben
  der Chunks.

**Warum nicht hoeher:** Der begrenzende Faktor ist nicht mehr der Speicher
waehrend des Lesens, sondern zweierlei:

1. *Die Dauer.* 76 Sekunden gelten mit dem Testdoppel fuer die Einbettung. Mit
   einem echten Anbieter kommen rund 60 API-Aufrufe fuer etwa 3800 Textstellen
   hinzu -- realistisch zwei Minuten. Das ist nur deshalb zumutbar, weil es
   jetzt einen gezaehlten Fortschritt gibt.
2. *Gleichzeitigkeit.* Das Einlesen laeuft als Hintergrundaufgabe im selben
   Prozess. Die 225 MB, die das Schreiben der Chunks kostet, fallen **je
   laufendem Einlesevorgang** an. Drei gleichzeitige Uploads dieser Groesse
   sind rund 675 MB zusaetzlich. Das ist offen und gehoert zu E-28.

**Was offen bleibt:** Die Fehlermeldung nennt die Grenze nicht („Das Dokument
hat zu viele Seiten."). Sie koennte den Wert aus der Konfiguration nennen, was
dem Nutzer mehr hilft -- dafuer muesste die Einstellung bis in die
Meldungstabelle durchgereicht werden. Nicht umgesetzt.

---

## E-31 — Einlesen beschleunigen: eine Idee gebaut, eine verworfen, zwei vertagt

**Status:** entschieden · *Vorschlag umgesetzt am 2026-12-28, von Christoph
am 2026-12-30 bestaetigt*

**Lage:** Nach E-30 darf ein Dokument 400 Seiten haben. Gemessen am laufenden
System dauert so ein Einlesen 75,9 Sekunden. Die Frage war, ob sich daran
etwas machen laesst.

**Erst gemessen, wo die Zeit hingeht** (400 Seiten, 16 MB, viel Grafik):

| Stufe | Zeit | Anteil |
|---|---:|---:|
| Datei lesen | 0,01 s | 0,0 % |
| Rotation neutralisieren (pypdf) | 0,12 s | 0,2 % |
| **Extrahieren (pdfplumber)** | **71,29 s** | **99,6 %** |
| Chunken | 0,17 s | 0,2 % |

Damit war eine naheliegende Idee sofort erledigt: Den pypdf-Round-Trip bei
ungedrehten Dokumenten zu ueberspringen spart 0,12 von 71,6 Sekunden. Die
Begruendung im Docstring von `_normalize_rotation` -- lieber ein Codepfad als
zwei -- steht jetzt auf einer Zahl statt auf einem Gefuehl.

**Warum das Extrahieren so lange dauert:** Ein PDF enthaelt keinen Text,
sondern ein Programm. pdfminer fuehrt die Zeichenbefehle aus, fuehrt dabei
Grafik- und Textmatrix mit, bildet jeden Glyphencode ueber die Kodierung der
eingebetteten Schrift ab und rechnet fuer **jedes einzelne Zeichen** ein
Rechteck aus. Nachgezaehlt an diesem Dokument: **1 531 010 Glyphen**, rund
**21 700 je Sekunde** auf einem Kern. Die Rechtecke sind kein Beiwerk, sie
sind der Zitatvertrag aus ADR 0003 -- ein reiner Textauszug waere billiger
und fuer die Fundstellenmarkierung wertlos.

### Idee 1 -- Grafikobjekte nicht bauen · **umgesetzt**

Derselbe Interpreter legt fuer jeden Strich und jedes Rechteck ein
Layout-Objekt an, aus dem pdfplumber ein Dictionary mit rund zwanzig
Schluesseln macht. An diesem Dokument **480 000 Stueck**, von denen
`extract_words` kein einziges anfasst -- es liest nur `page.chars`.

Gemessen an der Extraktion allein: **69,3 gegen 52,9 Sekunden**, bei
identischem Fingerabdruck ueber alle Wortrechtecke, Zeichen-Offsets und
Chunk-Texte. Am laufenden System ueber den ganzen Weg -- Hochladen bis
`ready` -- **75,9 gegen 59,5 Sekunden**, und die Speicherspitze fiel dabei von
629 auf **526 MB**. Dass auch Speicher frei wird, war nicht vorhergesagt: Die
Objekte kosten nicht nur Rechenzeit beim Bauen, sie liegen auch herum,
solange die Seite im Cache ist.

Der Preis ist ein Griff in ein Interna von pdfplumber
(`PDFPageAggregatorWithMarkedContent.paint_path`). Faellt das weg, verliert
der Betrieb **lautlos** ein Viertel seiner Geschwindigkeit. Deshalb: zur
Laufzeit nur eine Warnung ins Log und weiter wie zuvor, aber
`backend/tests/test_grafikobjekte.py` besteht auf dem Haken -- rot wird der
Test, nicht der Betrieb. Dass der Haken zwischen gleichzeitigen Laeufen nicht
verlorengeht, sichern ein Zaehler und eine Sperre; der Fall, in dem ein
zweiter Lauf die bereits gepatchte Fassung als "Original" sichert, ist
eigens getestet.

### Idee 2 -- Einbettung nebenlaeufig · **vertagt**

Fuer 3591 Textstellen sind es rund 56 nacheinander abgewartete
HTTPS-Rundreisen. Das ist Warten auf das Netz, kein Rechnen -- Nebenlaeufigkeit
kostet dort keinen Kern. **Nicht gemessen:** Ein echter Aufruf kostet Geld
und laeuft nur unter `-m kostet`. Auf der Zielmaschine ist das vermutlich der
groesste verbleibende Posten, gerade weil er keine CPU braucht.

### Idee 3 -- Seiten auf mehrere Prozesse verteilen · **verworfen**

Gemessen auf der Entwicklungsmaschine (16 Kerne), Ergebnis jedes Mal
fingerabdruckgleich:

| Arbeiter | Zeit | Faktor | Spitze Prozessbaum |
|---:|---:|---:|---:|
| 1 | 70,4 s | 1,0× | 230 MB |
| 2 | 37,3 s | 1,9× | — |
| 4 | 22,1 s | 3,2× | — |
| 8 | 14,9 s | 4,7× | **1196 MB** |
| 16 | 15,6 s | 4,5× | — |

**Die Zielmaschine entscheidet das, nicht die Entwicklungsmaschine.** Der
Demo-Server ist ein Hetzner CPX22: **2 vCPU, 4 GB**, und er beherbergt noch
eine andere Anwendung. Daraus folgt beides:

- Bei zwei Kernen bleibt nach "einen fuer die API freilassen" **ein**
  Arbeiter uebrig -- also kein Gewinn.
- Die Parallelitaet kostet **5,2-mal so viel Speicher, wie sie an Zeit
  bringt**. 1,2 GB fuer einen einzigen Einlesevorgang waeren ein Drittel der
  Maschine; zwei gleichzeitige Uploads waeren 2,4 GB.

Hinzu kaeme, dass ein Prozesspool **je Anfrage** falsch waere -- drei Uploads
mal acht Arbeiter sind 24 Prozesse. Ein global begrenzter Pool hiesse, das
Einlesen aus dem API-Prozess herauszuziehen, und damit faellt die Festlegung
"ein Uvicorn-Worker, Einlesen im selben Prozess" aus E-28. Das ist fuer eine
Bewerbungsaufgabe der falsche Umbau zum falschen Zeitpunkt.

Bemerkenswert nebenbei: Die Skalierung hoert bei acht auf und wird bei
sechzehn wieder schlechter. Wer `cpu_count()` einsetzt, macht es langsamer.

### Idee 4 -- C-Bibliothek statt pdfminer · **verworfen**

PyMuPDF oder poppler sind bei derselben Aufgabe zehn- bis fuenfzigmal
schneller: gleicher Algorithmus, nur kompiliert. Das kippt ADR 0001, bringt
bei PyMuPDF eine AGPL-Frage mit, und der gesamte Koordinatenvertrag muesste
neu belegt werden -- CropBox-Normalisierung, Rotationsumkehr, `clip_to_page`.
Also F-01, F-02 und F-10 noch einmal von vorn, Tage vor der Abgabe.

### Dazu: eine Speichergrenze fuer den Container

`compose.yaml` setzt `mem_limit: 1500m` und `memswap_limit: 1500m`. Ohne
Grenze sucht sich der OOM-Killer sein Opfer nach Punktzahl aus -- auf einer
4-GB-Maschine mit einer zweiten Anwendung kann das der Reverse Proxy sein
statt des Verursachers. Der Wert kommt aus der Messung: Die Spitze eines
400-Seiten-Laufs lag bei **526 MB**, und zwar beim Schreiben der Chunks, nicht
beim Extrahieren. Ohne Swap-Zugabe, weil ein in den Swap ausweichender
Container minutenlang weiterrechnet statt aufzugeben.

**Was offen bleibt:**

- Alle Zeiten sind auf der Entwicklungsmaschine gemessen. Wie schnell ein
  CPX22-Kern dagegen ist, steht nicht fest -- das gehoert nach dem ersten
  Deploy nachgemessen, nicht geschaetzt.
- Wie viel Arbeitsspeicher die bereits laufende Anwendung auf dem Server
  belegt, ist unbekannt. Erst daraus ergibt sich, ob 1500m richtig gewaehlt
  ist.
- Die Servergroesse stand in keinem Dokument. Sie steht jetzt hier.

---

## E-32 — Dieselbe Datei nicht zweimal im selben Notizbuch

**Status:** entschieden · *Auf Christophs Zuruf am 2026-12-29 gebaut, von
ihm am 2026-12-30 bestaetigt*

**Anlass:** Christophs Beobachtung, dass es gegen ein versehentlich zweimal
hochgeladenes Dokument keinen Schutz gibt. Das traf zu, und zwar aus einem
Grund, der in der Tabelle wie ein Schutz aussieht: `sources.storage_path` ist
`unique`, aber der Wert enthaelt eine frisch erzeugte UUID. Er kann gar nicht
kollidieren. Jeder Upload war zwangslaeufig neu.

**Was daran schlecht war:** Nicht der verbrauchte Speicherplatz, sondern die
Suche. Zwei Kopien erzeugen zwei Saetze Chunks mit identischem Text. Die
Antwort stuetzt sich dann auf zwei Belege, die auf dieselbe Stelle zeigen, aus
scheinbar verschiedenen Quellen -- und ein Teil der acht abgerufenen
Textstellen (RETRIEVAL_TOP_K) ist mit Dubletten belegt statt mit anderem Inhalt. Ohne eine
Funktion zum Loeschen einer Quelle (die in den neun Anforderungen nicht steht)
war eine versehentliche Dublette ausserdem nicht mehr zu entfernen.

**Entscheidung, zwei Teile:**

1. **Die Grenze ist das Notizbuch, nicht das Konto.** Dasselbe PDF in zwei
   Recherchen ist gewollt. Eine kontoweite Sperre naehme das weg und wuerfe
   die Frage auf, was beim Loeschen des einen Notizbuchs mit der geteilten
   Datei geschieht.
2. **Abgewiesen wird mit 409 und einer Meldung, die die vorhandene Quelle beim
   Namen nennt** -- nicht stillschweigend die vorhandene Quelle
   zurueckgegeben. Ein Erfolg, bei dem nichts hochgeladen wurde, laesst den
   Nutzer eine zweite Zeile suchen, die es nicht gibt.

**Woran "exakt gleich" festgemacht ist:** SHA-256 ueber die hochgeladenen
Bytes, abgelegt in `sources.content_hash`. **Nicht** der Dateiname: Derselbe
Download heisst mal `bericht.pdf`, mal `bericht (1).pdf`, und zwei ganz
verschiedene Dokumente heissen beide `Jahresbericht.pdf`. Beide Richtungen
sind als Test zugesichert.

**Was das zugestandenermassen nicht faengt:** Zwei Exportlaeufe desselben
Dokuments sind byteverschieden -- PDFs tragen einen Erzeugungszeitstempel und
eine `/ID` im Trailer. Gefangen wird "dieselbe Datei noch einmal hochgeladen",
nicht "inhaltlich dasselbe Dokument". Das ist genau der Fall, der vorkommt
(Doppelklick, zweites Mal aus dem Download-Ordner), und mehr war auch nicht
verlangt. Eine inhaltliche Erkennung muesste ueber den extrahierten Text
gehen und waere eine eigene Entscheidung.

**Wo die Sperre durchgesetzt wird:** In der Datenbank, durch einen
Unique-Index auf `(notebook_id, content_hash)`. Die Pruefung im Handler ist
ausdruecklich *kein* Schutz -- der Hauptfall ist der Doppelklick, und dabei
laufen beide Anfragen durch jede Vorabpruefung hindurch, bevor eine von ihnen
geschrieben hat. Genau dieser Wettlauf war F-33. Sie dient zwei anderen
Dingen: ein grosses PDF gar nicht erst hochzuladen, und die Meldung mit dem
vorhandenen Dateinamen zu fuellen. Beides ist getrennt zugesichert, weil der
Index allein jeden Test gruen liesse, auch wenn jedes Dokument sinnlos durch
den Storage wanderte.

**Der Altbestand bleibt ohne Hash.** `content_hash` ist nullable, und ein
Unique-Index laesst beliebig viele `null` zu -- vorhandene Quellen blockieren
also nichts. Der Preis: Eine schon vorhandene Quelle rutscht einmal durch;
erst der Upload danach kollidiert, weil dann beide Zeilen einen Hash tragen.
Nachtragen hiesse, jede Datei aus dem Storage zu lesen; bei Demo-Daten vor
einem `db reset` waere das verschwendete Arbeit.

**Was offen bleibt:**

- Eine Quelle laesst sich weiterhin nicht einzeln loeschen. Wer eine Dublette
  loswerden will, deren Hash fehlt, kann das nur ueber das Notizbuch.
- Der Hash liegt jetzt vor und waere auch fuer eine Integritaetspruefung der
  Datei im Storage zu gebrauchen. Das ist nicht gebaut und nicht verlangt.

**Nachtrag (2026-12-30): der erste Punkt ist erledigt.** Paket 3 von E-35 hat
`PATCH` und `DELETE /api/sources/{id}` gebracht; eine Dublette laesst sich
jetzt einzeln entfernen. Damit faellt eines der Argumente oben weg -- dass
eine versehentliche Dublette "nicht mehr zu entfernen" sei.

**Die Sperre bleibt trotzdem richtig,** und zwar aus dem Grund, der sie von
Anfang an getragen hat: Zwei Kopien erzeugen zwei Saetze Chunks mit
identischem Text, und ein Teil der acht abgerufenen Textstellen ist dann mit
Dubletten belegt statt mit anderem Inhalt. Das repariert kein Loeschknopf,
denn es faellt erst auf, wenn die Antwort schon schlechter ist.

---

## E-33 — Lokal darf uebersprungen werden, im CI-Schritt nicht

**Status:** entschieden · *Von Christoph am 2026-12-29 vorgegeben und noch am
selben Tag umgesetzt; die Formulierung am 2026-12-30 bestaetigt*

**Anlass:** Beim Nachsehen, ob die Tests der Dublettensperre in der CI
tatsaechlich liefen, stand im Protokoll des `backend`-Jobs
`298 passed, 132 skipped`. Die 132 sind saemtliche Integrationstests. Der
`backend`-Job ueberspringt sie absichtlich -- dort gibt es keine Instanz --,
und die naheliegende Annahme war, dass sie im `browser`-Job laufen, der eine
Wegwerfinstanz hochzieht, die `.env` schreibt und Pruefdaten exportiert. Er
tat es nicht: Nach dem Aufbau folgte `npx playwright test` und sonst nichts.

**Was damit nicht abgesichert war:** Zugriffstrennung ueber RLS mit zwei
echten Konten, die Zwei-Client-Trennung aus ADR 0002, der Lebenszyklus einer
Quelle einschliesslich des Absturzfalls, das Fragenkontingent, die
Folgefragen-Mechanik aus E-21 -- alles allein durch lokale Laeufe belegt. Der
gruene Haken an einem Pull Request sagte darueber nichts.

**Entscheidung (Christophs Formulierung):** Lokal darf eine fehlende
Supabase-Instanz weiterhin zum Ueberspringen der Integrationstests fuehren. In
einem ausdruecklich fuer Integrationstests vorgesehenen CI-Schritt muss eine
fehlende oder nicht funktionsfaehige Testumgebung zum Fehlschlag fuehren.

**Warum beides zugleich richtig ist:** Lokal ist das Ueberspringen eine
Bequemlichkeit mit Ansage -- wer Chunking oder Extraktion aendert, soll nicht
erst Docker starten muessen. In einem Schritt, der *nur* fuer
Integrationstests da ist, waere dieselbe Nachsicht das Gegenteil einer
Zusicherung: Faellt die `.env` aus, ueberspringt die Conftest alles, pytest
meldet Exit-Code 0, und der Haken ist gruen. Gemessen: **132 skipped,
Exit-Code 0.**

**Wie es durchgesetzt wird:** Kein neuer Mechanismus. Der Schritt schreibt
einen **eigenen** JUnit-Bericht, und darauf laeuft derselbe Waechter wie in
den drei anderen Jobs (`ausgefuehrte_tests.py`). Er zaehlt ausgefuehrte
Faelle, nicht erwartete -- eine verdrahtete Testanzahl gibt es nirgends.
Gemessen am selben leeren Lauf: **Waechter Exit-Code 1.**

**Wo der Schritt liegt und warum dort:** Im `browser`-Job, zwischen dem
Schreiben der `.env` und dem Erzeugen der Pruefdaten. Die teure Vorbereitung
steht dort bereits; ein eigener Job wuerde Instanz und Migrationen ein zweites
Mal aufbauen. Und ein Fehlschlag bricht ab, bevor Zeit in die
Chromium-Installation und die Exporte fliesst.

**Die Isolation wurde nachgesehen, nicht angenommen:**

| Beruehrt die Datenbank? | Befund |
|---|---|
| `export_spike_data.py` | **nein** -- liest die PDF-Fixtures und schreibt JSON |
| `export_pipeline_citation.py` | ja, aber mit eigenem Wegwerfkonto, das es im `finally` loescht |
| `globalSetup` der Browsertests | raeumt die Daten der Pruefkonten vor jedem Lauf selbst ab |
| Integrationstests | eigene Konten `test-<uuid>@example.test`, durch RLS getrennt |

Einen zusaetzlichen Schritt fuer den Ausgangszustand der Browsertests braucht
es deshalb nicht -- er existiert bereits in `globalSetup`. Praktisch
nachgewiesen: Nach einem vollen Integrationslauf gegen dieselbe Instanz blieben
die Browsertests **18 von 18** gruen.

**Die sieben abgewaehlten Faelle bleiben abgewaehlt.** Sechs Messungen zu E-21
(`-m eval`, Minuten Laufzeit, keine Zusicherung) und eine Messung mit dem
echten Embedding-Modell (`-m kostet`). Die letzte darf kein automatischer Lauf
anfassen -- sie kostet Geld. Der Schritt setzt deshalb **kein** `-m` und
laesst `addopts` aus `pyproject.toml` unangetastet; wer dort eingreift,
hebelt beide Sperren aus (F-34).

**Was es kostet, am Lauf abgelesen** (GitHub Actions, `ubuntu-24.04`, Lauf
52483637212):

| | |
|---|---:|
| Schritt „Integrationstests" | **38,4 s** (pytest selbst: 36,50 s) |
| Schritt „Es muessen Integrationstests ausgefuehrt worden sein" | 0,2 s |
| `browser`-Job vorher | 2m56s bis 3m12s |
| `browser`-Job jetzt | **3m45s** |

Die Differenz von rund 39 Sekunden deckt sich mit der Dauer des Schrittes --
der Aufbau der Instanz wird also tatsaechlich geteilt und nicht ein zweites
Mal bezahlt. Im selben Lauf gemeldet: `132 passed, 7 deselected` und
`132 Tests ausgefuehrt.`, danach `18 Tests ausgefuehrt.` fuer die
Browsertests. Die Isolation gilt damit auch in der CI und nicht nur lokal.

**Was offen bleibt:**

- Der Schritt haengt am `browser`-Job. Faellt dieser Job aus einem anderen
  Grund aus, fallen die Integrationstests mit -- das ist der Preis dafuer,
  die Instanz nicht zweimal aufzubauen.
- Der erste Lauf dieses Schrittes war rot: `python -m pytest` griff das
  System-Python des Runners, die Abhaengigkeiten liegen aber im `.venv`.
  Bemerkenswert daran ist, **wie** es auffiel -- nicht am roten pytest, denn
  der Waechter lief danach ohnehin und meldete "Kein JUnit-Bericht unter
  backend/integration.xml". Die Kette hat gehalten, bevor sie gebraucht wurde.

---

## E-34 — Chatmodell gpt-6-luna mit Denkaufwand `low`

**Status:** entschieden · *Von Christoph am 2026-12-29 vorgegeben, am selben Tag
umgesetzt und am selben Tag ausdruecklich bestaetigt: `gpt-6-luna` mit
`reasoning_effort=low`. Bestaetigt ist die Entscheidung; die Formulierung
dieses Eintrags stammt weiterhin vom Agenten.*

**Entscheidung (Christophs Vorgabe):** Das Chatmodell wird von `gpt-4o-mini`
auf `gpt-6-luna` umgestellt, `reasoning_effort` auf `low` gesetzt. Das
Embedding-Modell `text-embedding-3-small` bleibt unveraendert.

**Warum das Embedding unangetastet bleibt:** Ein Wechsel dort wuerde jeden
gespeicherten Vektor entwerten. Die Kennung `openai:text-embedding-3-small:1536`
haengt an jedem Chunk und wird beim Suchen verlangt (E-11, F-23); ein anderes
Modell hiesse: alles neu einlesen. Der Antwortteil und der Suchteil sind hier
bewusst getrennt entscheidbar.

**Was an dieser Umstellung nicht nur ein Modellname war.** `gpt-6-luna` ist ein
Reasoning-Modell, und die Deployment-Checkliste von OpenAI sagt dazu woertlich:
„When reasoning effort is not `none`, remove `temperature`, `top_p`, and
`top_logprobs`; also remove `logprobs` from Chat Completions requests."

Im Code stand an dieser Stelle seit Beginn `temperature=0.0`, mit der
Begruendung „Belege sollen aus dem Kontext kommen, nicht aus Fantasie". Dieser
Parameter musste also weg -- und damit auch die Begruendung, die an ihm hing.

**Die ehrliche Fassung der Begruendung:** `temperature=0.0` war nie die
tragende Sicherung gegen erfundene Belege. Die tragende Sicherung ist der
Zitatvertrag aus ADR 0003: Eine Belegziffer, die das Modell nicht bekommen hat,
wird verworfen; bleibt kein Beleg uebrig, wird die Antwort nicht ausgeliefert.
Die Temperatur hat die Formulierung ruhiger gemacht, mehr nicht. Dass sie
wegfaellt, kostet Reproduzierbarkeit -- nicht Belegtreue.

**Warum der Denkaufwand konfigurierbar ist und nicht fest im Code steht.**
Zwei Gruende, und der zweite ist der wichtigere:

1. Die Checkliste empfiehlt ausdruecklich, mit `low` zu beginnen und zu
   vergleichen („start with `low` and compare results"). Der Vergleich ist das
   naechste Arbeitspaket; er darf keinen Codeeingriff brauchen.
2. **Ein Modell ohne Reasoning lehnt den Parameter ab.** Stuende er fest im
   Code, waere ein Rueckweg auf `gpt-4o-mini` ueber den Modellnamen allein
   wirkungslos -- jede Frage liefe in einen Fehler. Genau zu diesem Griff
   wuerde aber jemand unter Zeitdruck greifen. Der leere Wert
   `OPENAI_REASONING_EFFORT=` entfernt den Parameter deshalb vollstaendig.

**Gemessen statt angenommen** (Einzelheiten in
[docs/messungen/ap-m1-gpt-6-luna.md](messungen/ap-m1-gpt-6-luna.md)):

| | |
|---|---:|
| Antwortzeit des Modellaufrufs | 1,55 s |
| Input-/Output-Token je Frage | 1100 / 21 |
| **Reasoning-Token bei `low`** | **0** |
| Antwortendes Modell laut Metadaten | `gpt-6-luna` |

Dass `low` hier null Reasoning-Token erzeugt, war nicht vorhersehbar und
entscheidet die Kostenfrage: Es bleibt bei Input plus Output.

**Was die Testsuite dazu beitraegt -- und was nicht.** Jeder automatisierte
Test laeuft ueber `LLM_PROVIDER=fake`; der Modellname kommt darin nicht vor.
Ein gruener Lauf sagt ueber diese Umstellung von sich aus **nichts** -- dieselbe
Falle wie F-32, eine Ebene hoeher. Deshalb prueft
`tests/test_chatmodell_konfiguration.py` nicht das Ergebnis, sondern die
**Parameter, die das Programm verlassen**: ein Spion an `Completions.create`
des OpenAI-SDK, der abbricht, bevor eine Verbindung entsteht. Vier
Mutationsproben haben ihn widerlegbar gemacht; ein wieder eingesetztes
`temperature=0.0` faellt sofort auf.

## E-35 — Spectrum Glow: die Oberflaeche kommt aus fertigen Referenzen, paketweise

**Status:** entschieden · *Von Christoph am 2026-12-29 vorgegeben und im selben
Zug freigegeben. Entschieden ist, was unten woertlich aus seiner Freigabe
zitiert ist; die Formulierung dieses Eintrags stammt vom Agenten.*

**Entscheidung:** Fuenf fertige HTML/CSS-Referenzen in `design-reference/`
(`styles.css`, `notizbuch.html`, `uebersicht.html`, `zustaende.html`,
`anmelden.html`) werden **1:1** in die Angular-Anwendung uebernommen --
„pixelgleich, keine Neuinterpretation", mit denselben Klassennamen, Werten,
Abstaenden und Texten. Die Arbeit laeuft in **vier Paketen mit je eigener
Freigabe**; eine Freigabe ist ausdruecklich „keine pauschale
Implementierungsfreigabe fuer alle Pakete".

**Warum die Referenzen mit eingecheckt sind.** Sie sind der Massstab, gegen den
geprueft wird. Ein Abgleich gegen eine Datei, die nur auf einem Rechner liegt,
laesst sich spaeter von niemandem wiederholen -- und die naechsten drei Pakete
werden genau gegen diese Dateien geprueft. Die `.ref__`-Klassen darin gehoeren
nur zur Referenzseite und kommen nicht ins Produkt.

**Was Christoph fuer die weitere Planung festgelegt hat** (gilt, sobald das
jeweilige Paket an der Reihe ist, und ersetzt keine Freigabe dafuer):

- *Styles:* globales CSS, **kein SCSS, kein `::ng-deep`**. Manrope lokal
  einschliesslich Lizenz. `display: contents` „nur dort, wo es tatsaechlich
  erforderlich ist".
- *Upload:* Mehrfachupload, Drag & Drop, Fortschritt und Abbruch sind drin.
  Dazu woertlich: „Falls die Anwendung konsequent `fetch()` verwendet, ist eine
  gekapselte XHR-Implementierung fuer Uploads zulaessig. Keine zusaetzliche
  HTTP-Infrastruktur allein fuer diesen Anwendungsfall einfuehren."
- *Quellen:* entfernen und herunterladen sind drin; **umbenennen bleibt
  draussen**, ebenso „Passwort vergessen" und die Minimap.
- *Verbindungsbanner:* „Keine Internetverbindung" bei erkanntem Offline-Zustand,
  „Verbindung zum Server nicht moeglich" bei fehlgeschlagener
  Netzwerkkommunikation -- HTTP-Fehler dagegen nach ihrer tatsaechlichen
  Ursache. Ausblenden nach der naechsten erfolgreichen API-Kommunikation.
  **Kein zusaetzlicher Health-Check-Endpunkt und kein permanentes Polling.**
- *PDF-Betrachter:* zuerst pruefen, ob **dieselbe** Viewer-Instanz sich per
  responsiver Positionierung als Bottom-Sheet darstellen laesst, ohne den
  Canvas umzuhaengen. Sonst ist eine bedingt gemountete Instanz zulaessig --
  aber „keine zwei gleichzeitig aktiven Viewer-Instanzen", Seitenposition,
  Quellenauswahl und Zitatmarkierungen bleiben erhalten, PDF.js-Ressourcen
  werden beim Zerstoeren freigegeben. Hintergrund ist der
  Ressourcenverbrauch auf Mobilgeraeten.
- *Qualitaetssicherung:* „Bestehende fachliche Testzusicherungen bleiben
  unveraendert. Selektoren duerfen angepasst, Assertions nicht abgeschwaecht
  werden." Der visuelle Abgleich bekommt zusaetzlich eine Tablet- und eine
  schmale Desktop-Aufloesung.

**Zwei Entscheidungen zur Trennung von Meldungen** -- temporaere Toasts fuer
das, was der Nutzer selbst ausgeloest hat, persistente Hinweise fuer das, was
von selbst geschieht. Deshalb steht `Toasts` **neben** `Hinweise` und ersetzt es
nicht.

**Stand:** Paket 1 (Grundlage und Uebersicht), Paket 2 (Notizbuch-Ansicht am
Desktop) und Paket 3 (Upload und Quellen verwalten) sind umgesetzt. Paket 4
(mobil und Anmeldung) ist **nicht** freigegeben.

Die Uebergangsdatei `frontend/src/uebergang-altbestand.css` ist mit Paket 2 auf
eine einzige Variable geschrumpft (`--gedaempft` fuer `anmeldung.css`) und
faellt mit Paket 4 ganz weg -- zusammen mit ihrem Eintrag in `angular.json`.

**Vier Entscheidungen zu Paket 2**, von Christoph am 2026-12-30 vorgegeben:
der Referenz folgen, wo sie vom urspruenglichen Auftrag abweicht (die
eingeklappte Karte zeigt den Titel, nicht die Anzahl); `data-view` noch nicht
setzen, damit die Quellen auf schmalen Geraeten bis Paket 4 erreichbar
bleiben; den Seitenwechsler aus dem Betrachter in die Karte ziehen; und die
Zitatmarkierung in der Farbe ihrer Quelle einfaerben.

**Vier Entscheidungen zu Paket 3**, von Christoph am 2026-12-30 vorgegeben:

- *Fortschrittsbalken:* **der Referenz folgen und den Test umschreiben.** Die
  Referenz baut den Balken aus `div`s mit `role="progressbar"`; der bestehende
  Test sah nach einem `<progress>`-Element. Die Zusicherung ist dieselbe
  geblieben, gelesen wird sie jetzt an `aria-valuenow`, `aria-valuemin` und
  `aria-valuemax` statt an `.value` und `.max`.
- *Groessengrenze:* **das Backend nennt seine Grenzen.** Kein zweiter Ort mit
  derselben Zahl (F-38). Dafuer brauchte es keinen neuen Endpunkt --
  `/api/config` gab es schon fuer die Supabase-Werte und fuehrt jetzt
  zusaetzlich `max_upload_bytes` und `max_pages_per_pdf`. Ist die Konfiguration
  nicht zu erreichen, laedt die Anwendung trotzdem hoch und laesst das Backend
  entscheiden: Eine geratene Grenze wuerde im Zweifel eine Datei abweisen, die
  durchgegangen waere.
- *Quellen verwalten:* **als Dialog**, nicht als zweite Karte. Die Referenz
  zeigt dafuer eine Karte mit `max-width: 640px`; der Dialog bekommt deshalb
  `dialog--wide` (560 Pixel), damit von den vier Spalten der Zeile genug fuer
  den Dateinamen bleibt.
- *Umbenennen:* **Endpunkt ergaenzen.** Das hebt die fruehere Vorgabe
  „umbenennen bleibt draussen" ausdruecklich auf. Dazugekommen sind
  `PATCH /api/sources/{id}` und `DELETE /api/sources/{id}`; beide klaeren die
  Zugehoerigkeit ueber den Nutzer-Client und schreiben erst danach mit dem
  Service-Client (ADR 0002, `test_service_rolle.py`).

**Was in Paket 3 bewusst anders ist als die Referenz:**

- Die Statusnamen der Referenz (`queued`, `error`) werden auf die der Datenbank
  (`pending`, `failed`) **abgebildet**, nicht umgekehrt. Eine Wanderung des
  Schemas waere fuer zwei Klassennamen zu teuer.
- „Erneut verarbeiten" steht **nicht** im ⋯-Menue, sondern nur als sichtbarer
  Knopf an einer gescheiterten Quelle -- und auch dort nur, wenn ein zweiter
  Versuch etwas aendern kann. Bei einer bereiten Quelle antwortet das Backend
  mit 409 `NOT_RETRYABLE`; ein Menuepunkt, der sicher scheitert, gehoert nicht
  ins Menue.
- `.src-row__actions` traegt deshalb zuweilen **zwei** Elemente: den Knopf und
  daneben das Menue. Die Referenz zeigt entweder oder -- bei ihr liesse sich
  eine gescheiterte Quelle nicht mehr entfernen.
- Eine Upload-Zeile kennt zusaetzlich den Zustand „In Warteschlange". Uploads
  laufen nacheinander (das Backend liest jede Datei ganz in den Speicher), und
  eine wartende Datei soll das sagen duerfen.
- Der Leerzustand des Betrachters zeigt bei laufender Verarbeitung einen
  Fortschrittsbalken, den die Referenz dort nicht hat. Die Angabe gab es vor
  Paket 3 schon, und sie ersatzlos wegzunehmen waere eine Verschlechterung.
- **Auf schmalen Geraeten war „Quellen verwalten" zunaechst nicht
  erreichbar.** Der ⋯-Knopf sitzt wie in der Referenz in `.card__tools`, und
  `styles.css` blendet diese Leiste unter 768 Pixeln selbst aus. Mit Paket 4
  ist das entschieden und behoben (siehe unten).

**Zwei Entscheidungen zu Paket 4**, von Christoph am 2026-12-30 vorgegeben:

- *„Passwort vergessen?":* **weglassen.** Die Referenz zeigt den Link neben der
  Passwort-Beschriftung. Es gibt keinen Weg dahinter -- Konten werden angelegt
  (E-17) -- und ein Link, der nirgendwohin fuehrt, ist schlimmer als keiner.
  Die Zeile `.field__row` bleibt, nur ohne Link.
- *Quellen auf schmalen Geraeten:* **den ⋯-Knopf in die Quellenleiste holen.**
  Damit ist die offene Frage aus Paket 3 beantwortet: Umbenennen, Herunterladen
  und Entfernen sind auch unter 768 Pixeln erreichbar, ohne `.card__tools`
  entgegen der Referenz wieder einzublenden.

**Wie die Fundstelle auf schmalen Geraeten gebaut ist.** Die Referenz hat dort
zwei getrennte Dinge: die Quellenkarte und daneben ein `<aside class="sheet">`
mit eigenem Inhalt. Nachgebaut ist es mit **einer** Karte: `#sources` traegt
unter 768 Pixeln zusaetzlich `.sheet`, Griff, Kopf und Fuss erscheinen nur in
diesem Fall, und der Betrachter dazwischen bleibt **dieselbe Instanz**. Das war
die Vorgabe aus der Freigabe von Paket 1 („keine zwei gleichzeitig aktiven
Viewer-Instanzen") und erspart das Umziehen eines gerenderten Canvas. Dass die
Referenz `.viewer` und `.sheet__body` unter 768 Pixeln dieselben Angaben gibt
-- bis hin zum selben Scrollbalken -- macht den Zusammenfall sauber; der
Abgleich misst beide gegeneinander.

Drei Angaben mussten dafuer zurueckgeholt werden: `.workspace .card` in
`styles.css` ist zwei Klassen weit und gewinnt gegen `.sheet`, also waeren
abgerundete Oberkante, Schatten und `overflow` der Karte statt der Blase
gezogen. Sie stehen jetzt mit den Werten der Referenz in `quellen-karte.css`.
Gefunden hat sie der Abgleich, nicht das Auge.

**„Zurueck zur Antwort"** steht im Markup als **Geschwister** der Blase, nicht
darin: Die Referenz schaltet den Knopf ueber `.sheet.is-full ~ .back-to-answer`
sichtbar. Haengte er innerhalb, muesste die Sichtbarkeit von Hand gebunden
werden -- so greift die Regel der Referenz unveraendert.

**Was in Paket 4 bewusst anders ist als die Referenz:**

- Der Link „Passwort vergessen?" fehlt (siehe oben). Dadurch steht in der
  Zeile `.field__row` nur die Beschriftung.
- Die Blase ist die Quellenkarte selbst statt eines zweiten Elements (siehe
  oben). Nach aussen -- Masse, Farben, Schatten, Verhalten -- ist sie die der
  Referenz.
- Der ⋯-Knopf steht unter 768 Pixeln in `.sources__tabs` statt in
  `.card__tools`. Die Leiste scrollt waagerecht; `position: sticky` haelt ihn
  am rechten Rand, sonst waere er bei vielen Quellen aus dem Bild.
- **Der Seiteninhalt passt auf 393 Pixeln nicht ins Bild.** Der Betrachter
  rendert eine Seite in Naturgroesse (gemessen: 595 Pixel breit bei einer
  Flaeche von 369), also muss man waagerecht schieben. Das ist Bestandsverhalten
  und war vor Paket 4 genauso; die Referenz zeigt an dieser Stelle einen
  Textblock, der sich umbricht, und sagt deshalb nichts dazu. Eine Anpassung
  („auf Breite einpassen") waere eine Funktionsaenderung am Betrachter und
  steht bewusst aus. *Seit dem 2027-01-01 passt er sich ein, siehe den Nachtrag
  zu E-39.*

## E-36 — Eine Sitzung, die von aussen endet, fuehrt zur Anmeldung

**Status:** entschieden · *Vorschlag umgesetzt am 2026-12-30, von Christoph am
selben Tag ausprobiert und bestaetigt.*

**Entscheidung vom 2026-12-30.** Aufgefallen beim Durchgehen des normalen
Nutzerwegs nach E-35.

**Was war.** Endete die Sitzung, ohne dass der Nutzer es veranlasst hatte --
abgelaufen, widerrufen, in einem anderen Fenster beendet --, merkte die
Anwendung es zwar (die Kopfleiste haengt an `auth.angemeldet()` und
verschwand), tat aber nichts. Zurueck blieb eine Seite mit dem Streifen
„Nicht angemeldet.": ohne Kopfleiste, ohne Abmelden-Knopf, ohne Link zur
Anmeldung. Wer nicht weiss, dass Neuladen hilft, sitzt fest. Die Wache greift
nur bei einer Navigation, und von selbst navigiert dort niemand mehr.
Nachgestellt mit einem entfernten Token: Der Zustand trat nach dem naechsten
Aufruf zuverlaessig ein.

**Was jetzt gilt.** `core/sitzungsende.ts` hoert auf den Uebergang von
angemeldet zu abgemeldet und fuehrt dann nach `/anmelden?weiter=<Adresse>`,
mit einem Toast „Die Sitzung ist abgelaufen. Bitte melde dich neu an.". Nach
dem Neuanmelden geht es dort weiter, wo die Sitzung geendet hat -- ueber
denselben `weiter`-Mechanismus, den die Wache fuer tiefe Links benutzt.

Drei Abgrenzungen, jede davon mit einer eigenen Zusicherung:

- **Nur der Uebergang zaehlt.** Beim Start steht die Sitzung kurz auf `null`,
  bis `getSession()` geantwortet hat; wer darauf reagiert, wirft jeden Nutzer
  beim Laden hinaus.
- **Nicht beim Abmelden auf Wunsch.** Dafuer kennzeichnet `Auth.abmelden()`
  die Abmeldung als gewollt; die Kopfleiste springt dann selbst, und zwar
  ohne `weiter` -- sonst landete man nach dem naechsten Anmelden ungefragt
  wieder im alten Notizbuch. Das Kennzeichen faellt mit der naechsten Sitzung.
- **Nicht auf der Anmeldeseite.** Sonst erschiene der Hinweis auch nach einem
  misslungenen Anmeldeversuch.

**Warum nicht im `Api` auf 401.** Ein einzelner 401 ist kein Beweis: Die
Statusschleife im Notizbuch vertraegt bewusst drei Fehlschlaege, bevor sie
aufgibt (F-18). Ein Rauswurf beim ersten misslungenen Abruf waere eine
Verschlechterung. Massgeblich ist, was der Auth-Client selbst ueber die
Sitzung sagt.

**Dazu, aus demselben Durchgang:** Die Chatkarte ist `inert`, solange die
Fundstelle als Blase darueber liegt. Der Schleier nahm dem Chat nur die Maus;
der Tabulator lief weiterhin durch Belegziffern und Fragefeld dahinter
(gemessen: zwei Stationen, bevor der Fokus die Blase erreichte). Die Referenz
macht es genauso, `inert` aendert kein Pixel -- und raeumt es fuer Tastatur
und Vorlesehilfe zugleich. Geprueft wird es im Browser, weil jsdom `inert`
nicht umsetzt und dort nur das Attribut stuende.

---

## E-37 — Dokumente werden nacheinander eingelesen

**Status:** entschieden · *Vorschlag umgesetzt am 2026-12-30, von Christoph am
selben Tag bestaetigt*

**Lage:** Drei grosse PDFs zugleich sprengten das Token-Kontingent des
Einbettungsmodells, zwei gingen verloren (F-51). In E-30 stand die
Gleichzeitigkeit noch als offener Punkt.

**Entscheidung:** *Hoechstens ein Dokument zugleich, einstellbar ueber
`INGESTION_CONCURRENCY`. Die uebrigen stehen auf „In Warteschlange". Dazu mehr
Wiederholungen beim Einbetten.*

**Verworfen:**

- *Nur mehr Wiederholungen.* Behebt den Verlust, laesst aber Speicher und
  Rechenzeit sich weiter stapeln. Auf dem CPX22 mit 1500 MB Grenze ist das der
  naechste Fehler.
- *Ein eigener Arbeitsprozess mit Warteschlange.* Kippt die Festlegung aus E-28
  und ist fuer diesen Umfang zu gross.

**Preis:** Wer drei Berichte hochlaedt, wartet auf den letzten rund vier
Minuten. Der erste ist dafuer nach knapp anderthalb Minuten benutzbar. Die
Warteschlange gilt fuer alle Nutzer zusammen und geht der Reihe nach: Auch ein
einseitiges PDF wartet, bis die grossen davor fertig sind.

**Im Video in einem Satz:** _(von mir)_

---

## E-38 — Die Uebersicht bleibt stehen, bis das letzte Dokument eingelesen ist

**Status:** entschieden · *Von Christoph am 2026-12-30 beim Ausprobieren
vorgegeben; die Formulierung dieses Eintrags stammt vom Agenten.*

**Lage:** Bei mehreren Dokumenten sprang die Ansicht in das erste fertige PDF,
waehrend die uebrigen noch arbeiteten. Damit war nicht mehr zu sehen, wie weit
die anderen sind. Seit E-37 ist „eines fertig, der Rest wartet" der Normalfall
und dauert bei grossen Berichten Minuten.

**Entscheidung:**

1. Solange etwas hochgeladen oder eingelesen wird, oeffnet sich nichts von
   selbst. Die Uebersicht zeigt **alle** Quellen mit ihrem Stand, auch die
   fertigen.
2. Fertige lassen sich ueber ihren Reiter jederzeit oeffnen. Reiter unfertiger
   Quellen sind gesperrt, das war schon vorher so.
3. Ist alles durch, gilt E-27: Eine einzige bereite Quelle oeffnet sich, bei
   mehreren wird gewaehlt.

**Grenze:** Wer waehrenddessen ein Dokument oeffnet, sieht den Stand der anderen
nur noch an den Reitern und unter „Quellen verwalten". Einen eigenen Rueckweg in
die Uebersicht gibt es nicht.

**Im Video in einem Satz:** _(von mir)_

---

## E-39 — Werkzeugleiste am Dokument: Zoom und Markierung ausblenden

**Status:** entschieden · *Zoom, Ausblenden und die senkrechte Leiste links von
Christoph am 2026-12-30 vorgegeben, die Umsetzung im Einzelnen am selben Tag
bestaetigt. Die Formulierung dieses Eintrags stammt vom Agenten.*

**Lage:** In der Quellenkarte liess sich ein PDF nur in 100 % ansehen. Der
Betrachter konnte laengst zoomen, bedienbar war das aber nur auf der
Pruefseite. In Abschnitt 9 von `discovery.md` steht der Zoom nicht; der Umfang
waechst hier also bewusst.

**Entscheidung:**

1. Eine senkrechte Leiste links vom Dokument: oben die Stufe (ein Klick setzt
   auf 100 % zurueck), darunter Plus und Minus als ein Block. Neun feste Stufen
   von 50 bis 300 %. Die Knoepfe stehen in der senkrechten Mitte, nicht am
   oberen Rand. *Anordnung von Christoph nach dem Ausprobieren vorgegeben.*
2. Darunter ein Schalter fuer die Markierung, nur solange eine Fundstelle offen
   ist. Jeder Klick auf eine Belegziffer blendet sie wieder ein.
3. Der Betrachter springt nur noch beim Klick auf einen Beleg zur Markierung.
   Vorher tat er es nach jedem Zeichnen, also auch nach jedem Zoomschritt und
   beim Zurueckblaettern auf die Seite. Beim Zoomen bleibt die Bildmitte stehen.
4. Steht die Seite ueber, laesst sie sich mit gedrueckter Maustaste ziehen. *Von
   Christoph beim Ausprobieren verlangt: Vergroessern allein zeigte einen
   Ausschnitt, aber nicht den, den man sehen wollte.*

**Verworfen:**

- *Ausblenden, indem die Fundstelle weggenommen wird.* Sie bestimmt auch die
  Seite: Beim Einblenden spraenge der Leser auf sie zurueck.
- *Die Knoepfe in die Leiste mit dem Seitenwechsler.* War der erste Vorschlag;
  Christoph wollte sie links.

**Nachtrag vom 2027-01-01 — am Telefon:** *Dass die Fundstelle ganz zu sehen ist
und man mit den Fingern zoomt, hat Christoph vorgegeben. Zum Blaettern in der
Blase hat er die Umsetzung dem Agenten ueberlassen. Die Einzelheiten hat er am selben
Tag bestaetigt.*

1. In der Blase ist die Fundstelle so gross wie moeglich und ganz zu sehen,
   hoechstens mit 100 %. Die Breite der ganzen Seite waere einfacher gewesen, eine
   A4-Seite steht dann aber bei 62 %. In der Ansicht „Quellen" passt die ganze
   Seite in die Breite.
2. Zwei Finger zoomen die Seite, bis 300 % und nicht kleiner als der Bildschirm.
   Jede neue Fundstelle beginnt wieder eingepasst.
3. Die Blase bekommt Pfeile fuer die Seite, im Kopf neben der Seitenzahl. Die am
   Fuss wechseln weiter die Fundstelle und sehen jetzt gesperrt aus, wenn es nur
   eine gibt. Nach dem Blaettern zaehlt die ganze Seite.
4. Gezeichnet wird in der Aufloesung des Geraets, sonst waere eine verkleinerte
   Seite am Telefon unleserlich. Das gilt auch fuer scharfe Bildschirme am Rechner.
5. Beim Blaettern beginnt jede Seite oben, auch am Rechner.

*Verworfen:* alle Seiten untereinander zum Durchscrollen. Das ist die Variante, die
E-18 wegen Zeit und Speicher ausgeschlossen hat.

**Grenze:** Am Rechner beginnt ein Dokument weiter bei 100 %.

**Zweiter Nachtrag vom 2027-01-01 — am Telefon keine Leiste:** *Christoph hat das
Zoomen auf einem echten Telefon ausprobiert und wollte danach nur noch eine Art zu
zoomen. Die ganze Leiste wegzulassen und das Doppeltippen waren der Vorschlag des
Agenten, Christoph hat beides beauftragt. Auch die Sperre in Punkt 4 wollte er. Die
Umsetzung samt ihrem Preis hat er am selben Tag bestaetigt, Doppeltippen und Sperre
danach auf seinem Telefon ausprobiert: Beides geht.*

1. Auf schmalen Geraeten entfaellt die Leiste ganz, auch der Schalter fuer die
   Markierung. In der Blase gab es beides schon vorher nicht. Die Seite wird dadurch
   rund ein Fuenftel breiter. Die Seitenzahl laesst sich weiter eingeben.
2. Doppeltippen vergroessert auf das Doppelte, noch einmal passt wieder ein. Ohne das
   koennte nicht mehr zoomen, wer nur einen Finger frei hat.
3. Ganz zusammengezogen gilt die Seite als eingepasst und folgt dem Fenster, etwa beim
   Drehen. Vorher machte das der Klick auf die Prozentzahl.
4. Zwei Finger neben dem PDF vergroessern auf Android nicht mehr die ganze Anwendung.
   Auf dem PDF taten sie es schon vorher nicht, wohl aber auf jeder Leiste daneben.

**Preis von Punkt 4:** Wer schlecht sieht, kann Chat und Bedienung auf Android nicht mehr
mit den Fingern vergroessern. Chrome hebt die Sperre in den Bedienungshilfen auf. Auf
dem iPhone wirkt sie nicht. Quer gehalten sind viele Telefone breiter als 767 Pixel und
zeigen dann die Ansicht fuer den Rechner, samt Leiste.

**Im Video in einem Satz:** _(von mir)_

---

## E-40 — Das Modell erfaehrt Dateiname und Seite jeder Textstelle

**Status:** entschieden · *Von Christoph am 2026-12-31 nach der Messung beauftragt
und bestaetigt, auch dass sich damit Punkt 1 des Zitatvertrags (ADR 0003) aendert.
Die Formulierung stammt vom Agenten.*

**Lage:** Das Modell bekam die Textstellen nur nummeriert und konnte nicht erkennen,
welche aus demselben Bericht stammen. In 11 von 30 Antworten datierte es ein Programm
aus dem Bericht 2024 auf 2025 (F-53).

**Entscheidung:** Vor jeder Textstelle stehen Dateiname und Seite, und Regel 6 im
Systemprompt verlangt, Angaben aus verschiedenen Dokumenten getrennt zu nennen. Die
Belege setzt weiterhin allein das Backend zusammen.

**Verworfen:**

- *Buchstaben statt Namen („Dokument A").* Laesst den Zitatvertrag im Wortlaut und
  nennt oefter beide Programme richtig (35 statt 15 von 60). Dafuer ist das Jahr in 7
  von 60 Antworten weiter falsch, mit dem Namen in keiner.
- *Haeufigste Jahreszahl des Dokuments (AP-M4).* Nicht gemessen, braucht eine
  Migration und ist fuer beliebige PDFs unsicher.

**Preis:** Die Antwort laesst das Programm von 2024 haeufig ganz weg (45 von 60), und
das Modell koennte Datei oder Seite im Text nennen. Letzteres kam in 200 Antworten
nicht vor.

**Im Video in einem Satz:** _(von mir)_

---

## E-41 — Schwelle als Tor, Rechnen mit Schranke, Verweigern ohne Beleg

**Status:** entschieden · *Von Christoph am 2026-12-31 beauftragt, nach der Messung
gemergt (#44) und am selben Tag bestaetigt. Die Formulierung stammt vom Agenten.*

**Lage:** Von einem Lebenslauf mit acht Textstellen kamen drei beim Modell an, es
rechnete nicht, und seine Verweigerung trug einen Beleg (F-55).

**Entscheidung:**

1. Die Mindestaehnlichkeit entscheidet, **ob** geantwortet wird. Dann bekommt das
   Modell immer bis zu `RETRIEVAL_TOP_K` Stellen, die sicheren zuerst.
2. Das Modell darf Dauern, Summen und Differenzen aus belegten Angaben berechnen und
   kennt das heutige Datum. Betraege verrechnet es nur innerhalb eines Dokuments und
   nur bei gleicher Groesse.
3. Beantworten die Stellen die Frage nicht, erscheint „Die gefundenen Textstellen
   beantworten diese Frage nicht." ohne Beleg. Teilantworten behalten ihre Belege.

**Verworfen:**

- *Schwelle senken.* Verschiebt die Grenze nur; die naechste Stelle liegt knapp unter
  der neuen.
- *Dem Modell bei Verweigerungen den Beleg verbieten, sonst nichts.* Seine Antwort
  waere danach als unbelegt verworfen worden.
- *Rechnen ohne Schranke.* Gemessen: 4 von 10 Antworten verrechneten Umsaetze
  verschiedener Abgrenzung.

**Preis:** Belegt sind bei einer Rechnung die Ausgangswerte, nicht das Ergebnis. Eine
feste Auskunft sagt nicht mehr, *was* fehlt. Kurze Dokumente kosten mehr Token. In 2
von 30 Antworten nannte das Modell den bereinigten statt des gefragten Umsatzes.

**Im Video in einem Satz:** _(von mir)_

---

## E-42 — Zwoelf statt acht Textstellen

**Status:** entschieden am 2026-12-31 · *Vom Agenten nach der Messung vorgeschlagen, von
Christoph beauftragt. Die Formulierung stammt vom Agenten.*

**Lage:** Das Modell bekam die acht aehnlichsten Textstellen. An einem gewoehnlichen
Bericht von 15 Seiten fehlten dadurch Teile von Antworten, die ueber das Dokument
verteilt sind, einmal regelmaessig und ohne Hinweis. Zwei Messungen an den
Geschaeftsberichten hatten vorher empfohlen, bei acht zu bleiben.

**Entscheidung:** `RETRIEVAL_TOP_K` steht auf 12.

**Warum trotz der frueheren Empfehlung:** Sie hing fast allein an einer Frage (F-04), und
zwoelf beantwortete auch dort zwei von zehn schweren Fragen mehr richtig. An
gewoehnlichem Fliesstext schliesst zwoelf die meisten Luecken, ohne eine falsche Zahl. Und
solche Texte werden eher hochgeladen als Geschaeftsberichte mit 300 Seiten.

**Verworfen:** *Bei acht bleiben.* Eine Antwort, die vollstaendig klingt und es nicht ist,
faellt niemandem auf.

**Preis:**

- F-04 nennt mit zwoelf Stellen eine falsche Zahl mit Beleg, wo vorher „nicht angegeben"
  stand.
- Eine Frage mit falscher Annahme wird abgelehnt statt berichtigt, in sechs von sechs
  Durchgaengen gegen drei von sechs.
- Rund 40 Prozent mehr Eingabe-Token je Antwort.

**Was es nicht loest:** Zusammenfassungen. Die gesuchten Stellen liegen dort auf Rang 30
und 40.

Eine vorhandene `.env` ueberschreibt die neue Vorgabe. Der Wert 8 in `match_chunks` bleibt
ohne Wirkung, weil die Anwendung die Anzahl immer mitgibt.

Messungen: `docs/messungen/fliesstext-acht-gegen-zwoelf.md`,
`docs/messungen/qa-23-nach-spaltentrennung.md`.

**Im Video in einem Satz:** _(von mir)_
