import type { ApiCitation } from '../core/api-model';

/** Ein Stück Antworttext: entweder Fließtext oder eine anklickbare Belegziffer. */
export interface Teil {
  readonly text: string;
  readonly beleg: ApiCitation | null;
}

export interface Wortmeldung {
  readonly id: string;
  readonly rolle: 'user' | 'assistant';
  readonly teile: readonly Teil[];
  readonly belege: readonly ApiCitation[];
}

/** Zerlegt den Antworttext an den Belegziffern.
 *
 * Nur Ziffern, zu denen es auch einen Beleg gibt, werden anklickbar. Das
 * Backend entfernt erfundene Ziffern bereits - hier wird nicht darauf
 * vertraut, sondern noch einmal abgeglichen. Eine Ziffer ohne Beleg bliebe
 * sonst als toter Verweis stehen.
 */
export function zerlegen(text: string, belege: readonly ApiCitation[]): readonly Teil[] {
  const nachNummer = new Map(belege.map((b) => [b.marker, b]));
  const teile: Teil[] = [];
  const muster = /\[(\d+)\]/g;
  let zuletzt = 0;

  for (let treffer = muster.exec(text); treffer; treffer = muster.exec(text)) {
    const beleg = nachNummer.get(Number(treffer[1]));
    if (!beleg) {
      continue;
    }
    if (treffer.index > zuletzt) {
      teile.push({ text: text.slice(zuletzt, treffer.index), beleg: null });
    }
    teile.push({ text: treffer[0], beleg });
    zuletzt = treffer.index + treffer[0].length;
  }
  if (zuletzt < text.length) {
    teile.push({ text: text.slice(zuletzt), beleg: null });
  }
  return teile;
}
