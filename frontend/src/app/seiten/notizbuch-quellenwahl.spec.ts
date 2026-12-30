import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, SignedUrl, Source } from '../core/api-model';
import { PdfViewer } from '../pdf/pdf-viewer';
import { Notizbuch } from './notizbuch';

/**
 * Welches Dokument die Seite zeigt, wenn mehrere Quellen bereit sind (AP-01, C).
 *
 * Der Punkt ist nicht die Anzeige, sondern was sie kostet: Jede Datei, die
 * sich von selbst oeffnet, ist ein vollstaendiger Download. Bei **einer**
 * bereiten Quelle ist das richtig -- es gibt nichts zu entscheiden. Bei
 * mehreren waere es Raten, und zwar auf Kosten der Leitung des Nutzers.
 *
 * Zugesichert wird deshalb in beide Richtungen: dass sich bei genau einer
 * Quelle etwas zeigt, **und** dass sich bei zweien nichts zeigt und keine
 * signierte URL angefordert wird. Die zweite Haelfte ist die, die ohne Test
 * still verlorengeht -- eine zusaetzliche Zeile in `automatischWaehlen` faellt
 * niemandem auf, bis jemand mit teurem Mobilfunk ein Notizbuch oeffnet.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Recherche',
  created_at: '2026-12-29T10:00:00Z',
  updated_at: '2026-12-29T10:00:00Z',
};

function quelle(id: string, filename: string, status: Source['status'] = 'ready'): Source {
  const laeuft = status === 'pending' || status === 'processing';
  return {
    id,
    notebook_id: 'nb-1',
    filename,
    status,
    error_code: null,
    page_count: 3,
    byte_size: 1234,
    phase: laeuft ? 'lesen' : null,
    phase_fertig: laeuft ? 1 : null,
    phase_gesamt: laeuft ? 3 : null,
    created_at: '2026-12-29T10:00:00Z',
  };
}

class ApiDouble {
  /** Je Quelle: wie oft eine signierte URL angefordert wurde. */
  readonly urlAbrufe: string[] = [];

  constructor(private readonly quellen: Source[]) {}

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve(this.quellen);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  dateiUrl(sourceId: string): Promise<SignedUrl> {
    this.urlAbrufe.push(sourceId);
    return Promise.resolve({ url: `https://example.test/${sourceId}.pdf`, expires_in: 300 });
  }
}

describe('Welches Dokument sich bei mehreren Quellen zeigt', () => {
  let api: ApiDouble;

  function aufbauen(quellen: Source[]): void {
    TestBed.resetTestingModule();
    api = new ApiDouble(quellen);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Api, useValue: api },
      ],
    });
  }

  /** Siehe notizbuch-dublette.spec.ts: `whenStable` allein flusht keine
   * Mikrotasks, und die Seite laedt ihren Zustand in `then`-Ketten. */
  async function beruhigen(fixture: ComponentFixture<Notizbuch>): Promise<void> {
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function seite(): Promise<ComponentFixture<Notizbuch>> {
    const fixture = TestBed.createComponent(Notizbuch);
    fixture.componentRef.setInput('id', 'nb-1');
    fixture.detectChanges();
    await beruhigen(fixture);
    await beruhigen(fixture);
    return fixture;
  }

  function betrachter(fixture: ComponentFixture<Notizbuch>): Element | null {
    return fixture.nativeElement.querySelector('app-pdf-viewer');
  }

  /** Die Datei, die die Seite dem Betrachter uebergibt.
   *
   * `src` ist eine Signal-Eingabe, kein DOM-Attribut -- `getAttribute('src')`
   * liefert deshalb immer null. Gefragt wird die Eingabe selbst: Das ist die
   * Grenze zwischen Seite und Betrachter und damit beobachtbares Verhalten,
   * nicht Innenleben der Seite.
   */
  function gezeigteDatei(fixture: ComponentFixture<Notizbuch>): string | null {
    const kind = fixture.debugElement.query(By.directive(PdfViewer));
    return kind ? (kind.componentInstance as PdfViewer).src() : null;
  }

  it('C1: genau eine bereite Quelle zeigt sich von selbst', async () => {
    aufbauen([quelle('q-1', 'handbuch.pdf')]);
    const fixture = await seite();

    expect(betrachter(fixture)).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="kein-dokument"]')).toBeNull();
    expect(api.urlAbrufe).toEqual(['q-1']);
  });

  it('C2: zwei bereite Quellen zeigen von selbst gar nichts', async () => {
    aufbauen([quelle('q-1', 'handbuch.pdf'), quelle('q-2', 'bauteile.pdf')]);
    const fixture = await seite();

    expect(betrachter(fixture)).toBeNull();
    // Und zwar nicht, weil nichts da waere: Die Seite sagt, dass zu waehlen ist.
    const hinweis = fixture.nativeElement.querySelector('[data-testid="kein-dokument"]');
    expect(hinweis).not.toBeNull();
    expect(hinweis.textContent).toContain('auswählen');
    // Der eigentliche Punkt: keine Datei wurde angefordert.
    expect(api.urlAbrufe).toEqual([]);
  });

  it('C2b: solange noch eine Quelle laeuft, geht auch die einzige bereite nicht auf', async () => {
    aufbauen([quelle('q-1', 'handbuch.pdf'), quelle('q-2', 'bauteile.pdf', 'processing')]);
    const fixture = await seite();

    // Bis E-38 war das eindeutig genug zum Oeffnen. Es nahm dem Nutzer aber
    // die Uebersicht darueber, wie weit die andere ist.
    expect(betrachter(fixture)).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="mehrere-liste"]')).not.toBeNull();
    expect(api.urlAbrufe).toEqual([]);
  });

  it('C3: ein Klick auf eine Quelle zeigt genau diese, ein zweiter schaltet um', async () => {
    aufbauen([quelle('q-1', 'handbuch.pdf'), quelle('q-2', 'bauteile.pdf')]);
    const fixture = await seite();
    const komponente = fixture.componentInstance as unknown as {
      quelleWaehlen(id: string): Promise<void>;
    };

    await komponente.quelleWaehlen('q-2');
    await beruhigen(fixture);

    expect(gezeigteDatei(fixture)).toBe('https://example.test/q-2.pdf');
    expect(api.urlAbrufe).toEqual(['q-2']);

    await komponente.quelleWaehlen('q-1');
    await beruhigen(fixture);

    // Umgeschaltet, nicht dazugelegt: Es bleibt bei einem Betrachter, und er
    // zeigt die zuletzt gewaehlte Datei.
    expect(fixture.nativeElement.querySelectorAll('app-pdf-viewer')).toHaveLength(1);
    expect(gezeigteDatei(fixture)).toBe('https://example.test/q-1.pdf');
    expect(api.urlAbrufe).toEqual(['q-2', 'q-1']);
  });
});
