# Discovery & Architekturplanung — NotebookLM-Klon

Stand: 2026-12-22 · Status: **Entwurf, wartet auf Freigabe** · Noch keine Implementierung.

> **Nachträge.** Dieses Dokument ist der Stand der Analyse vom 2026-12-22 und
> wird bewusst nicht rückwirkend geändert. Seither überholt:
>
> - **PDF-Bibliothek:** nicht PyMuPDF, sondern pdfplumber — PyMuPDF steht unter
>   AGPL. Siehe [ADR 0001](adr/0001-pdf-bibliothek.md).
> - **Angular:** nicht Version 21, sondern 22. Vitest ist dort Standard-Runner,
>   zoneless ist Default.
> - **Vektorsuche:** zunächst exakte Suche statt HNSW, siehe E-16 im
>   [Entscheidungs-Logbuch](entscheidungen-christoph.md).
> - **Textsplitter:** nicht `langchain-text-splitters`, sondern eigener Code in
>   `backend/app/pdf/chunking.py`. Siehe die Revision bei E-03 im
>   [Entscheidungs-Logbuch](entscheidungen-christoph.md).
> - **Test-Doubles:** nicht die Fake-Modelle von LangChain, sondern eigene
>   Klassen in `backend/app/rag/fakes.py`. Siehe E-03 und E-20 ebenda.
> - **Zweite Stufe der Zitatprüfung** (Abschnitt 6.4): nicht gebaut. Der
>   Ausschnitt im Beleg kommt aus der Datenbank, nicht vom Modell. Siehe E-04
>   ebenda.
> - **Modellanbieter:** weder `init_chat_model` noch `langchain-anthropic`.
>   `backend/app/rag/llm.py` erzeugt `ChatOpenAI` und `OpenAIEmbeddings` direkt.
>   Per Konfiguration umschaltbar ist nur zwischen OpenAI und den Test-Doubles;
>   ein weiterer Anbieter braucht eine Codeänderung.
> - **Service-Role-Regel:** Die Fassung in Abschnitt 7 („nur im Ingestion-Pfad,
>   niemals in einem Request-Handler, der Nutzerdaten liest") war zu eng
>   formuliert und trifft den Punkt nicht. Massgeblich ist die Regel in
>   [ADR 0002](adr/0002-autorisierung-zwei-schichten.md): Der Service-Client ist
>   für **Schreibvorgänge** da, die ein Nutzer nicht selbst ausführen darf, und
>   erst, nachdem die Zugehörigkeit über den Nutzer-Client feststeht. Ob die
>   Stelle in einem Handler liegt, ist kein Kriterium — `GET /api/sources/{id}`
>   liest über den Nutzer-Client und schreibt danach den Status einer
>   abgebrochenen Verarbeitung.
> - Getroffene Entscheidungen stehen im Logbuch, gefundene Fehler in
>   [fundstuecke.md](fundstuecke.md).

Legende für Verbindlichkeit:

- **[AG]** verbindliche Anforderung des Arbeitgebers
- **[E]** meine Empfehlung (begründet, aber verhandelbar)
- **[?]** offene Entscheidung, die du treffen musst

---

## 1. Verständnis der Aufgabe

Gebaut wird ein RAG-System mit genau neun Funktionen **[AG]**:

1. Notebooks anlegen / umbenennen / löschen
2. PDFs als Quellen in ein Notebook hochladen und verarbeiten
3. Fragen an die Quellen eines Notebooks stellen, Antwort mit Zitaten
4. Vom Zitat zur Fundstelle im Quelldokument springen
5. Folgefragen im selben Verlauf
6. Persistenz über Reload
7. Login, Nutzer sieht nur eigene Notebooks
8. Verständliche Fehlerfälle
9. Mobil benutzbar

Der Arbeitgeber sagt ausdrücklich: *„Was nicht in dieser Liste steht, erwarten wir nicht."* Der Umfang bleibt deshalb bei diesen neun Funktionen.

Bewertet werden daneben Codequalität, Tests, Werkzeugwahl, Sicherheit, Doku, Architektur, Git-Verlauf und Umgang mit KI-Werkzeugen.

### Was in den Anforderungen versteckt ist und leicht übersehen wird

| Versteckte Anforderung | Warum sie nicht trivial ist |
|---|---|
| „Folgefragen im selben Verlauf" | Retrieval muss den Kontext kennen. „Und was kostet das?" ist als eigenständige Suchanfrage wertlos. Braucht Query-Rewriting oder Kontext-Anreicherung — kein reines UI-Feature. |
| „Vom Zitat zur Stelle springen" | Erfordert Koordinaten-Metadaten **zum Zeitpunkt der Extraktion**. Nachträglich nicht sauber rekonstruierbar. Das ist das technisch härteste Teilstück. |
| „Keine passende Stelle in den Quellen" | Braucht einen Relevanz-Schwellwert und einen definierten Pfad, der das LLM gar nicht erst fragt. |
| „Nur eigene Notebooks" | Gilt nicht nur für Notebooks, sondern transitiv für Quellen, Chunks, Nachrichten, Zitate **und die PDF-Dateien selbst**. |
| Öffentliches Deployment mit Testzugang | Ein offen erreichbarer RAG-Endpunkt mit meinem API-Key ist ein Kostenrisiko. Rate Limiting ist hier keine Kür. |

---

## 2. Risiken und offene Fragen

### R1 — Zitat-zu-PDF-Navigation (hoch, produktkritisch)

Die klassische Fehlerquelle ist der Koordinatenraum: PyMuPDF liefert Koordinaten mit Ursprung oben links, PDF-User-Space hat den Ursprung unten links, PDF.js rendert in einen skalierten Viewport. Dazu kommen Seitenrotation und Zoom. Ein Vorzeichenfehler erzeugt Highlights, die „fast" stimmen.

**Gegenmaßnahme:** Spike vor jeder Produktentwicklung (siehe AP 0b), normalisierte Koordinaten (Abschnitt 6), Fixture-PDF mit rotierter Seite im Test.

### R2 — Chunk → Koordinaten-Mapping (hoch)

Textsplitter arbeiten auf Strings, Koordinaten hängen an Wörtern. Wenn Seitentext und Wortliste aus zwei verschiedenen Extraktionsaufrufen stammen, driften die Zeichen-Offsets durch Whitespace-Unterschiede auseinander. Das Mapping ist dann *meistens* richtig — der unangenehmste aller Fehlerzustände.

**Gegenmaßnahme:** Seitentext deterministisch **aus** der Wortliste erzeugen, nicht parallel dazu (Abschnitt 6).

### R3 — Supabase Free Tier pausiert Projekte (mittel, abgabekritisch)

Free-Tier-Projekte werden nach längerer Inaktivität pausiert. Die Prüfer schauen sich die App eventuell Wochen nach der Abgabe an und finden dann eine tote Anwendung — bei einer Bewerbung der teuerste denkbare Fehler. *(Zu verifizieren in AP 0a: aktuelle Inaktivitätsfrist.)*

**Gegenmaßnahme [E]:** Supabase Pro für die Laufzeit der Bewerbung, oder ein Cron-Job, der die DB regelmäßig anfasst. Pro löst zusätzlich das Edge-Function-Limit und das 50-MB-Upload-Limit.

### R4 — CPU-Limit von Edge Functions (geklärt, architekturbestimmend)

Recherchiert und bestätigt: Supabase Edge Functions haben **2 s CPU-Zeit** pro Worker (async I/O zählt nicht mit), 256 MB Speicher, 150 s (Free) bzw. 400 s (Pro) Wall-Clock. Nativ-Bibliotheken mit Multithreading werden nicht unterstützt.

PDF-Parsing ist CPU-gebunden. Für ein 100-Seiten-PDF reichen 2 s CPU nicht. PyMuPDF (C-Bibliothek) läuft dort ohnehin nicht. **Damit ist „alles in Edge Functions" für die Ingestion raus.** LLM- und Embedding-Aufrufe sind dagegen I/O-gebunden und in Edge Functions unproblematisch.

### R5 — Kostenkontrolle auf einem öffentlichen Endpunkt (mittel)

Testzugang + öffentliche URL = jemand kann Fragen in Schleife stellen. Ohne Limits ist das eine offene Rechnung.

### R6 — Prompt Injection vs. XSS (mittel, oft falsch priorisiert)

Prompt Injection über Dokumenteninhalte ist hier begrenzt gefährlich: Angreifer und Opfer sind dieselbe Person, das Modell hat keine Tools und keinen Zugriff auf fremde Daten. Das **realere** Risiko ist XSS — Dokumenteninhalt landet über die LLM-Antwort im DOM. Wird die Antwort als Markdown gerendert, ist Sanitizing Pflicht.

### R7 — PyMuPDF als Angriffsfläche (mittel)

MuPDF ist C-Code, der nicht vertrauenswürdige Dateien parst. Ein manipuliertes PDF kann im schlimmsten Fall den Prozess beenden oder Speicher fressen.

**Gegenmaßnahme [E]:** Extraktion in einem Subprozess mit Timeout und Speicherlimit (`RLIMIT_AS`), nicht im API-Worker. Kostet ~30 Zeilen und ist im Loom gut erklärbar.

### R8 — Service-Role-Key hebelt RLS aus (mittel)

Ein Backend, das mit dem Service-Role-Key arbeitet, umgeht jede RLS-Policy. Dann ist RLS Dekoration. Die Architektur muss explizit regeln, wo der Service-Role-Key benutzt wird und wo das Nutzer-JWT (Abschnitt 7).

### Offene Fragen an dich → Abschnitt 13

---

## 3. Architekturvarianten

Alle drei Varianten erfüllen die funktionalen Anforderungen. Sie unterscheiden sich in Aufwand, Risiko und darin, was sie über den Entwickler aussagen.

### Variante A — Supabase-only (Edge Functions, kein eigener Server)

Angular (statisch) → Supabase Auth / Postgres / Storage / Edge Functions. PDF-Extraktion in TypeScript (`unpdf` o. ä.) innerhalb einer Edge Function.

- **+** Ein Deploy-Ziel, kein Container, minimale Betriebskosten, kein JWT-Bridging, RLS greift überall natürlich.
- **−** Das 2-s-CPU-Limit (R4) ist für die Extraktion ein reales Problem. Umgehungen (Function pro Seitenbereich, parallel aufrufen) sind genau die Art von Komplexität, die als Overengineering gelesen wird.
- **−** TS-PDF-Bibliotheken liefern schlechteren Zugriff auf Wortkoordinaten als PyMuPDF. Das trifft die riskanteste Anforderung.
- **−** Python-Kompetenz und pytest bleiben ungenutzt.

### Variante B — Supabase als Plattform + eigener Python-Service **[E]**

Angular (statisch) → FastAPI (Docker) → Supabase (Postgres + pgvector, Auth, Storage).
Angular nutzt `supabase-js` **nur für Auth** (Session, Token-Refresh). Alle Daten laufen über FastAPI.
FastAPI erzeugt pro Request einen Supabase-Client mit dem **Nutzer-JWT** — RLS bleibt also auch hinter der API aktiv. Der Service-Role-Key wird ausschließlich im Ingestion-Pfad verwendet.
Ingestion läuft asynchron als FastAPI-BackgroundTask, der Status steht als Spalte an der Quelle, das Frontend pollt.

- **+** PyMuPDF mit Wort-Bounding-Boxes — genau das Werkzeug für die härteste Anforderung.
- **+** Zwei Autorisierungsschichten (API-Logik + RLS), sauber begründbar.
- **+** Ein Ort für Rate Limiting, Validierung, Prompt-Handling, Provider-Abstraktion.
- **+** pytest, Docker, CI — bestehender Stack, hohe Geschwindigkeit.
- **−** Zwei Komponenten statt einer, JWT-Verifikation nötig.
- **−** Service-Role-Key muss diszipliniert behandelt werden (R8).

### Variante C — Vollständig eigener Stack (FastAPI + eigenes Postgres + eigenes Auth)

- **+** Maximale Kontrolle, keine Vendor-Bindung.
- **−** Eigenes Auth bauen ist bei „Sicherheit beim Login" als Bewertungskriterium ein unnötiges Risiko. Kein RLS, kein Storage, keine Signed URLs — alles selbst.
- **−** Mehr Code, mehr Betrieb, langsamer. Ignoriert außerdem die im Gespräch besprochenen Technologien.
- Dient hier als Vergleichsmaßstab, nicht als Kandidat.

### Vergleich

| Kriterium | A: Supabase-only | **B: Supabase + Python** | C: Eigener Stack |
|---|---|---|---|
| Entwicklungsaufwand | mittel (CPU-Workarounds) | **mittel** | hoch |
| Risiko bei Zitat-Navigation | **hoch** (schwache Koordinaten-APIs) | **niedrig** (PyMuPDF) | niedrig |
| Sicherheit | sehr gut (RLS überall) | **sehr gut** (RLS + API-Autorisierung) | mittel (eigenes Auth) |
| Wartbarkeit | gut | **gut** | mittel |
| Testbarkeit | mittel (Deno-Tooling) | **sehr gut** (pytest, Fakes) | sehr gut |
| Deployment | **sehr einfach** | einfach (1 Container) | mittel |
| Betriebskosten | **am niedrigsten** | niedrig (+ ~5 €/Mon. VPS) | niedrig |
| Passung zu meinem Stack | gering | **hoch** | hoch |
| Zeigt Lernbereitschaft | hoch | **hoch** | gering |

---

## 4. Empfehlung

**Variante B.** Ausschlaggebend ist nicht die Stack-Präferenz, sondern R4 und R1: Das CPU-Limit schließt die Extraktion in Edge Functions praktisch aus, und PyMuPDF ist für die Koordinaten-Anforderung deutlich das bessere Werkzeug. Variante B bleibt dabei nah am bestehenden Stack, nutzt Supabase dort, wo es echten Mehrwert liefert (Auth, RLS, Storage, pgvector), und baut nichts selbst, was Supabase besser kann.

**Deployment [E]:** Ein einziges Docker-Image, das FastAPI und das gebaute Angular-Bundle als statische Dateien ausliefert. Eine URL, kein CORS, ein Deploy-Schritt, Caddy davor auf einem Hetzner-VPS. Das ist weniger Infrastruktur als zwei getrennte Hostings und zeigt gleichzeitig Docker/Linux-Kompetenz.

---

## 5. Evaluation: Supabase und LangChain

Beide Technologien wurden im Gespräch erwähnt. Sie werden hier nur dort eingesetzt, wo sie konkret etwas lösen.

### Supabase — eingesetzt

| Baustein | Nutzen | Urteil |
|---|---|---|
| Auth | Fertige, geprüfte E-Mail/Passwort-Authentifizierung inkl. Token-Refresh. Eigenbau wäre hier reines Risiko. | **ja** |
| Postgres + pgvector | Relationale Daten und Vektoren in einer Datenbank. Kein separater Vektorstore, keine Konsistenzprobleme. Kein Pinecone/Qdrant nötig. | **ja** |
| Row Level Security | Mandantentrennung in der Datenbank statt nur in der Anwendung. Genau das Kriterium, das der Arbeitgeber nennt. | **ja** |
| Storage | Privater Bucket, Policies pro Pfad, Signed URLs für den Viewer. | **ja** |
| Edge Functions | Würde einen zweiten Laufzeitort und ein zweites Testsetup einführen, ohne Problem zu lösen (R4). | **nein** |
| Realtime | Status-Polling reicht und ist einfacher zu testen. | **nein (optional später)** |

### LangChain — teilweise eingesetzt

Die ehrliche Antwort: LangChain löst hier zwei Probleme gut und drei schlecht.

| Baustein | Entscheidung | Begründung |
|---|---|---|
| `langchain-text-splitters` (`RecursiveCharacterTextSplitter` mit `add_start_index`) | **ja** | Bewährtes Chunking, und `add_start_index` liefert genau die Zeichen-Offsets, die für das Koordinaten-Mapping gebraucht werden. Kleines, eigenständiges Paket. |
| Model-Provider-Abstraktion (`init_chat_model`, `langchain-openai` / `langchain-anthropic`) | **ja** | Erfüllt die im Gespräch besprochene Provider-Abstraktion mit einer einheitlichen Schnittstelle, Streaming, Retries mit Backoff und einheitlichem Token-Usage. Eigenbau wäre hier Reimplementierung. |
| Test-Doubles (`FakeListChatModel`, `DeterministicFakeEmbedding`) | **ja** | Deterministische Tests ohne Netzwerk, ohne eigene Mock-Klassen. |
| `PGVector` / `PGVectorStore` als Vektorstore | **nein** | Bringt ein eigenes Schema mit JSONB-Metadaten mit. Das kollidiert mit typisierten Spalten, Fremdschlüsseln und RLS-Policies — also exakt mit der Sicherheitsarchitektur. Stattdessen eine eigene `match_chunks`-SQL-Funktion: ~20 Zeilen SQL, volle Kontrolle, RLS greift. |
| Document Loader (`PyMuPDFLoader`) | **nein** | Liefert Seitentext ohne Wortkoordinaten. Die Extraktion muss ohnehin eigene Wege gehen (Abschnitt 6). |
| Chains / LCEL / Agents / Memory | **nein** | Die Pipeline besteht aus drei expliziten Schritten. Eine Chain-Abstraktion darüber macht Debugging und Tests schwerer, nicht leichter. |

Das ist bewusst eine gemischte Antwort: Bibliothek nutzen, wo sie trägt; selbst bauen, wo sie im Weg steht. Genau diese Abwägung nennt die Aufgabenstellung als Bewertungskriterium.

---

## 6. Kernstück: Zitat → PDF-Fundstelle

Der Weg vom generierten Zitat zur markierten Stelle im PDF, in fünf Schritten.

### 6.1 Extraktion — Seitentext aus der Wortliste erzeugen

PyMuPDF liefert mit `page.get_text("words")` pro Wort ein Tupel aus Rechteck, Wort, Block-, Zeilen- und Wortnummer. Statt zusätzlich `get_text("text")` aufzurufen, wird der Seitentext **aus eben dieser Wortliste zusammengesetzt** — Wörter mit Leerzeichen verbunden, Zeilenumbruch bei Wechsel der Zeilennummer. Dabei wird für jedes Wort sein Zeichen-Offset im erzeugten Text mitgeschrieben.

Damit existiert eine exakte, verlustfreie Abbildung `Zeichen-Offset → Wort → Rechteck`. Das eliminiert R2 vollständig, statt es durch Heuristiken abzumildern.

### 6.2 Chunking — seitenweise

Gechunkt wird pro Seite, nicht über Seitengrenzen hinweg. Ein Chunk gehört damit immer zu genau einer Seite, und das Zitat hat eine eindeutige Zielseite.

**Bewusster Kompromiss:** Ein Absatz, der über einen Seitenumbruch läuft, wird geteilt. Der Preis ist etwas schlechterer Kontext an Seitengrenzen; der Gewinn ist ein erheblich einfacheres und testbareres Zitatmodell. Für ein MVP ist das die richtige Seite des Tauschs. Dokumentiert als ADR.

### 6.3 Koordinaten — normalisiert speichern

Aus `chunk_start`/`chunk_end` ergibt sich die Menge der enthaltenen Wörter. Diese werden nach Zeilennummer gruppiert und pro Zeile zu einem Rechteck vereinigt. Ergebnis: wenige saubere Zeilenrechtecke statt eines Rechtecks pro Wort.

Gespeichert wird **normalisiert auf 0..1** relativ zu Seitenbreite und -höhe, Ursprung oben links:

```
{ "page": 7, "rects": [ {"x":0.12,"y":0.43,"w":0.76,"h":0.021}, ... ] }
```

Das Frontend multipliziert nur noch mit `viewport.width` / `viewport.height`. Kein `convertToViewportPoint`, kein Y-Flip, kein Zoom-Sonderfall — die gesamte Klasse von Koordinatenfehlern (R1) entfällt per Datenformat statt per Sorgfalt.

Offen und im Spike zu verifizieren: Verhalten bei rotierten Seiten. Fixture mit 90°-Rotation gehört in die Testsuite.

### 6.4 Zitat-Validierung — der eigentliche Sicherheitspunkt

Die Anforderung lautet: Quellenreferenzen dürfen nicht auf frei generierten Angaben des LLM beruhen. Lösung:

1. Die abgerufenen Chunks werden dem Modell als `[1]`…`[k]` präsentiert. Die Zuordnung `Index → Chunk-UUID` bleibt serverseitig.
2. Das Modell darf **ausschließlich Indizes** ausgeben, keine Seitenzahlen, keine Dateinamen.
3. Der Server parst die Marker, verwirft jeden Index außerhalb von `1..k` und schlägt die Zitatdaten — Dokument, Seite, Rechtecke — **allein aus der Datenbankzeile** nach.

Das Modell kann damit strukturell keine Fundstelle erfinden. Es kann nur auf eine falsche echte Stelle zeigen, und das ist ein Qualitäts-, kein Integritätsproblem.

**Zweite Stufe [E]:** Das Modell gibt zusätzlich ein kurzes wörtliches Zitat aus. Der Server prüft per normalisiertem Substring-Vergleich, ob es tatsächlich im Chunk steht. Schlägt das fehl, wird das Zitat verworfen, die Chunk-Referenz bleibt. Kostet wenige Zeilen und ist ein gutes Testobjekt.

### 6.5 Darstellung

`pdfjs-dist` direkt in einer schlanken Angular-Komponente. Wrapper wie `ng2-pdf-viewer` kapseln den Standard-Viewer und erschweren eigene Overlays genau dort, wo das Produkt seinen Kern hat. Gerendert wird: Seite anspringen, absolut positionierte Overlay-Divs über den Rechtecken, in den Viewport scrollen.

Die PDF-Datei selbst kommt über eine kurzlebige Signed URL aus dem privaten Bucket.

---

## 7. Datenmodell und Sicherheit

### 7.1 Schema (Entwurf)

```
profiles      (id → auth.users)
notebooks     (id, owner_id → auth.users, title, created_at, updated_at)
sources       (id, notebook_id → notebooks, filename, storage_path, page_count,
               byte_size, status, error_code, created_at)
chunks        (id, source_id → sources, notebook_id, page_number, chunk_index,
               content, char_start, char_end, rects jsonb, embedding vector(N))
messages      (id, notebook_id → notebooks, role, content, created_at)
citations     (id, message_id → messages, chunk_id → chunks, marker, quote)
```

`chunks.notebook_id` ist denormalisiert — das hält Retrieval-Filter und RLS-Policy ohne Join schnell.

### 7.2 Autorisierung in zwei Schichten

| Schicht | Mechanismus |
|---|---|
| RLS (Datenbank) | Policy auf jeder Tabelle. `notebooks`: `owner_id = auth.uid()`. Nachgelagerte Tabellen transitiv über das Notebook. Entspricht dem offiziellen Supabase-Muster für RAG mit Berechtigungen. |
| API (FastAPI) | Jeder Endpunkt verifiziert das JWT und prüft die Zugehörigkeit explizit. Datenzugriffe laufen über einen Client mit dem **Nutzer-JWT**, nicht mit dem Service-Role-Key. |

**Regel für den Service-Role-Key:** nur im Ingestion-Pfad (Masseninsert von Chunks), niemals in einem Request-Handler, der Nutzerdaten liest, und niemals im Frontend-Bundle. Nur `SUPABASE_URL` und der Anon-Key gehen ins Frontend.

**JWT-Verifikation:** gegen den JWKS-Endpunkt des Projekts (asymmetrische Signing Keys), nicht gegen ein geteiltes HS256-Secret. *Aktuelle Konfiguration in AP 0c zu verifizieren.*

### 7.3 Storage

Privater Bucket. Pfadschema `{user_id}/{notebook_id}/{source_id}.pdf`, Storage-Policy prüft `(storage.foldername(name))[1] = auth.uid()::text`. Zugriff ausschließlich über kurzlebige Signed URLs.

### 7.4 Upload-Weg **[E]**

Upload **durch FastAPI**, nicht direkt vom Browser in den Storage. Begründung: ein einziger Kontrollpunkt für Magic-Byte-Prüfung (`%PDF-`), Größenlimit, Seitenzahl-Limit und Rate Limiting, bevor überhaupt etwas gespeichert wird. Gestreamt in eine temporäre Datei mit hartem Größen-Cap.

Der Direktupload in den Storage ist der Skalierungspfad und wird als Alternative im ADR festgehalten — für Dateien in MVP-Größe ist der Proxy einfacher zu sichern und zu testen.

### 7.5 Weitere Maßnahmen

- PDF-Parsing im Subprozess mit Timeout und `RLIMIT_AS` (R7)
- Dokumenteninhalt im Prompt klar als Daten abgegrenzt, keine Tools für das Modell
- Antwort-Rendering ohne rohes HTML, Markdown sanitized (R6)
- Fehlermeldungen: fachliche Codes nach außen, Details nur ins Log
- Keine Secrets im Repository, `.env.example` ohne Werte
- Rate Limits pro Nutzer: Uploads/Tag, Fragen/Minute, Fragen/Tag; harte Obergrenzen für Seitenzahl, Chunk-Zahl, Kontextgröße und Antwort-Tokens (R5)

---

## 8. Fehlerbehandlung

Jeder Fall bekommt einen stabilen Fehlercode, eine verständliche deutsche Meldung und einen Test.

| Fall | Verhalten |
|---|---|
| Keine PDF-Datei / falscher Typ | Ablehnung vor dem Speichern, Hinweis auf unterstützte Formate |
| Beschädigtes PDF | Quelle auf `failed`, Meldung „Datei konnte nicht gelesen werden" |
| Verschlüsseltes PDF | Explizite Ablehnung, nicht als „beschädigt" tarnen |
| PDF ohne extrahierbaren Text | `failed` mit Hinweis, dass gescannte Dokumente (OCR) nicht unterstützt werden |
| Zu groß / zu viele Seiten | Ablehnung mit konkretem Limit in der Meldung |
| Embedding- oder LLM-Aufruf schlägt fehl | Retry mit Backoff; danach `failed` bzw. Fehlermeldung im Chat, Verlauf bleibt intakt |
| Keine relevante Fundstelle | Unterhalb des Ähnlichkeitsschwellwerts wird **gar kein** LLM-Aufruf gemacht. Antwort: „In den Quellen dieses Notebooks findet sich dazu nichts." |
| Ungültige Zitatreferenz | Marker wird verworfen, Antwort bleibt erhalten, Vorgang wird geloggt |
| Unautorisierter Zugriff | 404 statt 403, damit die Existenz fremder Ressourcen nicht preisgegeben wird |
| Verarbeitung läuft noch | Quelle als `processing` sichtbar, Frage möglich, Hinweis auf noch nicht fertige Quellen |

---

## 9. MVP-Abgrenzung

**Im MVP:** die neun Anforderungen aus Abschnitt 1, die Sicherheitsmaßnahmen aus Abschnitt 7, die Fehlerfälle aus Abschnitt 8, Tests, Doku, Deployment, Testzugang.

**Bewusst außerhalb** (jeweils mit einem Satz Begründung im README):

OCR für gescannte PDFs · weitere Dateiformate · Notebook-Teilen und Kollaboration · Zusammenfassungen, FAQ, Audio Overview, Mind Maps · Reranking und Hybrid-Suche (BM25) · chunk-übergreifende Seitenwechsel · Volltextsuche in Quellen · Export · Mehrsprachigkeit der Oberfläche · Admin-Bereich · Observability über strukturiertes Logging hinaus.

**Grenzfälle, bewertet:**

- *Quelle löschen* — nicht gefordert (nur Notebooks), aber 20 Zeilen und ohne sie wirkt das Produkt kaputt. **[E] rein, am Ende, wenn der Kern steht.**
- *Antwort-Streaming* — nicht gefordert, verbessert aber die wahrgenommene Qualität im Loom-Video deutlich. **[E] optional nach dem Kern.**
- *Passwort-Reset* — kommt mit Supabase Auth praktisch geschenkt. **[E] rein.**

---

## 10. Implementierungsplan

Riskantes zuerst. Jedes Arbeitspaket endet mit lauffähigem Zustand, grünen Tests und einem eigenen Commit.

### Phase 0 — Fundament und Risiko-Spikes

| AP | Inhalt | Akzeptanzkriterium |
|---|---|---|
| 0a | Repo-Skeleton, `AGENTS.md`, `CLAUDE.md`, `.env.example`, lokales Supabase via CLI, CI-Gerüst (Lint, Typecheck, leere Testsuites) | `docker compose up` + `supabase start` laufen, CI ist grün |
| 0b | **Spike Zitat-Navigation.** PyMuPDF-Extraktion → Offsets → normalisierte Rechtecke → minimale Angular-Seite mit pdfjs-dist, die einen vorgegebenen Chunk markiert. Inkl. rotiertem Fixture | Highlight sitzt in einem bekannten Fixture-PDF korrekt, bei zwei Zoomstufen und auf einer rotierten Seite |
| 0c | **Spike Auth/RLS.** JWT-Verifikation via JWKS in FastAPI, eine RLS-geschützte Tabelle, Cross-User-Test | Test „Nutzer B liest Datensatz von Nutzer A" schlägt auf DB-Ebene fehl |

Erst wenn 0b und 0c stehen, beginnt Produktentwicklung. Das ist der Punkt, an dem ein falscher Architekturentscheid am billigsten korrigierbar ist.

### Phase 1 — Kern

| AP | Inhalt |
|---|---|
| 1 | Schema, Migrationen, RLS-Policies, vollständige RLS-Testsuite |
| 2 | Auth im Frontend (Registrierung, Login, Guard, Session-Refresh) |
| 3 | Notebook-CRUD: API, UI, Tests |
| 4 | Upload: Validierung, Storage-Policies, Quelle anlegen, Statusanzeige |
| 5 | Ingestion: Extraktion → Chunking → Embeddings → Persistenz, Status, Fehlerpfade, Unit-Tests mit Fake-Embeddings |
| 6 | Retrieval: `match_chunks`-RPC, Schwellwert, Notebook-Isolation, Tests |
| 7 | Antwortgenerierung: Prompt, Provider-Abstraktion, Zitat-Parsing und -Validierung, Tests inkl. halluziniertem Index |
| 8 | Chat-UI, Verlaufspersistenz, Folgefragen inkl. Query-Rewriting |
| 9 | PDF-Viewer, Zitat-Sprung, Highlight (baut auf 0b auf) |

### Phase 2 — Härtung und Abgabe

| AP | Inhalt |
|---|---|
| 10 | Fehlerbehandlung vollständig, Leerzustände, Ladezustände |
| 11 | Responsive-Durchgang, mobile Bedienbarkeit des Viewers |
| 12 | Rate Limiting und Kostenobergrenzen |
| 13 | Playwright-E2E, CI vollständig |
| 14 | Deployment, Testzugang, README, `docs/architecture.md`, ADRs |
| 15 | Loom-Vorbereitung: Drehbuch, Demo-Notebook mit geeignetem PDF |

---

## 11. Teststrategie

Risikoorientiert, nicht nach Coverage-Prozenten.

| Ebene | Werkzeug | Inhalt |
|---|---|---|
| Unit Backend | pytest | Offset→Rechteck-Mapping gegen Golden Fixtures · Chunking · Zitat-Parsing und -Validierung · PDF-Validierung (beschädigt, verschlüsselt, textlos, zu groß) · Prompt-Aufbau |
| Integration | pytest + lokales Supabase | **RLS-Policies als eigene Suite** — für jede Tabelle: Eigentümer darf, Fremder darf nicht · `match_chunks` liefert nur Chunks des angefragten Notebooks · Storage-Policies |
| Unit Frontend | Vitest (ab Angular 21 Standard-Runner) | Komponenten- und Service-Logik, Zitat-Klick → Viewer-Zustand, Fehlerzustände |
| E2E | Playwright | Registrieren → Notebook anlegen → PDF hochladen → warten bis fertig → Frage stellen → Antwort mit Zitat → Zitat klicken → Viewer zeigt richtige Seite mit Highlight. Separat: zweiter Nutzer sieht das Notebook des ersten nicht |
| CI | GitHub Actions | Lint, Typecheck, pytest, Vitest, Playwright — ohne einen einzigen kostenpflichtigen API-Aufruf |

**Externe KI-Dienste in Tests:** `ChatModel` und `Embeddings` sind Ports; per Umgebungsvariable `LLM_PROVIDER=fake` greifen deterministische Test-Doubles (LangChains `FakeListChatModel` und `DeterministicFakeEmbedding`). Damit sind alle Tests reproduzierbar und kostenfrei. Ein separater, manuell gestarteter Smoke-Test prüft die echten Provider.

---

## 12. Bibliotheken — Stand der Recherche

Verifiziert am 2026-12-22, Quellen am Ende.

| Zweck | Wahl | Anmerkung |
|---|---|---|
| PDF-Extraktion | PyMuPDF | `get_text("words")` liefert Wort-Rechtecke in Punkt-Koordinaten relativ zur unrotierten Seite. `pymupdf4llm` mit `page_chunks=True` wurde geprüft, liefert aber nicht die Offset-Granularität, die das Mapping braucht — eigene Extraktion ist hier richtig |
| Chunking | `langchain-text-splitters` | `add_start_index=True` liefert die benötigten Offsets |
| Provider-Abstraktion | `init_chat_model` + `langchain-openai` / `langchain-anthropic` | Einheitliche Schnittstelle, automatische Retries mit Backoff |
| Vektorsuche | pgvector in Supabase, eigene SQL-Funktion | HNSW mit `vector_cosine_ops`. Bei selektiven Filtern kann HNSW weniger Treffer liefern als `match_count`; pgvector 0.8 adressiert das mit `hnsw.iterative_scan`. Installierte Version in AP 0a prüfen. Ab 3072 Dimensionen wäre `halfvec` nötig |
| PDF-Viewer | `pdfjs-dist` | Direkt, ohne Wrapper-Bibliothek |
| Frontend | Angular 21 | Vitest ist dort Standard-Test-Runner, zoneless ist Default. Offizielle Release Notes in AP 0a gegenprüfen |
| Rate Limiting | Zähler in Postgres | Überlebt Neustarts, ist testbar; In-Memory-Lösungen sind es nicht |

---

## 13. Offene Entscheidungen — brauche ich von dir

| # | Frage | Meine Empfehlung |
|---|---|---|
| 1 | **LLM- und Embedding-Provider?** Bestimmt Embedding-Dimension und damit das Schema | Antwortgenerierung über Claude, Embeddings über OpenAI `text-embedding-3-small` (1536 Dim., günstig, HNSW-tauglich). Zwei Provider demonstrieren die Abstraktion nebenbei glaubhaft |
| 2 | **Supabase Free oder Pro?** Siehe R3 — pausierte Projekte sind ein Abgaberisiko | Pro für die Dauer der Bewerbung. 25 $ als Versicherung gegen eine tote Demo-URL |
| 3 | **Deployment-Ziel?** | Hetzner-VPS mit Docker und Caddy — nutzt deine Stärke und ist im Loom gut zeigbar |
| 4 | **Sprache der Oberfläche?** | Deutsch, passend zum Arbeitgeber |
| 5 | **Registrierung offen oder geschlossen?** Offene Registrierung auf öffentlicher URL ist Missbrauchsfläche | Offen lassen, damit der volle Auth-Flow prüfbar ist, aber mit strengen Rate Limits und ohne E-Mail-Bestätigung für den Testzugang |
| 6 | **Antwort-Streaming?** | Nach dem Kern, falls Zeit — nicht gefordert, aber im Video wirkungsvoll |
| 7 | **Limits?** Max. Dateigröße, Seiten pro PDF, Fragen pro Tag | 25 MB, 200 Seiten, 50 Fragen/Tag/Nutzer als Startwerte. Die Seitengrenze steht seit dem 2026-12-28 auf 400 — siehe E-30; sie war als Startwert gesetzt und sicherte den Speicherengpass aus F-35 ab, den es nicht mehr gibt. |

---

## Quellen

- [Supabase: Edge Functions Limits](https://supabase.com/docs/guides/functions/limits)
- [Supabase: Background Tasks](https://supabase.com/docs/guides/functions/background-tasks)
- [Supabase: Storage File Limits](https://supabase.com/docs/guides/storage/uploads/file-limits)
- [Supabase: Standard Uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads)
- [Supabase: RAG with Permissions](https://supabase.com/docs/guides/ai/rag-with-permissions)
- [Supabase: HNSW Indexes](https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes)
- [Supabase: Semantic Search](https://supabase.com/docs/guides/ai/semantic-search)
- [pgvector 0.8.0 Release Notes](https://www.postgresql.org/about/news/pgvector-0.8.0-released-2952/)
- [PyMuPDF: TextPage](https://pymupdf.readthedocs.io/en/latest/textpage.html)
- [PyMuPDF: Appendix — Details on Text Extraction](https://pymupdftest.readthedocs.io/en/stable/app1.html)
- [LangChain: Models / init_chat_model](https://docs.langchain.com/oss/python/langchain/models/index.html)
- [langchain-postgres (GitHub)](https://github.com/langchain-ai/langchain-postgres)
- [Nutrient: PDF.js Text Highlight Annotations](https://www.nutrient.io/blog/pdfjs-text-highlight-annotations/)
- [Ninja Squad: What's new in Angular 21.0](https://blog.ninja-squad.com/2025/11/20/what-is-new-angular-21.0)
