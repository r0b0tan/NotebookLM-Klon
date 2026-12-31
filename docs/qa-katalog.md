# QA-Katalog — Abnahme von Hand vor dem Betrieb

Abgeleitet aus den neun Anforderungen des Arbeitgebers
([discovery.md, Abschnitt 1](discovery.md)). Jede Anforderung bekommt eigene
Faelle; nichts darueber hinaus. Was nicht in der Liste des Arbeitgebers steht,
steht auch hier nicht.

**Wofuer dieser Katalog da ist.** Die automatischen Tests pruefen Einzelteile
und einen Durchstich. Was sie nicht pruefen, ist der Eindruck: ob die
Anwendung als Ganzes benutzbar ist, ob Meldungen verstaendlich sind, ob etwas
hakt. Das entscheidet ein Mensch, nicht eine Zusicherung.

**Wofuer er nicht da ist.** Er ersetzt keinen automatischen Test. Faellt hier
etwas auf, gehoert die Zusicherung danach in die Testsuite — sonst faellt es
beim naechsten Mal wieder von Hand auf.

**Die Spalte „Automatisch?"** sagt, ob derselbe Sachverhalt bereits
automatisch geprueft wird. Faelle mit **nein** sind die, bei denen dieser
Durchgang allein steht; sie sind zuerst zu machen, wenn die Zeit knapp wird.
**teilweise** heisst: Die Mechanik ist abgesichert, aber nicht der Weg, auf
dem sie im Betrieb ausgeloest wird — etwa ein wirklich erschlagener Prozess.

---

## Vorbereitung

```bash
# 1. Supabase lokal starten, Migrationen einspielen
supabase start
supabase db reset

# 2. .env fuellen (Werte aus der laufenden Instanz)
supabase status -o json

# 3. Pruefdaten und Fixtures erzeugen
./.venv/bin/python backend/tests/fixtures/make_fixtures.py
set -a; source .env; set +a
./.venv/bin/python backend/scripts/export_spike_data.py
./.venv/bin/python backend/scripts/export_pipeline_citation.py

# 4. Backend und Frontend starten (zwei Terminals)
set -a; source .env; set +a
cd backend && ../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
cd frontend && npm start
```

Dann `http://127.0.0.1:4200` im Browser oeffnen.

**Zwei Pruefkonten anlegen.** Der Katalog braucht sie fuer die Abgrenzung
(Abschnitt 7). Eine Registrierung in der Oberflaeche gibt es **bewusst nicht**
(E-17) — die Konten legt ein Skript an. Dafuer muessen `PRUEFKONTEN_ZIEL`
(woertlich gleich `SUPABASE_URL`), `PRUEFER1_PASSWORT` und `PRUEFER2_PASSWORT`
in der `.env` stehen:

```bash
set -a; source .env; set +a
./.venv/bin/python backend/scripts/pruefkonten.py
```

Das ergibt `pruefer1@example.test` und `pruefer2@example.test`. Im Katalog
sind das **Konto A** und **Konto B**.

`PRUEFKONTEN_ZIEL` ist die Sicherung dagegen, dass dieses Skript versehentlich
auf eine andere Instanz zeigt (F-13). Es gehoert nur in die lokale `.env`,
nie in die des Servers.

**Vor dem ersten Durchgang: `LLM_PROVIDER` bewusst waehlen.**

| Wert | Was geprueft wird | Kostet |
|---|---|---|
| `fake` | Ablaeufe, Fehlerwege, Zitatmechanik, Oberflaeche | nein |
| `openai` | zusaetzlich die Antwortqualitaet und die echte Einbettung | ja, wenige Cent |

Der Katalog ist fuer `fake` geschrieben und dort vollstaendig durchfuehrbar.
Die mit **[echt]** markierten Faelle sagen erst mit `openai` etwas aus.

### Testdaten

Die Fixtures liegen nach Schritt 3 in `backend/tests/fixtures/`:

