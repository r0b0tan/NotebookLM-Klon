import {
  ChangeDetectionStrategy,
  Component,
  input,
  model,
  output,
  provideZonelessChangeDetection,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Source } from '../core/api-model';
import { Fenster } from '../core/fenster';
import type { Citation } from '../pdf/citation';
import { PdfViewer } from '../pdf/pdf-viewer';
import { QuellenKarte } from './quellen-karte';

/**
 * Der Seitenwechsler der Quellenkarte.
 *
 * Er stand bis Paket 2 im Betrachter; die Referenz setzt ihn als eigene Leiste
 * zwischen Kartenkopf und Dokument. Geprueft wird deshalb hier, was beim Umzug
 * verloren gehen koennte: dass er die Seite wirklich bewegt und dass er an den
 * Raendern haelt. Eine Seite 0 oder eine Seite 319 bei 318 Seiten waere ein
 * Fehler tief in pdf.js statt einer gesperrten Schaltflaeche.
 *
 * Der Betrachter ist dabei durch einen Doppelgaenger ersetzt: Echtes pdf.js
 * laedt in dieser Umgebung kein Dokument, und gefragt ist auch nicht das
 * Zeichnen, sondern das Zusammenspiel von Leiste und gemeldeter Seitenzahl.
 */
@Component({
  selector: 'app-pdf-viewer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<div data-testid="pdf-viewer"></div>',
})
class BetrachterDoppel {
  // Dieselben Eingaenge wie das Original, sonst scheitert die Bindung in der
  // Vorlage der Karte -- und zwar zu Recht.
  readonly src = input.required<string>();
  readonly citation = input<Citation | null>(null);
  readonly zoom = model<number | null>(1);
  readonly stelleEinpassen = input(false);
  readonly einpassbar = input(false);
  readonly markierungSichtbar = input(true);
  readonly seite = model(1);
  readonly seitenzahl = output<number>();

  /** Was der echte Betrachter nach dem Laden eines Dokuments tut. */
  melden(anzahl: number): void {
    this.seitenzahl.emit(anzahl);
  }
}

function quelle(felder: Partial<Source> = {}): Source {
  return {
    id: 'q-1',
    notebook_id: 'nb-1',
    filename: 'bericht.pdf',
    status: 'ready',
    error_code: null,
    page_count: 318,
    byte_size: 1000,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-28T10:00:00Z',
    ...felder,
  };
}

type Fixture = ComponentFixture<QuellenKarte>;

async function aufbauen(seitenzahl: number): Promise<Fixture> {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  TestBed.overrideComponent(QuellenKarte, {
    remove: { imports: [PdfViewer] },
    add: { imports: [BetrachterDoppel] },
  });
  const fixture = TestBed.createComponent(QuellenKarte);
  fixture.componentRef.setInput('quellen', [quelle()]);
  fixture.componentRef.setInput('spektrum', 'var(--src-1)');
  fixture.componentRef.setInput('aktiveQuelle', 'q-1');
  fixture.componentRef.setInput('pdfUrl', 'blob:test');
  fixture.detectChanges();
  await fixture.whenStable();

  doppel(fixture).melden(seitenzahl);
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture;
}

function doppel(fixture: Fixture): BetrachterDoppel {
  return fixture.debugElement.children[0].query(
    (knoten) => knoten.componentInstance instanceof BetrachterDoppel,
  ).componentInstance as BetrachterDoppel;
}

function el(fixture: Fixture, auswahl: string): HTMLElement {
  return fixture.nativeElement.querySelector(auswahl) as HTMLElement;
}

function feld(fixture: Fixture): HTMLInputElement {
  return el(fixture, '[data-testid="seite-eingabe"]') as HTMLInputElement;
}

/** Die Anzeige, wie sie zu lesen ist. Die Seite steht in einem Eingabefeld, und
 * dessen Wert gehoert nicht zu `textContent`. */
