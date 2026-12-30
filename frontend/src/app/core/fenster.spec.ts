import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { Fenster } from './fenster';

/** Die Grenze selbst steht an zwei Orten -- `styles.css` schaltet die
 * Darstellung um, `fenster.ts` das Verhalten, und CSS kann keine Blase
 * oeffnen. Dass beide dieselbe meinen, laesst sich hier nicht pruefen: Der
 * Unit-Lauf laedt das globale Blatt nicht und kennt kein `matchMedia`.
 *
 * Die Zusicherung dazu steht deshalb im Browserlauf
 * (`e2e/notizbuch.spec.ts`, „Aussehen und Verhalten schalten bei
 * derselben Breite um"). Sie prueft nicht die Zahl, sondern die Wirkung: bei 767
 * Pixeln beides mobil, bei 768 beides breit. Das ist die staerkere Aussage --
 * eine verglichene Zahl waere auch dann gruen, wenn die Medienabfrage gar
 * nicht mehr griffe.
 */
describe('Fenster', () => {
  it('haelt sich ohne matchMedia fuer breit', () => {
    // Der Unit-Lauf hat kein `matchMedia`. Faellt der Dienst dort auf `true`
    // zurueck, liefen alle bestehenden Tests plötzlich im mobilen Zweig --
    // und zwar gruen, weil sie davon nichts wissen.
    expect(TestBed.inject(Fenster).schmal()).toBe(false);
  });

  it('laesst sich fuer Tests umstellen', () => {
    const fenster = TestBed.inject(Fenster);
    fenster.setzenFuerTest(true);
    expect(fenster.schmal()).toBe(true);
  });
});
