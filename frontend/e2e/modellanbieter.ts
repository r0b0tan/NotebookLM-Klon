/**
 * Stellt sicher, dass ein Lauf gegen eine **schon laufende** Anwendung nicht
 * das kostenpflichtige Modell befragt.
 *
 * Startet Playwright die Server selbst, erzwingt `playwright.config.ts`
 * `LLM_PROVIDER=fake`. Mit `PLAYWRIGHT_BASE_URL` entfaellt dieser Schritt --
 * und damit die Sperre. Das ist keine theoretische Luecke: `compose.yaml`
 * setzt ausdruecklich `openai`, ein lokal gestarteter Compose-Aufbau ist also
 * genau der Fall, der Geld kostet. Am 27.12. ist das schon einmal passiert und
 * fiel nur daran auf, dass ein Antworttext umformuliert war.
 *
 * Gefragt wird deshalb die Instanz selbst, nicht die eigene Umgebung: Ein Flag
 * im Testaufruf wanderte aus einer Shell in die naechste und sagte nichts
 * darueber, was auf der anderen Seite laeuft. Dieselbe Ueberlegung wie bei
 * PRUEFKONTEN_ZIEL, siehe F-13.
 *
 * Wer einen Echtlauf will, setzt `PLAYWRIGHT_LLM_PROVIDER` -- dieselbe
 * Variable wie beim selbst gestarteten Backend.
 *
 * **Eigene Datei, nicht mehr im `globalSetup`:** Die Sperre haengt an einer
 * `if`-Bedingung, die dreimal ein Loch hatte -- eines davon entstand beim
 * Stopfen des vorigen (F-24). Belegt wurde sie jedes Mal von Hand gegen einen
 * Container oder einen toten Port, also genau so oft, wie jemand daran dachte.
 * Im `globalSetup` ist sie nicht pruefbar: Das laeuft nur als Teil eines
 * Browserlaufs, und der braucht Supabase. Hier liegt sie als gewoehnliche
 * Funktion und hat Tests daneben (`modellanbieter.test.ts`). Testmechanik ist
 * Produktionscode, siehe F-09.
 */
export async function modellanbieterPruefen(werte: Record<string, string>): Promise<void> {
  const adresse = werte['PLAYWRIGHT_BASE_URL']?.trim();
  // Nur ein ausdruecklich verlangter *kostenpflichtiger* Lauf darf an der
  // Pruefung vorbei. `PLAYWRIGHT_LLM_PROVIDER=fake` dagegen aendert an einer
  // schon laufenden Instanz gar nichts -- sie bleibt bei ihrem Anbieter. Wer
  // damit auf Nummer sicher gehen will, haette genau dadurch die Sperre
  // abgeschaltet, gegen die er sich absichern wollte.
  //
  // Normalisiert wird **vor** der Wahrheitspruefung, nicht erst im Vergleich.
  // Andersherum ist ein Wert aus lauter Leerzeichen zunaechst truthy, nach
  // `trim()` aber leer und damit ungleich `fake` -- die Funktion kehrte vor der
  // Pruefung zurueck. Aus der `.env` kaeme das nicht durch, weil `umgebung()`
  // dort trimmt; aus der Prozessumgebung schon.
  const echtlauf = werte['PLAYWRIGHT_LLM_PROVIDER']?.trim().toLowerCase();
  if (!adresse || (echtlauf && echtlauf !== 'fake')) {
    return;
  }

  const ziel = `${adresse.replace(/\/$/, '')}/api/config`;
  let anbieter: unknown;
  try {
    const antwort = await fetch(ziel);
    if (!antwort.ok) {
      throw new Error(`${antwort.status} ${antwort.statusText}`);
    }
    anbieter = ((await antwort.json()) as { llm_provider?: unknown }).llm_provider;
  } catch (fehler) {
    throw new Error(
      `Die Anwendung unter ${adresse} ist nicht erreichbar oder antwortet ` +
        `nicht auf ${ziel}. Laeuft sie?\n` +
        `    ${fehler instanceof Error ? fehler.message : String(fehler)}`,
    );
  }

  if (anbieter !== 'fake') {
    throw new Error(
      `Die Anwendung unter ${adresse} laeuft mit LLM_PROVIDER=${String(anbieter)}. ` +
        'Es wird nichts gestartet: Die Tests wuerden das kostenpflichtige ' +
        'Modell befragen, und sie pruefen Antworttexte, die ein echtes Modell ' +
        'umformuliert.\n' +
        '    Container neu starten mit -e LLM_PROVIDER=fake, oder einen ' +
        'Echtlauf ausdruecklich mit PLAYWRIGHT_LLM_PROVIDER verlangen.',
    );
  }
}
