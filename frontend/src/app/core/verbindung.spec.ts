import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Api } from './api';
import { Auth } from './auth';
import { ApiError } from './fehler';
import { Verbindung } from './verbindung';

/**
 * Das Verbindungsbanner.
 *
 * Die eine Unterscheidung, um die es hier geht: **Eine Antwort ist eine
 * Verbindung.** Ein 500 heisst, dass der Server erreichbar ist und etwas zu
 * sagen hat; ein geworfenes `fetch` heisst, dass niemand da war. Wer beides
 * gleich behandelt, zeigt bei einem Serverfehler ein Banner, das zum Warten
 * auffordert, obwohl Warten nichts aendert -- und verdeckt damit die
 * eigentliche Meldung.
 *
 * Geprueft wird ausserdem, dass **kein** Health-Endpunkt und **kein** Polling
 * entsteht: Gemessen wird ausschliesslich an den Aufrufen, die ohnehin
 * stattfinden.
 */

class AuthDouble {
  token(): Promise<string | null> {
    return Promise.resolve('token-123');
  }
}

function aufbauen(): { api: Api; verbindung: Verbindung } {
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), { provide: Auth, useValue: new AuthDouble() }],
  });
  return { api: TestBed.inject(Api), verbindung: TestBed.inject(Verbindung) };
}

