import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import { Toasts } from '../core/toasts';
import type { Answer, Message, Notebook, Source } from '../core/api-model';
import { ApiError } from '../core/fehler';
import { Fenster } from '../core/fenster';
import { Notizbuch } from './notizbuch';

/**
 * Was passiert, wenn eine Frage nicht durchgeht.
 *
 * Die Frage ist der Weg, den jeder Nutzer geht, und der Erfolgsfall ist im
 * Browsertest abgedeckt. Der Fehlerfall war es nicht: Dass die vorlaeufige
 * Wortmeldung wieder verschwindet, die Frage zurueck ins Feld kommt und das
 * Eingabefeld nicht gesperrt bleibt, haing an nichts.
 *
 * Gerade der letzte Punkt waere teuer: Ein Feld, das nach einem Fehlschlag
 * gesperrt bleibt, macht die Seite unbenutzbar, ohne dass es wie ein Fehler
 * aussieht.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Ein Notizbuch',
  created_at: '2026-12-28T10:00:00Z',
  updated_at: '2026-12-28T10:00:00Z',
};

const QUELLE: Source = {
  id: 'q-1',
  notebook_id: 'nb-1',
  filename: 'bericht.pdf',
  status: 'ready',
  error_code: null,
  page_count: 3,
  byte_size: 4000,
  phase: null,
  phase_fertig: null,
  phase_gesamt: null,
  created_at: '2026-12-28T10:00:00Z',
};

const ANTWORT: Message[] = [
  {
    id: 'm-1',
    role: 'user',
    content: 'Wie lang ist die Frist?',
    created_at: '2026-12-28T10:01:00Z',
    citations: [],
  },
  {
    id: 'm-2',
    role: 'assistant',
    content: 'Dreiundzwanzig Werktage.',
    created_at: '2026-12-28T10:01:01Z',
    citations: [],
  },
];

class ApiDouble {
  /** Wird gesetzt, dann scheitert die naechste Frage damit. */
  fragefehler: Error | null = null;
  gefragt: string[] = [];
  private verlauf: Message[] = [];

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([QUELLE]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([...this.verlauf]);
  }
  source(): Promise<Source> {
    return Promise.resolve(QUELLE);
  }
  dateiUrl(): Promise<{ url: string }> {
    return Promise.resolve({ url: 'blob:test' });
  }
  fragen(_notebookId: string, inhalt: string): Promise<Answer> {
    this.gefragt.push(inhalt);
    if (this.fragefehler) {
      return Promise.reject(this.fragefehler);
    }
    this.verlauf = [...ANTWORT];
    return Promise.resolve({ message: ANTWORT[1], citations: [] } as unknown as Answer);
  }
}

type Fixture = ComponentFixture<Notizbuch>;

async function beruhigen(fixture: Fixture): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function aufbauen(): Promise<{ fixture: Fixture; api: ApiDouble }> {
  const api = new ApiDouble();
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
  await beruhigen(fixture);
  await beruhigen(fixture);
  return { fixture, api };
}

function pruef(fixture: Fixture, testid: string): HTMLElement | null {
  return fixture.nativeElement.querySelector(`[data-testid="${testid}"]`);
}

async function fragen(fixture: Fixture, text: string): Promise<void> {
  const feld = pruef(fixture, 'frage') as HTMLInputElement;
  feld.value = text;
  feld.dispatchEvent(new Event('input'));
  await beruhigen(fixture);
  (pruef(fixture, 'absenden') as HTMLButtonElement).click();
  await beruhigen(fixture);
  await beruhigen(fixture);
}

/**
 * Erhebt den Zustand des Chats **in einem Zug** (F-39).
 *
 * `fehler` kommt seit der Umstellung auf Toasts aus dem Dienst und nicht mehr
 * aus dem Seitenbanner: Eine gescheiterte Frage ist ein **Ereignis**. Das
 * Banner traegt nur noch, was weiterhin gilt -- etwa ein Notizbuch, das sich
 * nicht laden liess. Gelesen wird am Dienst und nicht am DOM, weil die
 * Toasts `app.ts` ausserhalb dieser Seite zeichnet.
 */
