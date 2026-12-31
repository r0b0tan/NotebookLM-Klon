import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../app';
import { Auth } from '../core/auth';
import type { Message, Notebook, Source } from '../core/api-model';
import { Fenster } from '../core/fenster';
import { Toasts } from '../core/toasts';
import { Notizbuch } from './notizbuch';

/**
 * QA-45 und QA-46: Das Backend geht weg und kommt wieder (F-59).
 *
 * Absichtlich mit der echten `Api`. Die uebrigen Seitentests ersetzen sie und
 * werfen den Netzwerkfehler selbst -- dass er im Betrieb nie entstand, konnten
 * sie nicht bemerken. Ersetzt ist hier nur `fetch`, und es antwortet bei totem
 * Backend so, wie es der Proxy des Dev-Servers tut.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Berichte',
  created_at: '2026-12-31T10:00:00Z',
  updated_at: '2026-12-31T10:00:00Z',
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
  created_at: '2026-12-31T10:00:00Z',
};

const FRAGE = 'Wie lang ist die Frist?';

/** Backend samt Proxy davor. */
class Server {
  da = true;
  private verlauf: Message[] = [];

  readonly fetch = vi.fn(async (ziel: string, init: RequestInit = {}): Promise<Response> => {
    if (!this.da) {
      return new Response('', {
        status: 502,
        statusText: 'Bad Gateway',
        headers: { 'Content-Type': 'text/plain' },
      });
    }
    return new Response(JSON.stringify(this.antwort(ziel, init)), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  private antwort(ziel: string, init: RequestInit): unknown {
    switch (`${init.method ?? 'GET'} ${ziel}`) {
      case 'GET /api/notebooks':
        return [];
      case 'GET /api/notebooks/nb-1':
        return NOTIZBUCH;
      case 'GET /api/notebooks/nb-1/sources':
        return [QUELLE];
      case 'GET /api/notebooks/nb-1/messages':
        return this.verlauf;
      case 'GET /api/sources/q-1/file':
        return { url: 'blob:test', expires_in: 60 };
      case 'POST /api/notebooks/nb-1/messages':
        this.verlauf = [
          wortmeldung('m-1', 'user', FRAGE),
          wortmeldung('m-2', 'assistant', 'Zehn.'),
        ];
        return { message_id: 'm-2', text: 'Zehn.', citations: [], code: null };
      default:
        throw new Error(`Unerwarteter Aufruf: ${init.method ?? 'GET'} ${ziel}`);
    }
  }
}

function wortmeldung(id: string, role: Message['role'], content: string): Message {
  return { id, role, content, created_at: '2026-12-31T10:01:00Z', citations: [] };
}

describe('Backend weg und wieder da', () => {
  let server: Server;
  let rahmen: ComponentFixture<App>;
  let seite: ComponentFixture<Notizbuch>;

  beforeEach(() => {
    TestBed.resetTestingModule();
    server = new Server();
    vi.stubGlobal('fetch', server.fetch);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: Auth,
          useValue: {
            angemeldet: signal(true),
            abmeldungAbsichtlich: signal(false),
            email: signal('a@b.test'),
            token: () => Promise.resolve('tok'),
          },
        },
      ],
    });
    TestBed.inject(Fenster).setzenFuerTest(false);
    rahmen = TestBed.createComponent(App);
    seite = TestBed.createComponent(Notizbuch);
    seite.componentRef.setInput('id', 'nb-1');
  });

  afterEach(() => vi.unstubAllGlobals());

  async function beruhigen(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 0));
      rahmen.detectChanges();
      seite.detectChanges();
    }
  }

  function el(testid: string): HTMLElement | null {
    const wo = `[data-testid="${testid}"]`;
    return rahmen.nativeElement.querySelector(wo) ?? seite.nativeElement.querySelector(wo);
  }

  async function erneutVersuchen(): Promise<void> {
    const knopf = el('verbindung-erneut');
    expect(knopf, 'Es fehlt der Knopf „Erneut versuchen“').not.toBeNull();
    knopf!.click();
    await beruhigen();
  }

  async function fragen(text: string): Promise<void> {
    const feld = el('frage') as HTMLInputElement;
    feld.value = text;
    feld.dispatchEvent(new Event('input'));
    await beruhigen();
    el('absenden')!.click();
    await beruhigen();
  }

  /** Steht die Meldung ueber die gescheiterte Frage noch da?
   *
   * Am Dienst gelesen: Aus dem DOM geht ein Toast erst nach `animationend`, und
   * das gibt es in jsdom nicht.
   */
  function fragemeldung(): boolean {
    return TestBed.inject(Toasts)
      .alle()
      .some((t) => t.herkunft === 'frage' && !t.verlaesst);
  }

  /** Alles, was der Nutzer liest: Banner, Seite und Toasts. */
  function gelesen(): string {
    return `${rahmen.nativeElement.textContent} ${seite.nativeElement.textContent}`;
  }

  it('nennt den Ausfall beim Namen und laesst die Frage im Feld (QA-45)', async () => {
    await beruhigen();
    expect(el('verbindungsbanner')).toBeNull();
    server.da = false;

    await fragen(FRAGE);

    expect(gelesen()).toContain('Verbindung zum Server nicht möglich.');
    expect(el('verbindungsbanner')).not.toBeNull();
    expect(gelesen()).toContain('Frage fehlgeschlagen');
    expect(gelesen()).not.toContain('Unerwarteter Fehler');
    expect((el('frage') as HTMLInputElement).value).toBe(FRAGE);
    expect((el('frage') as HTMLInputElement).disabled).toBe(false);
  });

  it('macht nach „Erneut versuchen“ ohne Neuladen weiter (QA-46)', async () => {
    await beruhigen();
    server.da = false;
    await fragen(FRAGE);

    // Noch weg: Der Versuch raeumt nichts weg, obwohl der Proxy antwortet.
    await erneutVersuchen();
    expect(el('verbindungsbanner')).not.toBeNull();
    expect(fragemeldung()).toBe(true);

    server.da = true;
    await erneutVersuchen();
    expect(el('verbindungsbanner')).toBeNull();

    await fragen(FRAGE);
    expect(el('wortmeldung-assistant')?.textContent).toContain('Zehn.');
    expect(fragemeldung()).toBe(false);
  });

  it('holt ein Notizbuch nach, das waehrend des Ausfalls geoeffnet wurde', async () => {
    server.da = false;
    await beruhigen();
    expect(el('seitenfehler')?.textContent).toContain('Das Notizbuch konnte nicht geladen werden');
    expect(gelesen()).not.toContain('Unerwarteter Fehler');

    server.da = true;
    await erneutVersuchen();

    expect(el('verbindungsbanner')).toBeNull();
    expect(el('seitenfehler')).toBeNull();
    expect(el('frage')).not.toBeNull();
  });
});
