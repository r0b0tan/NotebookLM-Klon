import type { SourcePreview } from './api-model';

/**
 * So viele unterscheidbare Quellenfarben kennt die Gestaltung:
 * `--src-1` bis `--src-5`.
 */
export const QUELLENFARBEN = 5;

/**
 * Die CSS-Variable fuer die Quelle an dieser Stelle.
 *
 * Gezaehlt wird die Position in der Liste der Quellen eines Notizbuchs, in
 * der Reihenfolge des Hochladens. Dieselbe Reihenfolge liefert die API
 * (`source_preview`), damit eine PDF in der Uebersicht dieselbe Farbe traegt
 * wie in der Notizbuch-Ansicht.
 *
 * Ab der sechsten Quelle beginnt die Reihe von vorn. Die Farbe ist dann
 * nicht mehr eindeutig -- das ist hingenommen und nicht zu vermeiden: Es
 * gibt fuenf Farben, und ein Notizbuch darf beliebig viele PDFs haben. Sie
 * ordnet weiterhin zu, nur nicht mehr unverwechselbar.
 */
export function quellenfarbe(position: number): string {
  return `var(--src-${(position % QUELLENFARBEN) + 1})`;
}

/**
 * Der Spektrum-Streifen eines Notizbuchs, als Wert fuer `--spectrum`.
 *
 * Gleich breite Abschnitte, einer je bereiter Quelle. Eine Quelle, die noch
 * eingelesen wird oder gescheitert ist, traegt nichts bei -- die Farbe
 * gehoert zu einer Quelle, die auch antworten kann.
 *
 * Ohne eine einzige bereite Quelle bleibt der Streifen grau. Er faerbt sich
 * mit der ersten bereiten Quelle.
 */
export function spektrum(quellen: readonly SourcePreview[]): string {
  const bereit = quellen.filter((q) => q.status === 'ready');
  if (bereit.length === 0) {
    return 'var(--border)';
  }
  if (bereit.length === 1) {
    return quellenfarbe(0);
  }
  const breite = 100 / bereit.length;
  const abschnitte = bereit.map((_, i) => {
    const von = (i * breite).toFixed(4).replace(/\.?0+$/, '');
    const bis = ((i + 1) * breite).toFixed(4).replace(/\.?0+$/, '');
    return `${quellenfarbe(i)} ${von}% ${bis}%`;
  });
  return `linear-gradient(90deg, ${abschnitte.join(', ')})`;
}
