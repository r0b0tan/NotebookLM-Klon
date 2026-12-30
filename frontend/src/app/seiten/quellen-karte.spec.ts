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
  readonly zoom = input(1);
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

function anzeige(fixture: Fixture): string {
  return el(fixture, '[data-testid="seitenanzeige"]').textContent!.replace(/\s+/g, ' ').trim();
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

  it('faellt in der Blase weg, Betrachter und Zoomstufe bleiben', async () => {
    const fixture = await aufbauen(318);
    await klick(fixture, 'zoom-groesser');
    const vorher = doppel(fixture);

    await setzen(fixture, 'alsSheet', true);

    expect(el(fixture, '[data-testid="werkzeugleiste"]')).toBeNull();
    // Dieselbe Instanz: Eine neue lüde das PDF noch einmal.
    expect(doppel(fixture)).toBe(vorher);
    expect(doppel(fixture).zoom()).toBe(1.25);
  });
});
