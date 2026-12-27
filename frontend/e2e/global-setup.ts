import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import { noetig, umgebung } from './umgebung';

/**
 * Legt die Pruefkonten an, bevor die Browsertests laufen.
 *
 * Ohne diesen Schritt muesste man sich vor jedem Testlauf daran erinnern, das
 * Skript von Hand aufzurufen - und der erste Fehlschlag waere ein
 * unverstaendliches "Anmeldung fehlgeschlagen".
 *
 * Der Schritt setzt Passwoerter in der Nutzerverwaltung zurueck, mit dem
 * Service-Role-Key, unbeaufsichtigt, bei jedem Testlauf. Mit der falschen
 * `.env` traefe das echte Konten. Deshalb laeuft er nur gegen eine Instanz,
 * die in `PRUEFKONTEN_ZIEL` ausdruecklich benannt ist; geprueft wird das hier
 * *und* im Skript selbst. Hier, damit der Abbruch verstaendlich ist, bevor
 * ueberhaupt ein Prozess startet - und im Skript, weil es auch von Hand
 * aufgerufen wird.
 */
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
 */
async function modellanbieterPruefen(werte: Record<string, string>): Promise<void> {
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

export default async function globalSetup(): Promise<void> {
  const wurzel = resolve(__dirname, '..', '..');
  const werte = umgebung();

  await modellanbieterPruefen(werte);

  const ziel = noetig(
    werte,
    'PRUEFKONTEN_ZIEL',
    'Die Browsertests legen Pruefkonten an und setzen deren Passwoerter ' +
      'zurueck. Das geschieht nur gegen eine ausdruecklich benannte ' +
      'Testinstanz. Trage die URL der Instanz ein, die dafuer freigegeben ist.',
  );
  const eingestellt = noetig(
    werte,
    'SUPABASE_URL',
    'Ohne sie ist nicht feststellbar, welche Instanz getroffen wuerde.',
  );
  if (ziel.replace(/\/$/, '') !== eingestellt.replace(/\/$/, '')) {
    throw new Error(
      'PRUEFKONTEN_ZIEL passt nicht zu SUPABASE_URL. Es wird nichts ' +
        `geaendert.\n    freigegeben:  ${ziel}\n    eingestellt:  ${eingestellt}`,
    );
  }

  try {
    // --daten-loeschen: Die Aufraeumschritte der Tests laufen am Ende eines
    // Tests - nach einem Fehlschlag also gar nicht. Zurueckgebliebene
    // Notizbuecher fuellen das Fragenkontingent des Kontos, und ein Lauf
    // scheitert dann an der Vorgeschichte des vorherigen. Das war nicht
    // ausgedacht: Nach etlichen Laeufen stand das Konto bei 70 Fragen gegen
    // eine Grenze von 50, und es fiel jeweils ein anderer Test um.
    execFileSync('./.venv/bin/python', ['backend/scripts/pruefkonten.py', '--daten-loeschen'], {
      cwd: wurzel,
      stdio: 'pipe',
      env: { ...process.env, ...werte },
    });
  } catch (fehler) {
    const prozess = fehler as { stderr?: Buffer; stdout?: Buffer };
    const ausgabe =
      prozess.stderr?.toString().trim() ||
      prozess.stdout?.toString().trim() ||
      (fehler instanceof Error ? fehler.message : String(fehler));
    throw new Error(
      'Pruefkonten konnten nicht angelegt werden. Laeuft die lokale ' +
        `Supabase-Instanz?\n${ausgabe}`,
    );
  }
}