function antwort(status: number, koerper: unknown = {}): Response {
  return new Response(JSON.stringify(koerper), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Verbindung', () => {
  const echtesFetch = globalThis.fetch;

  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => {
    globalThis.fetch = echtesFetch;
    vi.restoreAllMocks();
  });

  it('meldet nichts, solange nichts passiert ist', () => {
    const { verbindung } = aufbauen();
    expect(verbindung.zustand()).toBeNull();
    expect(verbindung.meldung()).toBeNull();
  });

  it('nennt den Server, wenn fetch wirft und das Geraet online ist', async () => {
    const { api, verbindung } = aufbauen();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(api.notebooks()).rejects.toBeInstanceOf(ApiError);

    expect(verbindung.zustand()).toBe('server');
    expect(verbindung.meldung()?.titel).toBe('Verbindung zum Server nicht möglich.');
  });

  it('nennt das Internet, wenn das Geraet offline ist', async () => {
    const { api, verbindung } = aufbauen();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(api.notebooks()).rejects.toBeInstanceOf(ApiError);

    expect(verbindung.zustand()).toBe('offline');
    expect(verbindung.meldung()?.titel).toBe('Keine Internetverbindung.');
  });

  it('haelt einen HTTP-Fehler nicht fuer einen Ausfall', async () => {
    const { api, verbindung } = aufbauen();
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(antwort(500, { code: 'unknown', message: 'Kaputt.' }));

    await expect(api.notebooks()).rejects.toBeInstanceOf(ApiError);

    // Der Server hat geantwortet. Das Banner haette hier nichts zu melden --
    // die Ursache steht im Fehler, nicht in der Leitung.
    expect(verbindung.zustand()).toBeNull();
  });

  /**
   * Vor dem Backend sitzt immer ein Proxy -- der des Dev-Servers oder nginx.
   * Ist das Backend weg, wirft `fetch` deshalb nicht: Es kommt eine Antwort,
   * nur eben vom Proxy. Zu erkennen ist sie daran, dass sie kein JSON ist
   * (F-59).
   */
  describe('wenn ein Proxy fuer das tote Backend antwortet', () => {
    function vomProxy(status: number, typ: string, text = ''): Response {
      return new Response(text, { status, headers: { 'Content-Type': typ } });
    }

    it.each([
      // Gemessen am Dev-Server: leer und ohne JSON.
      ['Dev-Server', 502, 'text/plain', ''],
      ['nginx', 502, 'text/html', '<html><h1>502 Bad Gateway</h1></html>'],
      ['nginx', 503, 'text/html', '<html><h1>503 Service Unavailable</h1></html>'],
    ])('meldet den Ausfall: %s, %i', async (_wer, status, typ, text) => {
      const { api, verbindung } = aufbauen();
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      globalThis.fetch = vi.fn().mockResolvedValue(vomProxy(status, typ, text));

      await expect(api.fragen('nb-1', 'Wie lang?')).rejects.toMatchObject({
        status: 0,
        code: 'network_error',
        message: expect.stringContaining('Verbindung zum Server nicht möglich.'),
      });
      expect(verbindung.zustand()).toBe('server');
    });

    it('raeumt ein stehendes Banner nicht weg', async () => {
      const { api, verbindung } = aufbauen();
      verbindung.netzwerkfehler();
      globalThis.fetch = vi.fn().mockResolvedValue(vomProxy(502, 'text/plain'));

      await expect(api.notebooks()).rejects.toBeInstanceOf(ApiError);

      expect(verbindung.zustand()).not.toBeNull();
      expect(verbindung.rueckkehr()).toBe(0);
    });

    // Nach oben abgegrenzt: Das Backend meldet selbst 502 und 503, etwa wenn
    // das Modell nicht antwortet. Dann ist es da, und sein Satz gilt.
    it.each([
      [502, 'Die Antwort konnte nicht erzeugt werden. Bitte später erneut versuchen.'],
      [503, 'Der Dienst ist gerade nicht erreichbar. Bitte später erneut versuchen.'],
    ])('laesst einen %i des Backends stehen', async (status, satz) => {
      const { api, verbindung } = aufbauen();
      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(antwort(status, { detail: { code: 'answer_failed', message: satz } }));

      await expect(api.fragen('nb-1', 'Wie lang?')).rejects.toMatchObject({
        status,
        code: 'answer_failed',
        message: satz,
      });
      expect(verbindung.zustand()).toBeNull();
    });

    // Bei 504 war das Backend da, nur zu langsam. Die Frage kann trotzdem
    // verarbeitet worden sein -- „keine Verbindung" waere eine Falschaussage.
    it('haelt einen Zeitablauf beim Proxy nicht fuer einen Ausfall', async () => {
      const { api, verbindung } = aufbauen();
      globalThis.fetch = vi.fn().mockResolvedValue(vomProxy(504, 'text/html', '<html></html>'));

      await expect(api.fragen('nb-1', 'Wie lang?')).rejects.toMatchObject({ status: 504 });
      expect(verbindung.zustand()).toBeNull();
    });
  });

  it('blendet das Banner nach dem naechsten geglueckten Aufruf aus', async () => {
    const { api, verbindung } = aufbauen();
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.notebooks()).rejects.toBeInstanceOf(ApiError);
    expect(verbindung.zustand()).not.toBeNull();

    globalThis.fetch = vi.fn().mockResolvedValue(antwort(200, []));
    await api.notebooks();

    expect(verbindung.zustand()).toBeNull();
  });

  it('fragt von sich aus nichts ab', async () => {
    const { api } = aufbauen();
    const gerufen = vi.fn().mockResolvedValue(antwort(200, []));
    globalThis.fetch = gerufen;

    await api.notebooks();
    // Ein Aufruf, nicht zwei: Es gibt keinen zusaetzlichen Health-Abruf
    // daneben. Und ohne Zutun passiert ueberhaupt nichts mehr.
    expect(gerufen).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 50));
    expect(gerufen).toHaveBeenCalledTimes(1);
  });

  it('meldet offline, sobald das Betriebssystem es sagt', () => {
    const { verbindung } = aufbauen();
    window.dispatchEvent(new Event('offline'));
    expect(verbindung.zustand()).toBe('offline');
  });

  it('raeumt das Banner bei "online" nicht von selbst weg', () => {
    const { verbindung } = aufbauen();
    window.dispatchEvent(new Event('offline'));

    window.dispatchEvent(new Event('online'));

    // Dass eine Netzwerkkarte wieder da ist, heisst nicht, dass der Server
    // antwortet. Weggeraeumt wird erst nach einem geglueckten Aufruf.
    expect(verbindung.zustand()).toBe('offline');
  });
});
