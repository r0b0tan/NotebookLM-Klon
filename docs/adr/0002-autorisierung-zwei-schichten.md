# ADR 0002 — Autorisierung in zwei Schichten, zwei Supabase-Clients

**Status:** angenommen · **Datum:** 2026-12-22

## Kontext

Jeder Nutzer darf ausschliesslich auf seine eigenen Notebooks zugreifen. Mit
Supabase gibt es dafuer zwei Mechanismen, die sich leicht gegenseitig aushebeln:
Row Level Security in der Datenbank und die Pruefungen in der API.

Die Falle: Ein Backend, das mit dem Service-Role-Key arbeitet, umgeht **jede**
RLS-Policy. RLS waere dann blosse Dekoration, und die gesamte Zugriffstrennung
haengt an der Sorgfalt der Anwendungslogik.

## Entscheidung

Zwei Clients mit klar getrennten Aufgaben:

| Client | Schluessel | Verwendung |
|---|---|---|
| `user_client` | Anon-Key + **Nutzer-JWT** | Normalfall. Jede Abfrage laeuft unter der Identitaet des Nutzers, RLS greift auch hinter der API. |
| `service_client` | **Service-Role-Key** | Nur Ablaeufe, die der Nutzer nicht selbst ausfuehren darf: Upload-Registrierung, Statuswechsel, Chunks, Zitate. Zugehoerigkeit muss vorher geprueft sein. |

Dazu zwei unterschiedliche Policy-Regelwerke:

- **Notebooks** legt der Nutzer selbst an, benennt sie um und loescht sie. Volle
  Schreib-Policies, RLS prueft bei jedem Zugriff das Eigentum.
- **Quellen, Chunks, Nachrichten, Zitate**: nur Lese-Policies fuer
  `authenticated`. Ein direkter Schreibzugriff ueber die Data API wird damit von
  der Datenbank abgewiesen, nicht erst von der Anwendungslogik. Die Migrationen
  erteilen auf diesen Tabellen nur `select`. *Richtiggestellt am 2027-01-01,
  siehe unten.*

Der Storage-Bucket ist privat. Die Lese-Policy prueft den ersten
Pfadbestandteil gegen `auth.uid()`. Das deckt auch das Erzeugen von Signed URLs
ab, denn das setzt eine Leseberechtigung auf das Objekt voraus.

Unbefugte Zugriffe liefern **404, nicht 403** — ein 403 wuerde bestaetigen,
dass die Ressource existiert.

**Richtigstellung vom 2027-01-01.** Bis dahin stand hier, `authenticated` bekomme
`insert`, `update` und `delete` auf Quellen, Chunks, Nachrichten und Zitaten gar
nicht erst. Das gilt fuer die Migrationen, aber nicht fuer jede Instanz. Supabase kann
neuen Tabellen von sich aus Rechte mitgeben, und keine Migration entzieht sie wieder:

| Instanz | Schreibrechte von `authenticated` auf diesen Tabellen |
|---|---|
| lokal, angelegt vor `auto_expose_new_tables: false` (F-61) | **ja**, allein RLS weist ab |
| lokal, frisch angelegt | nein, Rechte und RLS weisen ab |
| Produktion | nicht nachgesehen. Nach F-61 gibt die Voreinstellung dort keine mit |

Fremde oder eigene Zeilen lassen sich in keinem Fall direkt schreiben, weil es keine
Schreib-Policy gibt. Die zweite Sicherung fehlt aber auf aelteren lokalen Instanzen.

## Konsequenzen

- Die Zugriffstrennung haelt auch dann, wenn eine Pruefung in der API fehlt.
- Wer den Service-Client verwendet, traegt die Verantwortung fuer die
  Zugehoerigkeitspruefung selbst. Die Stellen sind bewusst wenige und im Code
  als solche gekennzeichnet.
- Das Backend macht pro Anfrage einen zusaetzlichen Aufruf fuer die
  Eigentumspruefung. Bei MVP-Lastprofil ohne Bedeutung.

## Beleg

Die Zugriffstrennung ist durch 30 Integrationstests mit **zwei echten Konten**
abgedeckt — getrennt fuer jeden Angriffsweg: ueber die API, direkt ueber die
Supabase Data API und direkt ueber den Storage.

Dass diese Tests nicht nur gruen sind, sondern auch greifen, ist durch
Mutationen belegt. Jede Zeile ist ein absichtlich entfernter Schutz:

| Entfernter Schutz | Rote Tests |
|---|---|
| RLS auf `notebooks` abgeschaltet | 8 von 30 |
| API arbeitet mit Service-Role statt Nutzer-JWT | 6 von 30 |
| Storage-Policy ohne Ordnerpruefung | 2 von 30 |
| Schreibrecht auf `sources` fuer `authenticated` | 1 von 30 |
| Storage-Bucket oeffentlich | 1 von 30 |
| nichts veraendert | 0 von 30 |

Eine Sicherheitspruefung, die nie rot war, beweist nichts. Deshalb diese
Tabelle.
