import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Liest die `.env` im Projektwurzelverzeichnis.
 *
 * Bewusst selbst geparst statt ueber dotenv: Es sind drei Zeilen, und die
 * Alternative waere eine Abhaengigkeit, die nur im Testlauf gebraucht wird.
 *
 * Werte aus der echten Prozessumgebung haben Vorrang - so kann die CI die
 * Datei ganz weglassen und alles als Umgebungsvariablen setzen.
 */
export function umgebung(): Record<string, string> {
  const pfad = resolve(__dirname, '..', '..', '.env');
  const werte: Record<string, string> = {};
  try {
    for (const zeile of readFileSync(pfad, 'utf8').split('\n')) {
      const getrimmt = zeile.trim();
      if (!getrimmt || getrimmt.startsWith('#')) {
        continue;
      }
      const trenner = getrimmt.indexOf('=');
      if (trenner > 0) {
        werte[getrimmt.slice(0, trenner).trim()] = getrimmt
          .slice(trenner + 1)
          .trim()
          .replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // Keine .env - dann muss alles aus der Prozessumgebung kommen.
  }
  for (const [name, wert] of Object.entries(process.env)) {
    if (wert !== undefined) {
      werte[name] = wert;
    }
  }
  return werte;
}

/** Holt einen Wert oder bricht mit einer Meldung ab, die weiterhilft. */
export function noetig(werte: Record<string, string>, name: string, zweck: string): string {
  const wert = werte[name];
  if (!wert) {
    throw new Error(
      `${name} fehlt. ${zweck}\n` +
        'Die Browsertests brauchen die Werte aus der .env im ' +
        'Projektwurzelverzeichnis (Vorlage: .env.example).',
    );
  }
  return wert;
}