function chat(fixture: Fixture): {
  fehler: string | null;
  fragen: number;
  antworten: number;
  feld: string;
  gesperrt: boolean;
  laeuft: boolean;
} {
  const feld = pruef(fixture, 'frage') as HTMLInputElement | null;
  return {
    fehler:
      TestBed.inject(Toasts)
        .alle()
        .find((x) => x.herkunft === 'frage' && !x.verlaesst)?.text ?? null,
    fragen: fixture.nativeElement.querySelectorAll('[data-testid="wortmeldung-user"]').length,
    antworten: fixture.nativeElement.querySelectorAll('[data-testid="wortmeldung-assistant"]')
      .length,
    feld: feld?.value ?? '',
    gesperrt: feld?.disabled ?? false,
    laeuft: pruef(fixture, 'antwort-laeuft') !== null,
  };
}

describe('Eine Frage, die nicht durchgeht', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('geht im Normalfall durch -- Frage und Antwort stehen da, das Feld ist leer', async () => {
    const { fixture, api } = await aufbauen();

    await fragen(fixture, 'Wie lang ist die Frist?');

    expect(api.gefragt).toEqual(['Wie lang ist die Frist?']);
    expect(chat(fixture)).toEqual({
      fehler: null,
      fragen: 1,
      antworten: 1,
      feld: '',
      gesperrt: false,
      laeuft: false,
    });
  });

  it('sagt, was schiefging, und laesst den Nutzer weitermachen', async () => {
    const { fixture } = await aufbauen();
    const api = TestBed.inject(Api) as unknown as ApiDouble;
    api.fragefehler = new ApiError(503, 'llm_unavailable', 'Das Modell antwortet gerade nicht.');

    await fragen(fixture, 'Wie lang ist die Frist?');

    const stand = chat(fixture);
    expect(stand.fehler).toContain('Das Modell antwortet gerade nicht.');
    // Die vorlaeufige Wortmeldung ist wieder weg: Sonst stuende im Verlauf
    // eine Frage, die der Server nie gesehen hat -- nach dem Neuladen waere
    // sie verschwunden.
    expect(stand.fragen).toBe(0);
    expect(stand.antworten).toBe(0);
    // Und die Frage steht wieder im Feld, statt verloren zu sein.
    expect(stand.feld).toBe('Wie lang ist die Frist?');
    expect(stand.gesperrt).toBe(false);
    expect(stand.laeuft).toBe(false);
  });

  it('der zweite Versuch gelingt und raeumt die Meldung weg', async () => {
    const { fixture } = await aufbauen();
    const api = TestBed.inject(Api) as unknown as ApiDouble;
    api.fragefehler = new ApiError(503, 'llm_unavailable', 'Das Modell antwortet gerade nicht.');
    await fragen(fixture, 'Wie lang ist die Frist?');
    expect(chat(fixture).fehler).not.toBeNull();

    api.fragefehler = null;
    (pruef(fixture, 'absenden') as HTMLButtonElement).click();
    await beruhigen(fixture);
    await beruhigen(fixture);

    expect(chat(fixture)).toEqual({
      fehler: null,
      fragen: 1,
      antworten: 1,
      feld: '',
      gesperrt: false,
      laeuft: false,
    });
    expect(api.gefragt).toEqual(['Wie lang ist die Frist?', 'Wie lang ist die Frist?']);
  });

  it('eine leere Frage wird gar nicht erst gestellt', async () => {
    const { fixture, api } = await aufbauen();

    await fragen(fixture, '   ');

    expect(api.gefragt).toEqual([]);
    expect(chat(fixture).fragen).toBe(0);
  });
});
