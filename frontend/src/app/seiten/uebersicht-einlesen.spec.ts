import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, PublicConfig, Source } from '../core/api-model';
import { Fenster } from '../core/fenster';
import { Notizbuch } from './notizbuch';

/**
 * Die Übersicht über mehrere Dokumente bleibt stehen, bis das letzte durch ist.
 *
 * Vorher sprang die Ansicht in das erste fertige PDF, während die übrigen noch
 * arbeiteten. Seit Dokumente nacheinander eingelesen werden (E-37), ist
 * „eines fertig, der Rest wartet" nicht die Ausnahme, sondern der Normalfall
 * -- und genau dann war nicht mehr zu sehen, wie weit die anderen sind.
 *
 * Zugesichert wird in beide Richtungen: Von selbst springt nichts, solange
 * gearbeitet wird; ein Klick auf einen fertigen Reiter öffnet ihn trotzdem;
 * und ist alles durch, gilt wieder die Regel aus E-27.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Berichte',
  created_at: '2026-12-30T10:00:00Z',
  updated_at: '2026-12-30T10:00:00Z',
};

const GRENZEN: PublicConfig = {
  supabase_url: 'https://instanz.example',
  supabase_anon_key: 'anon',
  llm_provider: 'fake',
  max_upload_bytes: 1_000_000,
  max_pages_per_pdf: 400,
};

function quelle(id: string, status: Source['status'], felder: Partial<Source> = {}): Source {
  return {
    id,
    notebook_id: 'nb-1',
    filename: `${id}.pdf`,
    status,
    error_code: status === 'failed' ? 'no_extractable_text' : null,
    page_count: status === 'ready' ? 12 : null,
    byte_size: 4000,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-30T10:00:00Z',
    ...felder,
  };
}

/** Ein Server, dessen Quellen der Test weiterstellt. */
class ApiDouble {
  /** Jede Quelle, deren Datei geholt wurde. Jeder Eintrag ist ein Download. */
  readonly geholt: string[] = [];
  /** Offene Uploads in der Reihenfolge, in der sie begonnen haben. */
  readonly sendungen: {
    fertig: (quelle: Source) => void;
    scheitern: (fehler: Error) => void;
  }[] = [];

  constructor(private stand: Source[]) {}

  setzen(neu: Source): void {
    const bekannt = this.stand.some((q) => q.id === neu.id);
    this.stand = bekannt
      ? this.stand.map((q) => (q.id === neu.id ? neu : q))
      : [...this.stand, neu];
  }

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([...this.stand]);
  }
  source(id: string): Promise<Source> {
    return Promise.resolve(this.stand.find((q) => q.id === id)!);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  grenzen(): Promise<PublicConfig> {
    return Promise.resolve(GRENZEN);
  }
  dateiUrl(id: string): Promise<{ url: string }> {
    this.geholt.push(id);
    return Promise.resolve({ url: `blob:${id}` });
  }
  quelleHochladen(): { ergebnis: Promise<Source>; abbrechen: () => void } {
    const ergebnis = new Promise<Source>((fertig, scheitern) => {
      this.sendungen.push({ fertig, scheitern });
    });
    return { ergebnis, abbrechen: () => undefined };
  }
}

type Fixture = ComponentFixture<Notizbuch>;

/** Laesst die Statusabfragen laufen; zwei Runden, damit jede sicher dran war. */
async function abwarten(fixture: Fixture): Promise<void> {
  await vi.advanceTimersByTimeAsync(2100);
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
}

async function aufbauen(stand: Source[]): Promise<{ fixture: Fixture; api: ApiDouble }> {
  const api = new ApiDouble(stand);
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: api },
    ],
  });
  TestBed.inject(Fenster).setzenFuerTest(false);
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await abwarten(fixture);
  return { fixture, api };
}

