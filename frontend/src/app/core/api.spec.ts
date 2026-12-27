import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Api } from './api';
import { Auth } from './auth';
import { ApiError } from './fehler';

/**
 * Geprueft wird der gemeinsame Umschlag `anfrage`, nicht jede der rund zwanzig
 * Methoden darueber. Die sind einzeilige Weiterleitungen; was schiefgehen kann,
 * liegt im Umschlag: Token, Kopfzeilen, Fehlerbehandlung und die Frage, ob eine
 * Antwort ueberhaupt einen Koerper hat.
 */

/** Auth-Double: liefert genau das Token, das der Test vorgibt. */
class AuthDouble {
  token_: string | null = 'tok-123';
  async token(): Promise<string | null> {
    return this.token_;
  }
}

function jsonAntwort(koerper: unknown, status = 200): Response {
  return new Response(JSON.stringify(koerper), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Api', () => {
  let auth: AuthDouble;
  let api: Api;
  let abruf: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    auth = new AuthDouble();
    abruf = vi.fn(async () => jsonAntwort([]));
    vi.stubGlobal('fetch', abruf);

    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: Auth, useValue: auth }],
    });
    api = TestBed.inject(Api);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Die Kopfzeilen der zuletzt abgesetzten Anfrage. */
  function kopfzeilen(): Headers {
    return new Headers(abruf.mock.calls[0][1].headers as HeadersInit);
  }

  describe('ohne Token', () => {
    beforeEach(() => {
      auth.token_ = null;
    });

    it('wirft einen ApiError mit 401 und not_authenticated', async () => {
      await expect(api.notebooks()).rejects.toMatchObject({
        status: 401,
        code: 'not_authenticated',
      });
      await expect(api.notebooks()).rejects.toBeInstanceOf(ApiError);
    });

    // Der wichtigere Teil: Es darf gar keine Anfrage hinausgehen. Ein 401 vom
    // Server waere zwar auch kein Schaden, aber die Pruefung hier existiert,
    // damit das Netz nicht erst gefragt wird.
    it('setzt keine Anfrage ab', async () => {
      await expect(api.notebooks()).rejects.toThrow();

      expect(abruf).not.toHaveBeenCalled();
    });
  });

  describe('mit Token', () => {
    it('spricht die eigene API unter /api an', async () => {
      await api.notebooks();

      expect(abruf).toHaveBeenCalledTimes(1);
      expect(abruf.mock.calls[0][0]).toBe('/api/notebooks');
    });

    it('schickt das Zugriffstoken als Bearer-Kopfzeile mit', async () => {
      await api.notebooks();

      expect(kopfzeilen().get('authorization')).toBe('Bearer tok-123');
    });

    it('holt das Token bei jeder Anfrage neu, statt es zu merken', async () => {
      const holen = vi.spyOn(auth, 'token');

      await api.notebooks();
      auth.token_ = 'tok-erneuert';
      await api.notebooks();

      expect(holen).toHaveBeenCalledTimes(2);
      expect(new Headers(abruf.mock.calls[1][1].headers as HeadersInit).get('authorization')).toBe(
        'Bearer tok-erneuert',
      );
    });

    it('setzt bei einem JSON-Koerper den passenden Content-Type', async () => {
      abruf.mockResolvedValue(jsonAntwort({ id: '1', title: 'Neu' }));

      await api.notebookAnlegen('Neu');

      expect(kopfzeilen().get('content-type')).toBe('application/json');
      expect(abruf.mock.calls[0][1].method).toBe('POST');
      expect(abruf.mock.calls[0][1].body).toBe(JSON.stringify({ title: 'Neu' }));
    });

    /**
     * Der leiseste Fehler in dieser Datei. Bei `FormData` setzt der Browser den
     * Content-Type selbst -- einschliesslich der `boundary`, die den
     * Multipart-Koerper ueberhaupt erst zerlegbar macht. Wer ihn hier von Hand
     * setzt, loescht die Boundary, und jeder Upload scheitert serverseitig,
     * ohne dass im Browser etwas auffaellt.
     */
    it('setzt bei FormData keinen Content-Type', async () => {
      abruf.mockResolvedValue(jsonAntwort({ id: 's1' }));
      const datei = new File([new Uint8Array([1, 2, 3])], 'akte.pdf', {
        type: 'application/pdf',
      });

      await api.quelleHochladen('nb-1', datei);

      expect(kopfzeilen().has('content-type')).toBe(false);
      expect(abruf.mock.calls[0][1].body).toBeInstanceOf(FormData);
    });

    it('legt die Datei unter dem Feld file mit ihrem Namen ab', async () => {
      abruf.mockResolvedValue(jsonAntwort({ id: 's1' }));
      const datei = new File([new Uint8Array([1])], 'akte.pdf', { type: 'application/pdf' });

      await api.quelleHochladen('nb-1', datei);

      const formular = abruf.mock.calls[0][1].body as FormData;
      const gesendet = formular.get('file') as File;
      expect(gesendet.name).toBe('akte.pdf');
    });

    it('gibt den geparsten Koerper zurueck', async () => {
      abruf.mockResolvedValue(jsonAntwort([{ id: 'nb-1', title: 'Erstes' }]));

      await expect(api.notebooks()).resolves.toEqual([{ id: 'nb-1', title: 'Erstes' }]);
    });

    it('wirft bei einer Fehlerantwort den ApiError aus dem Koerper', async () => {
      abruf.mockResolvedValue(
        jsonAntwort({ detail: { code: 'file_too_large', message: 'Zu gross.' } }, 413),
      );

      await expect(api.notebooks()).rejects.toMatchObject({
        status: 413,
        code: 'file_too_large',
        message: 'Zu gross.',
      });
    });

    /**
     * Beim Loeschen antwortet das Backend ohne Koerper. `response.json()` wuerde
     * daran scheitern -- deshalb gibt es den Schalter `erwarteInhalt`.
     */
    it('liest beim Loeschen keinen Koerper', async () => {
      const antwort = new Response(null, { status: 204 });
      const lesen = vi.spyOn(antwort, 'json');
      abruf.mockResolvedValue(antwort);

      await expect(api.notebookLoeschen('nb-1')).resolves.toBeUndefined();

      expect(lesen).not.toHaveBeenCalled();
      expect(abruf.mock.calls[0][1].method).toBe('DELETE');
    });

    // Gegenprobe: Ueberall sonst wird der Koerper sehr wohl gelesen. Ohne
    // diesen Fall waere auch ein `erwarteInhalt`, das immer false ist, gruen.
    it('liest ueberall sonst den Koerper', async () => {
      const antwort = jsonAntwort({ id: 'nb-1' });
      const lesen = vi.spyOn(antwort, 'json');
      abruf.mockResolvedValue(antwort);

      await api.notebook('nb-1');

      expect(lesen).toHaveBeenCalledTimes(1);
    });
  });
});