function anzeige(fixture: Fixture): string {
  return Array.from(el(fixture, '[data-testid="seitenanzeige"]').childNodes)
    .map((knoten) => (knoten instanceof HTMLInputElement ? knoten.value : knoten.textContent))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('Seitenwechsler', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('nennt Seite und Seitenzahl so wie die Referenz', async () => {
    const fixture = await aufbauen(318);
    expect(anzeige(fixture)).toBe('Seite 1 / 318');
  });

  it('bewegt die Seite und gibt sie an den Betrachter weiter', async () => {
    const fixture = await aufbauen(318);

    el(fixture, '[data-testid="seite-vor"]').click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(anzeige(fixture)).toBe('Seite 2 / 318');
    // Die Leiste darf nicht nur sich selbst weiterzaehlen.
    expect(doppel(fixture).seite()).toBe(2);
  });

  it('sperrt die Schaltflaeche an der ersten Seite', async () => {
    const fixture = await aufbauen(318);
    expect((el(fixture, '[data-testid="seite-zurueck"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('sperrt die Schaltflaeche an der letzten Seite', async () => {
    const fixture = await aufbauen(2);
    el(fixture, '[data-testid="seite-vor"]').click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(anzeige(fixture)).toBe('Seite 2 / 2');
    expect((el(fixture, '[data-testid="seite-vor"]') as HTMLButtonElement).disabled).toBe(true);
  });

  /*
   * Die gesperrte Schaltflaeche ist nur die halbe Zusicherung.
   *
   * Ein Klick auf ein `disabled`-Element erreicht den Handler nicht -- ein
   * Test, der darauf klickt und danach feststellt, dass sich nichts bewegt
   * hat, prueft das Attribut und nicht die Grenze dahinter. Er bliebe gruen,
   * auch wenn `blaettern` ueberhaupt keine Grenze mehr kennt. Nachgestellt:
   * ohne die Pruefung in `blaettern` fiel genau nichts um.
   *
   * Deshalb hier der Aufruf an der Sperre vorbei. Die Grenze muss in der
   * Methode liegen, nicht allein in der Oberflaeche -- der Betrachter bekommt
   * die Seite sonst von aussen gesetzt.
   */
  it('haelt an den Raendern, auch wenn die Sperre umgangen wird', async () => {
    const fixture = await aufbauen(2);
    const karte = fixture.componentInstance as unknown as { blaettern(schritt: number): void };

    karte.blaettern(-1);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(anzeige(fixture)).toBe('Seite 1 / 2');
    expect(doppel(fixture).seite()).toBe(1);

    karte.blaettern(5);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(anzeige(fixture)).toBe('Seite 1 / 2');
  });

  it('folgt dem Betrachter, wenn der auf eine Fundstelle springt', async () => {
    const fixture = await aufbauen(318);

    // Genau das tut der echte Betrachter bei einem Zitat auf Seite 220.
    doppel(fixture).seite.set(220);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(anzeige(fixture)).toBe('Seite 220 / 318');
  });
});

/**
 * Die Seitenzahl als Eingabefeld: Bei 318 Seiten kommt man mit den Pfeilen
 * nicht weit.
 *
 * Geprueft wird immer beides, das Feld und die Seite, die beim Betrachter
 * ankommt. Ein Feld, das 220 zeigt, waehrend das Dokument auf Seite 1 steht,
 * waere sonst ein gruener Test.
 */
describe('Seite eingeben', () => {
  beforeEach(() => TestBed.resetTestingModule());

  async function ruhe(fixture: Fixture): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function tippen(fixture: Fixture, eingabe: string): Promise<void> {
    feld(fixture).focus();
    feld(fixture).value = eingabe;
    feld(fixture).dispatchEvent(new Event('input', { bubbles: true }));
    await ruhe(fixture);
  }

  async function taste(fixture: Fixture, key: string): Promise<void> {
    feld(fixture).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await ruhe(fixture);
  }

  /** Eine Karte, die schon auf Seite 100 von 318 steht: Von Seite 1 aus waere
   * "bleibt stehen" nicht von "springt auf die erste Seite" zu unterscheiden. */
  async function aufSeite100(): Promise<Fixture> {
    const fixture = await aufbauen(318);
    doppel(fixture).seite.set(100);
    await ruhe(fixture);
    expect(anzeige(fixture)).toBe('Seite 100 / 318');
    return fixture;
  }

  it('springt mit Enter, und erst dann', async () => {
    const fixture = await aufSeite100();

    await tippen(fixture, '220');
    // Sonst zeichnete der Betrachter unterwegs die Seiten 2 und 22.
    expect(doppel(fixture).seite()).toBe(100);

    await taste(fixture, 'Enter');
    expect(doppel(fixture).seite()).toBe(220);
    expect(anzeige(fixture)).toBe('Seite 220 / 318');
  });

  it('springt beim Verlassen des Feldes', async () => {
    const fixture = await aufSeite100();

    await tippen(fixture, '220');
    feld(fixture).blur();
    await ruhe(fixture);

    expect(doppel(fixture).seite()).toBe(220);
    expect(anzeige(fixture)).toBe('Seite 220 / 318');
  });

  it.each([
    { eingabe: '1', seite: 1 },
    { eingabe: '0', seite: 1 },
    { eingabe: '-5', seite: 1 },
    { eingabe: '317', seite: 317 },
    { eingabe: '318', seite: 318 },
    { eingabe: '319', seite: 318 },
    { eingabe: '999', seite: 318 },
    { eingabe: ' 42 ', seite: 42 },
  ])('geht bei "$eingabe" auf Seite $seite', async (fall) => {
    const fixture = await aufSeite100();

    await tippen(fixture, fall.eingabe);
    await taste(fixture, 'Enter');

    expect(doppel(fixture).seite()).toBe(fall.seite);
    expect(anzeige(fixture)).toBe(`Seite ${fall.seite} / 318`);
  });

  it.each(['', '   ', 'abc', '12a', '1,5', '1e2'])(
    'bleibt bei "%s" stehen und zeigt die Seite wieder',
    async (eingabe) => {
      const fixture = await aufSeite100();

      await tippen(fixture, eingabe);
      await taste(fixture, 'Enter');

      expect(doppel(fixture).seite()).toBe(100);
      expect(anzeige(fixture)).toBe('Seite 100 / 318');
    },
  );

  // Hier aendert sich die Seite nicht, also auch nicht die Bindung am Feld.
  // Ohne eigenes Zuruecksetzen bliebe die 999 stehen.
  it('zeigt auf der letzten Seite nach einer zu grossen Zahl wieder die letzte', async () => {
    const fixture = await aufbauen(318);
    doppel(fixture).seite.set(318);
    await ruhe(fixture);

    await tippen(fixture, '999');
    await taste(fixture, 'Enter');

    expect(doppel(fixture).seite()).toBe(318);
    expect(anzeige(fixture)).toBe('Seite 318 / 318');
  });

  it('verwirft die Eingabe mit Escape, und nur sie', async () => {
    const fixture = await aufSeite100();
    // Auf `document` hoert das Notizbuch und beendet das Vollbild der Karte.
    const angekommen: string[] = [];
    const lauscher = (ereignis: KeyboardEvent) => angekommen.push(ereignis.key);
    document.addEventListener('keydown', lauscher);

    try {
      await tippen(fixture, '220');
      await taste(fixture, 'Escape');
      expect(doppel(fixture).seite()).toBe(100);
      expect(anzeige(fixture)).toBe('Seite 100 / 318');

      // Auch das Verlassen danach holt die verworfene Zahl nicht zurueck.
      feld(fixture).blur();
      await ruhe(fixture);
      expect(doppel(fixture).seite()).toBe(100);

      // Die Gegenprobe zum Lauscher: Eine andere Taste kommt oben an.
      await taste(fixture, 'a');
      expect(angekommen).toEqual(['a']);
    } finally {
      document.removeEventListener('keydown', lauscher);
    }
  });

  it('markiert die Zahl beim Anklicken, damit Tippen sie ersetzt', async () => {
    const fixture = await aufSeite100();
    feld(fixture).setSelectionRange(3, 3);

    feld(fixture).click();

    expect([feld(fixture).selectionStart, feld(fixture).selectionEnd]).toEqual([0, 3]);
  });

  it('folgt einer Fundstelle auch nach einer eigenen Eingabe', async () => {
    const fixture = await aufSeite100();
    await tippen(fixture, '50');
    await taste(fixture, 'Enter');

    doppel(fixture).seite.set(220);
    await ruhe(fixture);

    expect(anzeige(fixture)).toBe('Seite 220 / 318');
  });

  it('oeffnet auf dem Handy die Zifferntastatur', async () => {
    const fixture = await aufbauen(318);
    expect(feld(fixture).getAttribute('inputmode')).toBe('numeric');
  });

  // Der Wert eines Eingabefelds loest keine Ansage aus. Vorher war die Anzeige
  // selbst der angesagte Bereich.
  it('sagt einen Seitenwechsel weiterhin an', async () => {
    const fixture = await aufbauen(318);
    const ansage = () =>
      el(fixture, '[data-testid="seitenwechsler"] [aria-live="polite"]').textContent!.trim();
    expect(ansage()).toBe('Seite 1 von 318');

    el(fixture, '[data-testid="seite-vor"]').click();
    await ruhe(fixture);
    expect(ansage()).toBe('Seite 2 von 318');
  });
});

/**
 * Die Werkzeugleiste links vom Dokument (E-39).
 *
 * Geprueft wird durchgehend, was beim **Betrachter** ankommt, und nicht nur,
 * was in der Leiste steht: Eine Anzeige, die auf 125 % springt, waehrend das
 * Dokument bei 100 % bleibt, waere sonst ein gruener Test.
 */
describe('Werkzeugleiste', () => {
  beforeEach(() => TestBed.resetTestingModule());

  function fundstelle(id = 'n-1-1'): Citation {
    return { id, page: 3, quote: 'Zitat', rects: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.02 }] };
  }

  async function setzen(fixture: Fixture, name: string, wert: unknown): Promise<void> {
    fixture.componentRef.setInput(name, wert);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function klick(fixture: Fixture, kennung: string): Promise<void> {
    el(fixture, `[data-testid="${kennung}"]`).click();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function stufe(fixture: Fixture): string {
    return el(fixture, '[data-testid="zoom-stufe"]').textContent!.trim();
  }

  function gesperrt(fixture: Fixture, kennung: string): boolean {
    return (el(fixture, `[data-testid="${kennung}"]`) as HTMLButtonElement).disabled;
  }

  it('beginnt bei 100 Prozent', async () => {
    const fixture = await aufbauen(318);
    expect(stufe(fixture)).toBe('100 %');
    expect(doppel(fixture).zoom()).toBe(1);
  });

  it('vergroessert und verkleinert das Dokument, nicht nur die Anzeige', async () => {
    const fixture = await aufbauen(318);

    await klick(fixture, 'zoom-groesser');
    expect(stufe(fixture)).toBe('125 %');
    expect(doppel(fixture).zoom()).toBe(1.25);

    await klick(fixture, 'zoom-kleiner');
    await klick(fixture, 'zoom-kleiner');
    expect(stufe(fixture)).toBe('75 %');
    expect(doppel(fixture).zoom()).toBe(0.75);
  });

  it('setzt mit einem Klick auf die Prozentzahl zurueck', async () => {
    const fixture = await aufbauen(318);
    await klick(fixture, 'zoom-groesser');
    await klick(fixture, 'zoom-groesser');
    expect(doppel(fixture).zoom()).toBe(1.5);

    await klick(fixture, 'zoom-stufe');
    expect(stufe(fixture)).toBe('100 %');
    expect(doppel(fixture).zoom()).toBe(1);
  });

  // Wie beim Seitenwechsler: Die Sperre ist nur die halbe Zusicherung, die
  // Grenze muss auch in der Methode liegen.
  it.each([
    { richtung: 1, knopf: 'zoom-groesser', anderer: 'zoom-kleiner', ende: 3, text: '300 %' },
    { richtung: -1, knopf: 'zoom-kleiner', anderer: 'zoom-groesser', ende: 0.5, text: '50 %' },
  ])('haelt bei $text an, auch an der Sperre vorbei', async (fall) => {
    const fixture = await aufbauen(318);
    const karte = fixture.componentInstance as unknown as { zoomen(schritt: number): void };

    for (let i = 0; i < 20; i++) {
      karte.zoomen(fall.richtung);
    }
    fixture.detectChanges();
    await fixture.whenStable();

    expect(stufe(fixture)).toBe(fall.text);
    expect(doppel(fixture).zoom()).toBe(fall.ende);
    expect(gesperrt(fixture, fall.knopf)).toBe(true);
    // Und nur dieses Ende: Zurueck muss es immer gehen.
    expect(gesperrt(fixture, fall.anderer)).toBe(false);
  });

  it('bietet das Ausblenden nur an, wenn eine Fundstelle offen ist', async () => {
    const fixture = await aufbauen(318);
    expect(el(fixture, '[data-testid="werkzeugleiste"]')).not.toBeNull();
    expect(el(fixture, '[data-testid="markierung-umschalten"]')).toBeNull();

    await setzen(fixture, 'citation', fundstelle());
    expect(el(fixture, '[data-testid="markierung-umschalten"]')).not.toBeNull();
  });

  it('blendet die Markierung aus und wieder ein, ohne die Fundstelle zu verlieren', async () => {
    const fixture = await aufbauen(318);
    const beleg = fundstelle();
    await setzen(fixture, 'citation', beleg);
    const knopf = () => el(fixture, '[data-testid="markierung-umschalten"]');
    expect(doppel(fixture).markierungSichtbar()).toBe(true);
    expect(knopf().getAttribute('aria-pressed')).toBe('true');

    await klick(fixture, 'markierung-umschalten');
    expect(doppel(fixture).markierungSichtbar()).toBe(false);
    expect(knopf().getAttribute('aria-pressed')).toBe('false');
    // Nimmt man dem Betrachter die Fundstelle weg, springt er beim
    // Einblenden auf ihre Seite zurueck.
    expect(doppel(fixture).citation()).toBe(beleg);

    await klick(fixture, 'markierung-umschalten');
    expect(doppel(fixture).markierungSichtbar()).toBe(true);
    expect(knopf().getAttribute('aria-pressed')).toBe('true');
  });

  it('zeigt die Markierung wieder, sobald ein Beleg angeklickt wird', async () => {
    const fixture = await aufbauen(318);
    await setzen(fixture, 'citation', fundstelle());
    await klick(fixture, 'markierung-umschalten');
    expect(doppel(fixture).markierungSichtbar()).toBe(false);

    // Derselbe Beleg noch einmal: gleicher Inhalt, neues Objekt -- so
    // uebergibt ihn `belegOeffnen` im Notizbuch.
    await setzen(fixture, 'citation', fundstelle());
    expect(doppel(fixture).markierungSichtbar()).toBe(true);
  });

  it('faellt in der Blase weg, der Betrachter bleibt', async () => {
    const fixture = await aufbauen(318);
    await klick(fixture, 'zoom-groesser');
    const vorher = doppel(fixture);

    // Die Blase gibt es nur auf schmalen Geraeten.
    TestBed.inject(Fenster).setzenFuerTest(true);
    await setzen(fixture, 'alsSheet', true);

    expect(el(fixture, '[data-testid="werkzeugleiste"]')).toBeNull();
    // Dieselbe Instanz: Eine neue lüde das PDF noch einmal.
    expect(doppel(fixture)).toBe(vorher);
    expect(doppel(fixture).zoom()).toBeNull();
  });
});

/**
 * Auf schmalen Geraeten passt sich das Dokument in die Breite ein (E-39).
 *
 * Wie gross es dabei wird, rechnet der Betrachter aus, das prueft
 * `notizbuch.spec.ts` im Browser. Hier geht es darum, was die Karte von ihm
 * verlangt.
 */
describe('Zoom und Blaettern auf schmalen Geraeten', () => {
  async function schmal(felder: Record<string, unknown> = {}): Promise<Fixture> {
    const fixture = await aufbauen(3);
    TestBed.inject(Fenster).setzenFuerTest(true);
    for (const [name, wert] of Object.entries(felder)) {
      fixture.componentRef.setInput(name, wert);
    }
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  async function tun(fixture: Fixture, was: () => void): Promise<void> {
    was();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const klick = (fixture: Fixture, kennung: string) =>
    tun(fixture, () => el(fixture, `[data-testid="${kennung}"]`).click());

  const beleg = (): Citation => ({
    id: 'b-1',
    page: 2,
    quote: 'Zitat',
    rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
  });

  const text = (fixture: Fixture, kennung: string) =>
    el(fixture, `[data-testid="${kennung}"]`).textContent!.trim();

  it('passt ein und ueberlaesst das Zoomen den Fingern', async () => {
    const fixture = await schmal({ citation: beleg() });
    expect(doppel(fixture).zoom()).toBeNull();
    expect(doppel(fixture).stelleEinpassen()).toBe(false);
    expect(doppel(fixture).einpassbar()).toBe(true);
    expect(el(fixture, '[data-testid="werkzeugleiste"]')).toBeNull();
    // Die Seitenzahl einzugeben bleibt.
    expect(feld(fixture)).not.toBeNull();
  });

  it('zeigt die Leiste wieder, sobald Platz ist, und dann bei 100 Prozent', async () => {
    const fixture = await schmal();
    await tun(fixture, () => TestBed.inject(Fenster).setzenFuerTest(false));
    expect(el(fixture, '[data-testid="werkzeugleiste"]')).not.toBeNull();
    expect(text(fixture, 'zoom-stufe')).toBe('100 %');
    expect(doppel(fixture).zoom()).toBe(1);
    expect(doppel(fixture).einpassbar()).toBe(false);
  });

  it('laesst keine Markierung ausgeblendet zurueck, wenn die Leiste verschwindet', async () => {
    const fixture = await aufbauen(3);
    await tun(fixture, () => fixture.componentRef.setInput('citation', beleg()));
    await klick(fixture, 'markierung-umschalten');
    expect(doppel(fixture).markierungSichtbar()).toBe(false);

    await tun(fixture, () => TestBed.inject(Fenster).setzenFuerTest(true));
    expect(doppel(fixture).markierungSichtbar()).toBe(true);
  });

  it('beginnt jede Fundstelle wieder eingepasst', async () => {
    const fixture = await schmal({ alsSheet: true, citation: beleg() });
    expect(doppel(fixture).zoom()).toBeNull();
    expect(doppel(fixture).stelleEinpassen()).toBe(true);

    await tun(fixture, () => doppel(fixture).zoom.set(2.2));
    await tun(fixture, () => fixture.componentRef.setInput('citation', beleg()));
    expect(doppel(fixture).zoom()).toBeNull();
  });

  it('blaettert in der Blase und zeigt dann ganze Seiten', async () => {
    const fixture = await schmal({ alsSheet: true, citation: beleg() });
    const gesperrt = (kennung: string) =>
      (el(fixture, `[data-testid="${kennung}"]`) as HTMLButtonElement).disabled;
    await tun(fixture, () => doppel(fixture).seite.set(2));

    await klick(fixture, 'sheet-seite-vor');
    expect(doppel(fixture).seite()).toBe(3);
    expect(text(fixture, 'sheet-seite')).toBe('S. 3 / 3');
    expect(gesperrt('sheet-seite-vor')).toBe(true);
    expect(doppel(fixture).stelleEinpassen()).toBe(false);

    await klick(fixture, 'sheet-seite-zurueck');
    await klick(fixture, 'sheet-seite-zurueck');
    expect(text(fixture, 'sheet-seite')).toBe('S. 1 / 3');
    expect(gesperrt('sheet-seite-zurueck')).toBe(true);

    // Die naechste Fundstelle zaehlt wieder.
    await tun(fixture, () => fixture.componentRef.setInput('citation', beleg()));
    expect(doppel(fixture).stelleEinpassen()).toBe(true);
  });
});
