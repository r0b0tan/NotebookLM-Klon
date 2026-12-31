import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { ApiCitation, Message, Notebook } from '../core/api-model';
import { Notizbuch } from './notizbuch';

/**
 * Das Modell gliedert laengere Antworten mit Markdown. Der Chat zeigte den Text
 * unveraendert: Sternchen statt Fettschrift, alles in einem Absatz (F-58).
 *
 * Geprueft wird ueber die ganze Seite und nicht am Zerleger: Es zaehlt, was der
 * Nutzer sieht.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Deutsche Bahn',
  created_at: '2026-12-31T10:00:00Z',
  updated_at: '2026-12-31T10:00:00Z',
};

function beleg(marker: number): ApiCitation {
  return {
    marker,
    source_id: 'q-1',
    filename: 'bericht.pdf',
    page_number: marker,
    quote: null,
    rects: [],
  };
}

async function anzeigen(content: string, role: Message['role'] = 'assistant') {
  const nachricht: Message = {
    id: 'm-1',
    role,
    content,
    created_at: '2026-12-31T10:01:00Z',
    citations: role === 'assistant' ? [beleg(1), beleg(3)] : [],
  };
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      {
        provide: Api,
        useValue: {
          notebook: () => Promise.resolve(NOTIZBUCH),
          sources: () => Promise.resolve([]),
          messages: () => Promise.resolve([nachricht]),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
  await fixture.whenStable();

  const feld = (fixture.nativeElement as HTMLElement).querySelector(
    `[data-testid="wortmeldung-${role}"]`,
  )!;
  const texte = (auswahl: string) =>
    Array.from(feld.querySelectorAll(auswahl)).map((e) => e.textContent!.trim());
  return {
    feld,
    absaetze: texte('p'),
    fett: texte('strong'),
    punkte: texte('ul > li'),
    nummern: texte('ol > li'),
  };
}

describe('Formatierung einer Antwort', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('zeigt Fettschrift und Absaetze statt der Zeichen dafuer', async () => {
    const { absaetze, fett, feld } = await anzeigen(
      '**2023:** Rund 56 km Tunnel waren aufgefahren. [1]\n\n**2025:** Keine Angaben. [3]',
    );
    expect(absaetze).toEqual([
      '2023: Rund 56 km Tunnel waren aufgefahren. 1',
      '2025: Keine Angaben. 3',
    ]);
    expect(fett).toEqual(['2023:', '2025:']);
    // Die Ziffern bleiben Knoepfe, auch im zweiten Absatz.
    expect(feld.querySelectorAll('button.fn')).toHaveLength(2);
  });

  it('macht aus einer Aufzaehlung eine Liste', async () => {
    const { absaetze, punkte, fett } = await anzeigen(
      'Die Jahre:\n- **2023:** 28 Stützen [1]\n- 2024: Dach\n\n* 2025: offen [3]\nMehr steht dort nicht.',
    );
    expect(punkte).toEqual(['2023: 28 Stützen 1', '2024: Dach', '2025: offen 3']);
    expect(fett).toEqual(['2023:']);
    expect(absaetze).toEqual(['Die Jahre:', 'Mehr steht dort nicht.']);
  });

  it('macht aus einer nummerierten Aufzaehlung eine Liste', async () => {
    const { nummern } = await anzeigen('1. Ausschreibung [1]\n\n2. Vergabe\n3. Bau');
    expect(nummern).toEqual(['Ausschreibung 1', 'Vergabe', 'Bau']);
  });

  it('haelt ein Datum am Zeilenanfang nicht fuer eine Aufzaehlung', async () => {
    const { absaetze, nummern } = await anzeigen('31. Dezember 2023: 56 km [1]\n2024. Mehr nicht.');
    expect(nummern).toEqual([]);
    expect(absaetze).toEqual(['31. Dezember 2023: 56 km 1', '2024. Mehr nicht.']);
  });

  it('zeigt eine Ueberschrift fett und ohne Rauten', async () => {
    const { absaetze, fett } = await anzeigen('### Baufortschritt [1]\nDas Dach ist zu.');
    expect(absaetze).toEqual(['Baufortschritt 1', 'Das Dach ist zu.']);
    expect(fett).toEqual(['Baufortschritt']);
  });

  it('laesst stehen, was keine Formatierung ist', async () => {
    const text = '5 ** 3, Umsatz* und **offen; <b>roh</b> - kein Punkt';
    const { absaetze, fett, feld } = await anzeigen(text);
    expect(absaetze).toEqual([text]);
    expect(fett).toEqual([]);
    // Dokumenttext bleibt Text. Er wird nie als HTML eingesetzt.
    expect(feld.querySelector('b')).toBeNull();
  });

  it('setzt kein Leerzeichen vor das Satzzeichen', async () => {
    const { absaetze } = await anzeigen('**Umsatz**: 5 Mrd. € [1]; Gewinn [3].');
    expect(absaetze).toEqual(['Umsatz: 5 Mrd. € 1; Gewinn 3.']);
  });

  it('ruehrt die Frage des Nutzers nicht an', async () => {
    const { feld, fett } = await anzeigen('Was heißt **2023:** hier?', 'user');
    expect(feld.textContent?.trim()).toBe('Was heißt **2023:** hier?');
    expect(fett).toEqual([]);
  });
});
