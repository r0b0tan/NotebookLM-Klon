import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { modellanbieterPruefen } from './modellanbieter';

/**
 * Die Sperre, die verhindert, dass ein Browserlauf gegen eine fremde Instanz
 * das kostenpflichtige Modell befragt.
 *
 * Warum sie Tests bekommt: Sie hatte dreimal ein Loch, und eines davon entstand
 * beim Stopfen des vorigen (F-24). Belegt wurde sie bis jetzt von Hand -- gegen
 * einen Container oder einen toten Port, also genau so oft, wie jemand daran
 * dachte.
 *
 * Jeder Fall grenzt nach beiden Seiten ab. "Kehrt zurueck" reicht nicht: Wenn
 * sie durchlaufen soll, darf sie *kein* `fetch` abgesetzt haben, und wenn sie
 * pruefen soll, muss genau ein `fetch` an genau die erwartete Adresse gegangen
 * sein. Andersherum waere ein Test gruen, der die Sperre ganz entfernt.
 */
describe('modellanbieterPruefen', () => {
  let holen: ReturnType<typeof vi.fn>;
  const echtesFetch = globalThis.fetch;

  /** Antwort-Double: so viel von `Response`, wie die Funktion anfasst. */
  function antwort(koerper: unknown, status = 200): unknown {
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Not Found',
      json: async () => koerper,
    };
  }

  beforeEach(() => {
    holen = vi.fn();
    globalThis.fetch = holen as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = echtesFetch;
  });

  describe('laeuft durch, ohne zu fragen', () => {
    it('wenn keine fremde Adresse gesetzt ist -- dann erzwingt Playwright selbst fake', async () => {
      await expect(modellanbieterPruefen({})).resolves.toBeUndefined();
      expect(holen).not.toHaveBeenCalled();
    });

    it('wenn die Adresse nur aus Leerzeichen besteht', async () => {
      await expect(modellanbieterPruefen({ PLAYWRIGHT_BASE_URL: '   ' })).resolves.toBeUndefined();
      expect(holen).not.toHaveBeenCalled();
    });

    it('wenn ein Echtlauf ausdruecklich verlangt ist', async () => {
      await expect(
        modellanbieterPruefen({
          PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080',
          PLAYWRIGHT_LLM_PROVIDER: 'openai',
        }),
      ).resolves.toBeUndefined();
      expect(holen).not.toHaveBeenCalled();
    });

    it('auch wenn der Echtlauf gross geschrieben ist -- Schreibweise hebelt nichts aus', async () => {
      await expect(
        modellanbieterPruefen({
          PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080',
          PLAYWRIGHT_LLM_PROVIDER: 'OpenAI',
        }),
      ).resolves.toBeUndefined();
      expect(holen).not.toHaveBeenCalled();
    });
  });

  describe('fragt trotzdem nach', () => {
    // Das ist die Haelfte, die dreimal falsch war. `PLAYWRIGHT_LLM_PROVIDER`
    // wirkt nur auf ein Backend, das Playwright selbst startet. Steht eine
    // fremde Instanz da, aendert der Wert an ihr nichts -- er darf die Pruefung
    // also nicht abschalten, sonst schaltet ausgerechnet "auf Nummer sicher
    // gehen" die Sicherung ab.
    it('bei PLAYWRIGHT_LLM_PROVIDER=fake, weil das an einer fremden Instanz nichts aendert', async () => {
      holen.mockResolvedValue(antwort({ llm_provider: 'fake' }));
      await expect(
        modellanbieterPruefen({
          PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080',
          PLAYWRIGHT_LLM_PROVIDER: 'fake',
        }),
      ).resolves.toBeUndefined();
      expect(holen).toHaveBeenCalledTimes(1);
      expect(holen).toHaveBeenCalledWith('http://127.0.0.1:8080/api/config');
    });

    it('bei FAKE in Grossbuchstaben', async () => {
      holen.mockResolvedValue(antwort({ llm_provider: 'fake' }));
      await modellanbieterPruefen({
        PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080',
        PLAYWRIGHT_LLM_PROVIDER: 'FAKE',
      });
      expect(holen).toHaveBeenCalledTimes(1);
    });

    // F-24: Ein Wert aus lauter Leerzeichen ist truthy, nach `trim()` aber leer
    // und damit ungleich `fake`. Wird erst im Vergleich normalisiert statt
    // davor, kehrt die Funktion hier zurueck und prueft nie.
    it('bei einem Wert aus lauter Leerzeichen -- der einmal an der Sperre vorbeikam', async () => {
      holen.mockResolvedValue(antwort({ llm_provider: 'fake' }));
      await modellanbieterPruefen({
        PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080',
        PLAYWRIGHT_LLM_PROVIDER: '   ',
      });
      expect(holen).toHaveBeenCalledTimes(1);
    });

    it('und haengt genau ein /api/config an, auch bei Schraegstrich am Ende', async () => {
      holen.mockResolvedValue(antwort({ llm_provider: 'fake' }));
      await modellanbieterPruefen({ PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080/' });
      expect(holen).toHaveBeenCalledWith('http://127.0.0.1:8080/api/config');
    });
  });

  describe('bricht ab', () => {
    it('wenn die Instanz mit einem anderen Anbieter laeuft, und nennt ihn', async () => {
      holen.mockResolvedValue(antwort({ llm_provider: 'openai' }));
      await expect(
        modellanbieterPruefen({ PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080' }),
      ).rejects.toThrow(/LLM_PROVIDER=openai/);
    });

    it('auch wenn die Antwort gar kein llm_provider enthaelt', async () => {
      // Nicht `fake` heisst nicht `openai`: Eine Instanz, die das Feld nicht
      // kennt, ist unbekannt und damit kein Freibrief.
      holen.mockResolvedValue(antwort({}));
      await expect(
        modellanbieterPruefen({ PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080' }),
      ).rejects.toThrow(/LLM_PROVIDER=undefined/);
    });

    it('wenn die Instanz nicht erreichbar ist, und nennt Adresse, Ziel und Ursache', async () => {
      holen.mockRejectedValue(new Error('ECONNREFUSED'));
      // Derselbe Lauf wird dreimal befragt, nicht dreimal gestartet: Ein
      // abgelehntes Promise bleibt abgelehnt, und die Funktion soll genau
      // einmal gerufen worden sein.
      const lauf = modellanbieterPruefen({ PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080' });
      await expect(lauf).rejects.toThrow(/Die Anwendung unter http:\/\/127\.0\.0\.1:8080/);
      await expect(lauf).rejects.toThrow(/http:\/\/127\.0\.0\.1:8080\/api\/config/);
      await expect(lauf).rejects.toThrow(/ECONNREFUSED/);
      expect(holen).toHaveBeenCalledTimes(1);
    });

    it('wenn die Instanz mit einem Fehlerstatus antwortet, und nennt den Status', async () => {
      // Ein 404 auf /api/config heisst: Da laeuft etwas, aber nicht diese
      // Anwendung. Der Anbieter ist damit unbekannt -- also abbrechen, nicht
      // durchwinken.
      holen.mockResolvedValue(antwort(null, 404));
      await expect(
        modellanbieterPruefen({ PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080' }),
      ).rejects.toThrow(/404/);
    });
  });

  it('laesst durch, wenn die Instanz fake meldet', async () => {
    holen.mockResolvedValue(antwort({ llm_provider: 'fake' }));
    await expect(
      modellanbieterPruefen({ PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:8080' }),
    ).resolves.toBeUndefined();
  });
});
