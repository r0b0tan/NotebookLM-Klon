import type { ApiCitation } from '../core/api-model';

/** Ein Stück Antworttext: Fließtext, fett oder nicht, oder eine anklickbare Belegziffer. */
export interface Teil {
  readonly text: string;
  readonly beleg: ApiCitation | null;
  readonly fett: boolean;
}

/** Ein Absatz oder eine Liste. Ein Absatz hat genau eine Zeile, eine Liste je Punkt eine. */
export interface Block {
  readonly art: 'absatz' | 'punkte' | 'nummern';
  readonly zeilen: readonly (readonly Teil[])[];
}

export interface Wortmeldung {
  readonly id: string;
  readonly rolle: 'user' | 'assistant';
  /** Der Wortlaut. So wird die Frage des Nutzers angezeigt. */
  readonly text: string;
  /** Die Antwort des Modells, gegliedert. Bei einer Frage leer. */
  readonly bloecke: readonly Block[];
  readonly belege: readonly ApiCitation[];
}

const UEBERSCHRIFT = /^\s*#{1,6}\s+(.+?)\s*#*$/;
const PUNKT = /^\s*[-*•]\s+(.+)$/;
const NUMMER = /^\s*(\d{1,3})[.)]\s+(.+)$/;
const FETT = /\*\*(\S(?:.*?\S)?)\*\*/g;

/**
 * Gliedert eine Antwort in Absätze und Listen.
 *
 * Das Modell schreibt Markdown, sobald eine Antwort länger wird. Verstanden
 * wird nur, was dabei vorkommt: Fettschrift, Absätze, Überschriften und
 * einfache Listen. Alles andere bleibt als Text stehen. Eine Bibliothek
 * lieferte HTML, und das müsste erst entschärft und dann mit den
 * Belegknöpfen verwoben werden. Hier entsteht nie HTML aus Dokumenttext.
 *
 * Jede Zeile ist ein eigener Absatz, auch ohne Leerzeile dazwischen: Das
 * Modell trennt so Angaben, die nicht ineinanderlaufen sollen.
 */
export function gliedern(text: string, belege: readonly ApiCitation[]): readonly Block[] {
  const bloecke: { art: Block['art']; zeilen: (readonly Teil[])[] }[] = [];

  for (const zeile of text.split(/\r?\n/)) {
    if (!zeile.trim()) {
      continue;
    }
    const letzter = bloecke.at(-1);
    const punkt = PUNKT.exec(zeile);
    if (punkt) {
      anhaengen('punkte', zerlegen(punkt[1], belege));
      continue;
    }
    // Nur fortlaufend ab 1. Sonst würde aus „31. Dezember 2023“ am
    // Zeilenanfang ein Listenpunkt.
    const nummer = NUMMER.exec(zeile);
    const erwartet = letzter?.art === 'nummern' ? letzter.zeilen.length + 1 : 1;
    if (nummer && Number(nummer[1]) === erwartet) {
      anhaengen('nummern', zerlegen(nummer[2], belege));
      continue;
    }
    const ueberschrift = UEBERSCHRIFT.exec(zeile);
    bloecke.push({
      art: 'absatz',
      zeilen: [
        ueberschrift
          ? zerlegen(ueberschrift[1].replaceAll('**', ''), belege, true)
          : zerlegen(zeile.trim(), belege),
      ],
    });
  }
  return bloecke;

  function anhaengen(art: 'punkte' | 'nummern', teile: readonly Teil[]): void {
    const letzter = bloecke.at(-1);
    if (letzter?.art === art) {
      letzter.zeilen.push(teile);
    } else {
      bloecke.push({ art, zeilen: [teile] });
    }
  }
}

/** Zerlegt eine Zeile in fette und gewöhnliche Stücke und in Belegziffern. */
function zerlegen(zeile: string, belege: readonly ApiCitation[], allesFett = false): Teil[] {
  if (allesFett) {
    return belegeAbtrennen(zeile, belege, true);
  }
  const teile: Teil[] = [];
  let zuletzt = 0;
  for (const treffer of zeile.matchAll(FETT)) {
    teile.push(...belegeAbtrennen(zeile.slice(zuletzt, treffer.index), belege, false));
    teile.push(...belegeAbtrennen(treffer[1], belege, true));
    zuletzt = treffer.index + treffer[0].length;
  }
  teile.push(...belegeAbtrennen(zeile.slice(zuletzt), belege, false));
  return teile;
}

/** Trennt die Belegziffern vom Text.
 *
 * Nur Ziffern, zu denen es auch einen Beleg gibt, werden anklickbar. Das
 * Backend entfernt erfundene Ziffern bereits - hier wird nicht darauf
 * vertraut, sondern noch einmal abgeglichen. Eine Ziffer ohne Beleg bliebe
 * sonst als toter Verweis stehen.
 */
function belegeAbtrennen(text: string, belege: readonly ApiCitation[], fett: boolean): Teil[] {
  const nachNummer = new Map(belege.map((b) => [b.marker, b]));
  const teile: Teil[] = [];
  let zuletzt = 0;

  for (const treffer of text.matchAll(/\[(\d+)\]/g)) {
    const beleg = nachNummer.get(Number(treffer[1]));
    if (!beleg) {
      continue;
    }
    if (treffer.index > zuletzt) {
      teile.push({ text: text.slice(zuletzt, treffer.index), beleg: null, fett });
    }
    teile.push({ text: treffer[0], beleg, fett: false });
    zuletzt = treffer.index + treffer[0].length;
  }
  if (zuletzt < text.length) {
    teile.push({ text: text.slice(zuletzt), beleg: null, fett });
  }
  return teile;
}