/** Was die Fläche zeigt, **in einem Zug** erhoben (F-39). */
function flaeche(fixture: Fixture): {
  dokument: boolean;
  titel: string | null;
  zeilen: string[];
  gesperrt: string[];
} {
  const wurzel = fixture.nativeElement as HTMLElement;
  const zeilen = [...wurzel.querySelectorAll('[data-testid="mehrere-liste"] .src-row')];
  const reiter = [...wurzel.querySelectorAll<HTMLButtonElement>('.src-tab:not(.src-tab--add)')];
  return {
    dokument: wurzel.querySelector('app-pdf-viewer') !== null,
    titel: wurzel.querySelector('.viewer .empty__title')?.textContent?.trim() ?? null,
    zeilen: zeilen.map((z) => {
      const name = z.querySelector('.src-row__name')!.textContent!.trim();
      const zeichen = z.querySelector('.src-status')!.className;
      return `${name} ${/src-status--(\w+)/.exec(zeichen)![1]}`;
    }),
    gesperrt: reiter
      .filter((r) => r.disabled)
      .map((r) => r.getAttribute('data-testid')!.replace('quelle-', '')),
  };
}

async function reiterKlicken(fixture: Fixture, id: string): Promise<void> {
  (fixture.nativeElement.querySelector(`[data-testid="quelle-${id}"]`) as HTMLElement).click();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
}