| Datei | Wofuer |
|---|---|
| `rag.pdf` | der normale Fall: mehrere Seiten, durchsuchbarer Text |
| `multipage.pdf` | viele Seiten, fuer den Sprung auf eine hintere Seite |
| `no_text.pdf` | Seiten ohne Textschicht (gescanntes Dokument) |
| `broken.pdf` | beschaedigt, nicht lesbar |
| `gross.pdf` | ueberschreitet die Seitengrenze |
| `cropbox.pdf`, `rotated_cropbox.pdf` | beschnitten und gedreht — fuer den Sitz der Markierung |
| `folgefrage.pdf` | zwei aehnliche Bauteile, fuer Folgefragen |

Eine Datei, die **kein** PDF ist, braucht es auch — etwa ein Bildschirmfoto.

---

## 1. Notizbuecher anlegen, umbenennen, loeschen

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-01 | Anlegen | Titel eingeben, „Anlegen" | Das Notizbuch steht **genau einmal** in der Liste, **oben**. Das Eingabefeld ist leer. | ja |
| QA-02 | Anlegen ohne Titel | Feld leer lassen, „Anlegen" | „Bitte gib einen Namen ein." Der Dialog bleibt offen, es entsteht nichts. | nein |
| QA-58 | Titel aus Leerzeichen | Ins Titelfeld nur Leerzeichen tippen, „Anlegen" | Wie QA-02: „Bitte gib einen Namen ein." Der Dialog bleibt offen, es entsteht nichts. (Die API lehnt denselben Fall mit „Bitte einen Titel eingeben" ab statt mit einem Serverfehler — das deckt der Testlauf, nicht die Hand.) | ja |
| QA-03 | Anlegen im Wettlauf | Seite neu laden und **sofort** Titel tippen und abschicken, bevor die Liste erscheint | Das Notizbuch steht genau einmal da und verschwindet nicht wieder. Siehe F-33. | ja |
| QA-04 | Umbenennen | „Umbenennen", neuen Titel, „Speichern" | Die Zeile zeigt den neuen Titel, die Liste springt nicht. | nein |
| QA-05 | Umbenennen abbrechen | „Umbenennen", Titel aendern, „Abbrechen" | Der alte Titel steht wieder da. | nein |
| QA-06 | Loeschen mit Rueckfrage | „Loeschen" | Es wird **gefragt**, bevor etwas passiert, und der Hinweis nennt Quellen und Verlauf. | nein |
| QA-07 | Loeschen abbrechen | Rueckfrage verneinen | Nichts passiert. | nein |
| QA-08 | Loeschen bestaetigen | Rueckfrage bejahen | Das Notizbuch verschwindet; nach dem Neuladen ist es weg. | ja |
| QA-09 | Leere Liste | Alle Notizbuecher loeschen | Die Seite sagt, dass noch keines da ist, und erklaert den naechsten Schritt. | nein |

## 2. PDFs hochladen und verarbeiten

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-10 | Normaler Upload | `rag.pdf` waehlen | Die Quelle erscheint, zeigt einen Zwischenstand und wird **fertig**. Ohne Neuladen. | ja |
| QA-11 | Zweite Quelle | `multipage.pdf` dazu | Beide stehen in der Liste, beide fertig. | nein |
| QA-12 | Kein PDF | Bildschirmfoto waehlen | „Keine PDF-Datei. Bitte eine PDF-Datei hochladen." Kein Eintrag bleibt haengen. | nein |
| QA-13 | Ohne Textschicht | `no_text.pdf` | „Gescannte Dokumente werden nicht unterstuetzt." — die Meldung sagt, **woran** es lag. | ja |
| QA-14 | Beschaedigt | `broken.pdf` | „Datei konnte nicht gelesen werden. Bitte eine unbeschaedigte Fassung hochladen." Kein „Erneut verarbeiten". | nein |
| QA-15 | Zu viele Seiten | `zu_viele_seiten.pdf` | „Zu viele Seiten. Bitte ein kuerzeres Dokument hochladen." Die Fixture liegt per Bauart ueber `MAX_PAGES_PER_PDF`; eine Zahl steht hier bewusst nicht, weil genau das Auseinanderlaufen den Fall einmal unbrauchbar gemacht hat (F-38). | nein |
| QA-16 | Zu gross | Datei oberhalb von `MAX_UPLOAD_BYTES` (Standard 25 MiB) | „Datei zu gross" mit der Grenze, und zwar ohne dass die Datei erst hochgeladen wird. | nein |
| QA-17 | Waehrend der Verarbeitung fragen | Direkt nach dem Upload eine Frage stellen | „Fragen" ist gesperrt, und die Zeile darueber sagt, welche Datei noch verarbeitet wird. Keine halbe Antwort. | nein |
| QA-54 | **Dieselbe Datei zweimal** | `rag.pdf` hochladen, warten, dann **dieselbe Datei** noch einmal waehlen | Die Meldung nennt die vorhandene Quelle beim Namen. Die Liste zeigt sie weiterhin **genau einmal**, auch nach dem Neuladen. | ja |
| QA-55 | Dieselbe Datei umbenannt | `rag.pdf` zu `rag-kopie.pdf` kopieren und hochladen | Ebenfalls abgewiesen — erkannt werden die Bytes, nicht der Dateiname. | ja |
| QA-56 | Doppelklick auf „Hochladen" | Dieselbe Datei zweimal **unmittelbar** hintereinander abschicken, ohne das Ende abzuwarten | Genau eine Quelle entsteht. Keine halbe Zeile, kein zweiter Balken. Dieselbe Falle wie QA-03. | teilweise |
| QA-57 | Dieselbe Datei im anderen Notizbuch | `rag.pdf` in einem **zweiten** Notizbuch hochladen | Geht durch: Die Sperre gilt je Notizbuch, nicht je Konto. | ja |

## 3. Fragen stellen, Antwort mit Zitaten

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-18 | Frage mit Treffer | Frage zum Inhalt von `rag.pdf` | Antwort erscheint, mit mindestens einem anklickbaren Beleg. Jeder Beleg nennt Datei und Seite. | ja |
| QA-19 | Keine passende Stelle | Frage zu einem voellig fremden Thema | „Zu dieser Frage findet sich keine passende Stelle in den Quellen." **Kein** erfundener Text. | nein |
| QA-62 | **[echt]** Steht nicht im Dokument | Nach etwas fragen, das thematisch passt, aber nicht dasteht | „Die gefundenen Textstellen beantworten diese Frage nicht." **Ohne** anklickbaren Beleg, auch nach dem Neuladen. | teilweise |
| QA-20 | Leere Frage | Absenden ohne Eingabe, auch nur mit Leerzeichen | „Fragen" ist gesperrt, es geht nichts an den Server. | nein |
| QA-21 | Ohne Quelle | Neues Notizbuch, sofort fragen | „Bitte zuerst ein PDF hochladen." | ja |
| QA-22 | Waehrend die Antwort laeuft | Absenden und zusehen | Es ist sichtbar, dass etwas laeuft; kein doppeltes Absenden moeglich. | nein |
| QA-23 | **[echt]** Antwortqualitaet | Drei inhaltliche Fragen | Die Antworten stimmen inhaltlich und stuetzen sich auf die Belege. | nein |
| QA-24 | Kontingent | 50 Fragen an einem Tag stellen (oder `MAX_QUESTIONS_PER_DAY=2` setzen und neu starten) | „Das Fragenkontingent fuer heute ist aufgebraucht." | ja |

## 4. Vom Zitat zur Fundstelle springen

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-25 | Sprung | Auf einen Beleg klicken | Das PDF oeffnet **die genannte Seite**, die Markierung sitzt **auf dem belegten Text** — nicht daneben, nicht ueber der ganzen Seite. | ja |
| QA-26 | Hintere Seite | Beleg aus `multipage.pdf`, Seite weit hinten | Die richtige Seite wird gerendert, nicht die erste. | ja |
| QA-27 | Zoom | In der Leiste links vom PDF auf 175 % stellen, Beleg erneut anklicken | Die Markierung skaliert mit und verrutscht nicht. | ja |
| QA-28 | Beschnitten und gedreht | Beleg aus `rotated_cropbox.pdf` | Die Markierung sitzt richtig. Siehe F-01. | ja |
| QA-29 | Blaettern | Seite vor, Seite zurueck | Die Seitenanzeige stimmt; die Markierung bleibt an ihrer Seite. | nein |
| QA-30 | Zweiter Beleg | Einen anderen Beleg derselben Antwort anklicken | Es wird umgeschaltet, ohne dass das PDF komplett neu laedt. Siehe F-15. | nein |
| QA-59 | Stelle beim Zoomen | Von der Markierung wegscrollen, dann vergroessern | Die gelesene Stelle bleibt in der Mitte; der Betrachter springt nicht zur Markierung. | ja |
| QA-60 | Markierung ausblenden | Beleg anklicken, Auge in der Leiste anklicken, danach den Beleg erneut anklicken | Die Markierung verschwindet, Seite und Stelle bleiben. Der Klick auf den Beleg zeigt sie wieder. | ja |
| QA-61 | Seite ziehen | Auf 200 % stellen, die Seite mit gedrueckter Maustaste in alle Richtungen ziehen, auch ueber den Rand der Karte hinaus | Die Seite folgt der Maus bis in jede Ecke und bleibt nach dem Loslassen stehen. | ja |

## 5. Folgefragen im selben Verlauf

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-31 | Folgefrage ohne Subjekt | `folgefrage.pdf` hochladen, nach einem Bauteil fragen, dann „Und was kostet das?" | Die Antwort bezieht sich auf **dasselbe** Bauteil; die Belege zeigen auf dessen Seite. Siehe E-21. | ja |
| QA-32 | Themenwechsel | Danach nach dem **anderen** Bauteil fragen | Die Antwort springt mit; der Verlauf zieht nicht beim alten Thema fest. | nein |
| QA-33 | Verlauf sichtbar | Nach drei Runden hochscrollen | Fragen und Antworten stehen in der richtigen Reihenfolge, Belege an ihren Antworten. | nein |

## 6. Persistenz ueber Reload

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-34 | Neu laden | Nach einer beantworteten Frage F5 | Verlauf, Quellen und Belege sind noch da. | ja |
| QA-35 | Beleg nach Reload | Nach dem Neuladen einen alten Beleg anklicken | Der Sprung funktioniert weiterhin. | ja |
| QA-36 | Neuer Browser-Tab | Dasselbe Notizbuch in einem zweiten Tab oeffnen | Derselbe Stand. | nein |
| QA-37 | Nach dem Abmelden | Abmelden, wieder anmelden | Die Notizbuecher sind noch da. | nein |

## 7. Login, nur eigene Notizbuecher

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-38 | Anmelden | Gueltige Zugangsdaten | Weiterleitung auf die Notizbuchliste. | ja |
| QA-39 | Falsches Passwort | Falsche Zugangsdaten | Verstaendliche Meldung, **keine** Auskunft darueber, ob die Adresse existiert. | nein |
| QA-40 | Ohne Anmeldung | `/notizbuecher` direkt aufrufen | Weiterleitung zur Anmeldung. | ja |
| QA-41 | Nach dem Neuladen angemeldet | Angemeldet F5 druecken | Man landet **nicht** kurz auf der Anmeldeseite. | ja |
| QA-42 | Fremdes Notizbuch | Konto A legt ein Notizbuch an, Konto B ruft dessen URL direkt auf | Kein Zugriff, verstaendliche Meldung — keine Inhalte von A. | ja |
| QA-43 | Fremde Quelle | Als Konto B den Dateiendpunkt einer Quelle von A aufrufen — Rezept unten | Kein Zugriff, keine signierte URL. | ja |
| QA-44 | Abmelden | „Abmelden" | Zurueck zur Anmeldung; „Zurueck" im Browser zeigt keine Inhalte mehr. | nein |

## 8. Verstaendliche Fehlerfaelle

Hier geht es nicht darum, **dass** eine Meldung kommt — das pruefen die Tests
—, sondern **ob sie jemandem hilft**, der den Code nicht kennt.

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-45 | Backend weg | Uvicorn beenden, Frage stellen | Verstaendliche Meldung, kein Haenger, kein englischer Stacktrace. | nein |
| QA-46 | Backend kommt zurueck | Uvicorn wieder starten, „Erneut versuchen" im Banner, dann erneut fragen | Das Banner verschwindet, und es geht weiter, ohne Neuladen. | nein |
| QA-47 | Modell nicht konfiguriert | `LLM_PROVIDER=openai` ohne `OPENAI_API_KEY` starten, Frage stellen | Meldung „spaeter erneut versuchen" — und der Nutzer wird **nicht abgemeldet**. Siehe F-11. | ja |
| QA-48 | Jede Meldung lesen | Alle in diesem Katalog ausgeloesten Meldungen durchgehen | Deutsch, ohne Fachjargon, mit einem naechsten Schritt. Keine Codes, keine IDs. | nein |
| QA-52 | **Absturz mitten im Einlesen** | Grosses PDF hochladen, waehrend des Balkens `kill -9` auf uvicorn, neu starten, Notizbuch neu laden — Rezept unten | Die Quelle haengt **nicht** dauerhaft auf „wird verarbeitet": Sie steht auf fehlgeschlagen, zeigt **keinen** Balkenrest und bietet „Erneut verarbeiten" an. | teilweise |
| QA-53 | Fortschritt waehrend des Einlesens | Grosses PDF hochladen und zusehen | Der Balken laeuft vorwaerts, springt nie zurueck, erreicht 100 % erst am Ende der Phase und verschwindet rueckstandsfrei. | teilweise |

## 9. Mobil benutzbar

Im Browser auf ein schmales Geraet umstellen (z. B. 390 × 844) **und** auf
einem echten Telefon, falls erreichbar.

| ID | Fall | Schritte | Erwartet | Automatisch? |
|---|---|---|---|---|
| QA-49 | Alles erreichbar | Durchlauf von Anmeldung bis Beleg auf schmalem Geraet | Jeder Schritt ist erreichbar, nichts ueberlappt, nichts scrollt waagerecht. | ja |
| QA-50 | PDF auf schmalem Geraet | Beleg anklicken | Das PDF ist lesbar, die Markierung sichtbar. | nein |
| QA-51 | Tippen statt Klicken | Auf einem echten Telefon bedienen | Schaltflaechen sind gross genug, die Tastatur verdeckt das Eingabefeld nicht. | nein |

---

## Ergebnis festhalten

| Feld | |
|---|---|
| Datum | |
| Commit | `git rev-parse --short HEAD` |
| `LLM_PROVIDER` | |
| Browser und Version | |
| Faelle bestanden / gesamt | |

**Jeder Fehlschlag gehoert notiert mit:** ID, was passiert ist, was erwartet
war, und ob es ein Fehler in der Anwendung oder im Katalog ist. Ein Fall, der
nicht durchfuehrbar war, ist **nicht bestanden** — „uebersprungen" als
„in Ordnung" zu zaehlen ist der Fehler, der in diesem Projekt schon dreimal
Zeit gekostet hat (F-20, F-28, F-29).

## Rezept fuer QA-43

Der Dateiendpunkt liefert eine signierte URL und ist nicht ueber die
Oberflaeche erreichbar. Von Hand geht es auf zwei Wegen, einer genuegt.

`<A-ID>` ist die ID einer Quelle von Konto A. Sie steht im Netzwerkprotokoll
des Browsers (F12): als Konto A das PDF oeffnen und sie aus der Anfrage
`/api/sources/<A-ID>/file` ablesen. In der Adresszeile steht nur die ID des
**Notizbuchs** — mit ihr bekommt jedes Konto 404, und der Fall saehe zu Unrecht
bestanden aus.

### Weg 1: Browser-Konsole

In der Anwendung als Konto B anmelden, F12 → Konsole, `<A-ID>` ersetzen,
einfuegen. Chrome verlangt beim ersten Mal, vorher `allow pasting` einzutippen.

```js
(async () => {
  const id = '<A-ID>';
  const key = Object.keys(localStorage).find(k => k.endsWith('-auth-token'));
  const { access_token, user } = JSON.parse(localStorage.getItem(key));
  const r = await fetch('/api/sources/' + id + '/file', {
    headers: { Authorization: 'Bearer ' + access_token },
  });
  console.log(user.email, r.status, await r.json());
})();
```

Die Ausgabe nennt das angemeldete Konto, damit klar ist, wessen Zugriff
gerade geprueft wurde.

### Weg 2: Terminal

```bash
set -a; source .env; set +a

# Token fuer Konto B holen
TOKEN=$(curl -s "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"pruefer2@example.test\",\"password\":\"$PRUEFER2_PASSWORT\"}" \
  | ./.venv/bin/python -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')

# Damit die fremde Quelle anfragen
curl -s -o /dev/null -w '%{http_code}\n' \
  -H "Authorization: Bearer $TOKEN" \
  "http://127.0.0.1:8000/api/sources/<A-ID>/file"
```

### Erwartet

**404**, nicht 200 und nicht 500. Dass es 404 und nicht 403 ist, ist
Absicht — die Existenz fremder Daten wird nicht bestaetigt.

**Gegenprobe:** Dieselbe Abfrage als Konto A muss **200** und eine `url`
liefern. Ohne sie beweist das 404 nichts — ein Tippfehler in der ID ergibt
dasselbe.

**Kein Fehler:** Eine signierte URL, die Konto A bekommen hat, laesst sich
auch als Konto B oder ganz ohne Anmeldung oeffnen, bis sie ablaeuft
(`SIGNED_URL_TTL_SECONDS`). Geprueft wird die Berechtigung beim Ausstellen,
nicht beim Oeffnen. Dieser Fall prueft das Ausstellen.

## Rezept fuer QA-52 — Absturz mitten im Einlesen

Der Fall ist nicht ausgedacht: Seit `compose.yaml` ein `mem_limit` setzt, ist
ein erschlagener Prozess der **vorgesehene** Ausgang, wenn ein Dokument mehr
Speicher braucht als erlaubt. Dasselbe passiert bei einem Deploy zur Unzeit.
Entscheidend ist, dass danach kein `except` mehr laeuft -- niemand setzt den
Status, niemand raeumt den Fortschritt weg.

Damit die Pruefung nicht zehn Minuten dauert, wird die Frist fuer diesen
Durchgang verkuerzt. Sie steht sonst mit Absicht hoch, damit ein langes
Einlesen nicht faelschlich als abgebrochen gilt.

```bash
# 1. Backend mit kurzer Frist starten (nur fuer diese Pruefung!)
INGESTION_TIMEOUT_SECONDS=5 uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. In der Oberflaeche ein grosses PDF hochladen und warten, bis der
#    Balken sichtbar laeuft, etwa bei einem Viertel.

# 3. Den Prozess erschlagen -- kein SIGTERM, der raeumt auf:
pkill -9 -f "uvicorn app.main:app"

# 4. Nachsehen, dass die Zeile wirklich haengt:
psql "$DATENBANK" -c \
  "select status, phase, phase_fertig from sources order by updated_at desc limit 1"
#    erwartet: processing | lesen | <irgendeine Zahl>

# 5. Backend neu starten, diesmal normal, und das Notizbuch neu laden.
```

**Erwartet nach Schritt 5:** Die Quelle steht auf „fehlgeschlagen", daneben
der Knopf „Erneut verarbeiten" -- und **kein** Fortschrittsbalken. Ein
stehengebliebener Balken neben einer gescheiterten Quelle ist ein Fehlschlag
dieser Pruefung; genau das war der Zustand, bevor F-36 behoben wurde.

**Warum „teilweise" automatisch:** Dass eine haengende Quelle freigegeben und
ihr Fortschritt weggeraeumt wird, sichert
`TestHarterAbbruchMittenImEinlesen` in
`backend/tests/integration/test_quellen_lebenszyklus.py` ab, und dass die
Oberflaeche keinen Balkenrest zeigt, `notizbuch-fortschritt.spec.ts`. Was
kein Test abdeckt, ist der echte Prozesstod samt Neustart -- deshalb steht er
hier.

---

## Was dieser Katalog nicht prueft

- Den Betrieb: TLS, Hostname, Produktivinstanz, Neustartverhalten. Das ist der
  Abnahmelauf **nach** dem Deployment und braucht eine eigene Liste.
- Last und gleichzeitige Nutzer.
- Was der Arbeitgeber ausdruecklich nicht erwartet — alles ausserhalb der
  neun Funktionen.
- Einen Passwort-Reset: den gibt es nicht, bewusst weggeschnitten in E-13.
- Das Umbenennen, Herunterladen und Entfernen einer Quelle. Das **gibt es**
  seit Paket 3 von E-35, aber es steht nicht in den neun Funktionen -- nach der
  Regel oben bekommt es hier deshalb keine Faelle. Abgesichert ist es
  automatisch: `backend/tests/integration/test_quelle_verwalten.py` sowie
  `quellen-verwalten.spec.ts` und `quellen-karte.spec.ts`.
