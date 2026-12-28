import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import { modellanbieterPruefen } from './modellanbieter';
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
 *
 * Davor steht die Anbietersperre aus `modellanbieter.ts`, und zwar wirklich
 * davor: Sie ist die Pruefung, die Geld spart, und sie soll nicht erst
 * greifen, nachdem schon Konten angefasst wurden.
 */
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