describe('Mehrere Dokumente werden eingelesen', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('springt nicht in das erste fertige Dokument, solange andere arbeiten', async () => {
    const { fixture, api } = await aufbauen([
      quelle('a', 'processing'),
      quelle('b', 'pending'),
      quelle('c', 'pending'),
    ]);

    api.setzen(quelle('a', 'ready'));
    api.setzen(quelle('b', 'processing'));
    await abwarten(fixture);

    expect(api.geholt).toEqual([]);
    expect(flaeche(fixture)).toEqual({
      dokument: false,
      titel: '2 Quellen werden verarbeitet',
      // Die fertige steht weiter dabei. Verschwaende sie, waere die Liste
      // keine Uebersicht, sondern nur der Rest.
      zeilen: ['a.pdf ready', 'b.pdf processing', 'c.pdf queued'],
      gesperrt: ['b', 'c'],
    });
  });

  it('bleibt auch beim letzten noch stehen', async () => {
    // Die Grenze, an der die alte Liste kippte: Ab einer unfertigen Quelle
    // sprach die Flaeche nur noch ueber diese eine.
    const { fixture, api } = await aufbauen([
      quelle('a', 'ready'),
      quelle('b', 'ready'),
      quelle('c', 'processing'),
    ]);

    expect(api.geholt).toEqual([]);
    expect(flaeche(fixture)).toEqual({
      dokument: false,
      titel: '1 Quelle wird verarbeitet',
      zeilen: ['a.pdf ready', 'b.pdf ready', 'c.pdf processing'],
      gesperrt: ['c'],
    });
  });

  it('öffnet ein fertiges Dokument, wenn man seinen Reiter anklickt, und bleibt dabei', async () => {
    const { fixture, api } = await aufbauen([
      quelle('a', 'ready'),
      quelle('b', 'processing'),
      quelle('c', 'pending'),
    ]);

    await reiterKlicken(fixture, 'a');
    expect(api.geholt).toEqual(['a']);
    expect(flaeche(fixture).dokument).toBe(true);

    // Was der Nutzer selbst geöffnet hat, nimmt ihm die Übersicht nicht weg:
    // weder solange die anderen arbeiten noch wenn sie fertig werden.
    api.setzen(quelle('b', 'ready'));
    await abwarten(fixture);
    expect(flaeche(fixture)).toMatchObject({ dokument: true, gesperrt: ['c'] });

    api.setzen(quelle('c', 'ready'));
    await abwarten(fixture);
    expect(flaeche(fixture)).toMatchObject({ dokument: true, gesperrt: [] });
    expect(api.geholt).toEqual(['a']);
  });

  it('lässt wählen, wenn am Ende mehrere bereit sind', async () => {
    const { fixture, api } = await aufbauen([quelle('a', 'ready'), quelle('b', 'processing')]);

    api.setzen(quelle('b', 'ready'));
    await abwarten(fixture);

    expect(api.geholt).toEqual([]);
    expect(flaeche(fixture)).toEqual({
      dokument: false,
      titel: 'Quelle auswählen',
      zeilen: [],
      gesperrt: [],
    });
  });

  it('öffnet das einzige lesbare, sobald das letzte gescheitert ist', async () => {
    const { fixture, api } = await aufbauen([quelle('a', 'ready'), quelle('b', 'processing')]);
    expect(api.geholt).toEqual([]);

    api.setzen(quelle('b', 'failed'));
    await abwarten(fixture);

    expect(api.geholt).toEqual(['a']);
    expect(flaeche(fixture).dokument).toBe(true);
  });

  it('verspricht nichts mehr, wenn alle gescheitert sind', async () => {
    const { fixture } = await aufbauen([quelle('a', 'failed'), quelle('b', 'failed')]);
    const text = fixture.nativeElement.querySelector('[data-testid="mehrere-text"]')!.textContent;

    expect(flaeche(fixture).titel).toBe('Keine dieser Quellen konnte gelesen werden');
    // Hier stand „Sobald ein PDF bereit ist …" -- es kommt aber keines mehr.
    expect(text).toBe('Woran es lag, steht bei jeder Datei.');
  });

  it('verweist auf die lesbaren, wenn nur einige gescheitert sind', async () => {
    const { fixture } = await aufbauen([
      quelle('a', 'ready'),
      quelle('b', 'ready'),
      quelle('c', 'failed'),
      quelle('d', 'failed'),
    ]);
    const text = fixture.nativeElement.querySelector('[data-testid="mehrere-text"]')!.textContent;
    expect(text).toBe('Woran es lag, steht bei jeder Datei. Die übrigen kannst du oben öffnen.');
  });

  it('öffnet ein einzelnes Dokument weiterhin von selbst', async () => {
    const { fixture, api } = await aufbauen([quelle('a', 'processing')]);
    expect(flaeche(fixture).titel).toBe('a.pdf wird verarbeitet');

    api.setzen(quelle('a', 'ready'));
    await abwarten(fixture);

    expect(api.geholt).toEqual(['a']);
    expect(flaeche(fixture).dokument).toBe(true);
  });

  describe('auch was noch hochgeladen wird, zählt als Arbeit', () => {
    async function zweiDateienWaehlen(): Promise<{ fixture: Fixture; api: ApiDouble }> {
      const { fixture, api } = await aufbauen([]);
      const eingabe = fixture.nativeElement.querySelector(
        '[data-testid="dateien-leer"]',
      ) as HTMLInputElement;
      const dateien = ['a.pdf', 'b.pdf'].map(
        (name) => new File([new Uint8Array(10)], name, { type: 'application/pdf' }),
      );
      Object.defineProperty(eingabe, 'files', { value: dateien, configurable: true });
      eingabe.dispatchEvent(new Event('change', { bubbles: true }));
      await abwarten(fixture);

      // Die erste ist beim Server und schon fertig, die zweite noch unterwegs.
      api.setzen(quelle('a', 'ready'));
      api.sendungen[0].fertig(quelle('a', 'pending'));
      await abwarten(fixture);
      return { fixture, api };
    }

    it('springt nicht, solange die zweite Datei noch unterwegs ist', async () => {
      // Eine kleine Datei ist eingelesen, bevor eine grosse ueberhaupt beim
      // Server ist. In der Quellenliste steht dann nur die fertige.
      const { api } = await zweiDateienWaehlen();
      expect(api.sendungen).toHaveLength(2);
      expect(api.geholt).toEqual([]);
    });

    it('öffnet die erste, wenn der zweite Upload scheitert', async () => {
      // Danach fragt niemand mehr einen Status ab. Haenge das Oeffnen an der
      // Statusabfrage, bliebe die Flaeche leer.
      const { fixture, api } = await zweiDateienWaehlen();
      api.sendungen[1].scheitern(new Error('Leitung weg'));
      await abwarten(fixture);
      expect(api.geholt).toEqual(['a']);
    });
  });
});
