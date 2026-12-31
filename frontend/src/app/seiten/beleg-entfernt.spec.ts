import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { ApiCitation, Message, Notebook, Source } from '../core/api-model';
import { Fenster } from '../core/fenster';
import { Notizbuch } from './notizbuch';

/**
 * Wird eine Quelle entfernt, bleiben ihre Belege im Verlauf stehen, fuehren aber
 * nirgends mehr hin. Sie trugen die Farbe der ersten Quelle und sahen damit aus
 * wie deren Belege.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Lebensläufe',
  created_at: '2026-12-31T10:00:00Z',
  updated_at: '2026-12-31T10:00:00Z',
};

const QUELLE = {
  id: 'q-2',
  notebook_id: 'nb-1',
  filename: 'da.pdf',
  status: 'ready',
  page_count: 2,
} as Source;

function beleg(marker: number, source_id: string): ApiCitation {
  return { marker, source_id, filename: 'x.pdf', page_number: 1, quote: null, rects: [] };
}

/** Der Server schickt fuer eine entfernte Quelle eine leere Kennung. */
const ANTWORT: Message = {
  id: 'm-1',
  role: 'assistant',
  content: 'Weg [1], da [2], auch da [3].',
  created_at: '2026-12-31T10:01:00Z',
  citations: [beleg(1, ''), beleg(2, 'q-2'), beleg(3, 'q-2')],
};

async function aufbauen(schmal = false) {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      {
        provide: Api,
        useValue: {
          notebook: () => Promise.resolve(NOTIZBUCH),
          sources: () => Promise.resolve([QUELLE]),
          messages: () => Promise.resolve([ANTWORT]),
          dateiUrl: () => Promise.resolve({ url: 'blob:test' }),
        },
      },
    ],
  });
  TestBed.inject(Fenster).setzenFuerTest(schmal);
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  const beruhigen = async () => {
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  };
  await beruhigen();
  const pruef = (name: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      `[data-testid="${name}"]`,
    )!;
  return { pruef, beruhigen };
}

describe('Beleg einer entfernten Quelle', () => {
  beforeEach(() => TestBed.resetTestingModule());

  for (const name of ['beleg', 'belegquelle']) {
    it(`ist grau und nicht anklickbar (${name})`, async () => {
      const { pruef } = await aufbauen();
      const weg = pruef(`${name}-1`);
      expect(weg.style.getPropertyValue('--c')).toBe('var(--muted)');
      expect(weg.disabled).toBe(true);
      expect(weg.title).toBe('Die Quelle wurde entfernt.');

      const da = pruef(`${name}-2`);
      expect(da.style.getPropertyValue('--c')).toBe('var(--src-1)');
      expect(da.disabled).toBe(false);
    });
  }

  it('zaehlt am Telefon nicht als Fundstelle', async () => {
    const { pruef, beruhigen } = await aufbauen(true);
    pruef('beleg-2').click();
    await beruhigen();
    expect(pruef('fundstelle-anzeige').textContent).toContain('Fundstelle 1 von 2');
  });
});
