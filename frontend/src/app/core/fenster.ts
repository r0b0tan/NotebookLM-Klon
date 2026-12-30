import { Injectable, signal } from '@angular/core';

/** Die Grenze aus `styles.css`, Abschnitt „Mobil".
 *
 * Sie steht hier ein zweites Mal, und das laesst sich nicht vermeiden: Das
 * Umschalten zwischen Chat und Quellen und das Oeffnen der Fundstelle als
 * Blase sind Verhalten, kein Aussehen -- CSS kann sie nicht ausloesen. Wer
 * die Grenze in `styles.css` verschiebt, muss sie hier mitziehen; sonst
 * klappt die Darstellung um, waehrend sich das Verhalten noch fuer breit
 * haelt. Ein Test haelt die Zahl fest.
 */
export const SCHMAL_BIS = 767;

/**
 * Ist das Fenster schmal genug fuer die mobile Darstellung?
 *
 * Als Dienst und nicht je Komponente: `matchMedia` haengt einen Zuhoerer an,
 * und drei Komponenten mit drei Zuhoerern auf derselben Abfrage waeren drei
 * Gelegenheiten, einen davon beim Zerstoeren zu vergessen.
 *
 * In einer Umgebung ohne `matchMedia` -- etwa im Unit-Lauf -- bleibt der Wert
 * auf `false` stehen. Das ist der breite Fall, also der, den die bestehenden
 * Tests meinen.
 */
@Injectable({ providedIn: 'root' })
export class Fenster {
  private readonly _schmal = signal(false);
  readonly schmal = this._schmal.asReadonly();

  constructor() {
    const abfrage =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(`(max-width: ${SCHMAL_BIS}px)`)
        : null;
    if (!abfrage) {
      return;
    }
    this._schmal.set(abfrage.matches);
    abfrage.addEventListener('change', (ereignis) => this._schmal.set(ereignis.matches));
  }

  /** Nur fuer Tests: setzt den Zustand, den `matchMedia` sonst liefert. */
  setzenFuerTest(schmal: boolean): void {
    this._schmal.set(schmal);
  }
}
