import { describe, expect, it } from 'vitest';

import { ApiError, fehlerAusAntwort } from './fehler';

/**
 * Durch `fehlerAusAntwort` laeuft jeder abgewiesene API-Fall.
 *
 * Geprueft wird deshalb nicht nur der Normalfall, sondern jede Form, in der das
 * Backend oder ein Proxy antworten kann -- einschliesslich der Antwort ohne
 * JSON-Koerper, denn die kommt vom Proxy und nicht von der Anwendung.
 */

/** Eine Antwort mit JSON-Koerper, wie `fetch` sie liefern wuerde. */
function antwort(status: number, koerper: unknown): Response {
  return new Response(JSON.stringify(koerper), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Eine Antwort ohne JSON -- etwa eine Fehlerseite des Proxys. */
function antwortOhneJson(status: number, text = '<html>502 Bad Gateway</html>'): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/html' } });
}

describe('fehlerAusAntwort', () => {
  it('nimmt Code und Meldung aus einem verschachtelten detail-Objekt', async () => {
    const fehler = await fehlerAusAntwort(
      antwort(413, { detail: { code: 'file_too_large', message: 'Die Datei ist zu gross.' } }),
    );

    expect(fehler).toBeInstanceOf(ApiError);
    expect(fehler.status).toBe(413);
    expect(fehler.code).toBe('file_too_large');
    expect(fehler.message).toBe('Die Datei ist zu gross.');
    expect(fehler.name).toBe('ApiError');
  });

  it('nimmt Code und Meldung auch aus einem flachen Koerper', async () => {
    const fehler = await fehlerAusAntwort(
      antwort(404, { code: 'not_found', message: 'Unbekannter Endpunkt.' }),
    );

    expect(fehler.status).toBe(404);
    expect(fehler.code).toBe('not_found');
    expect(fehler.message).toBe('Unbekannter Endpunkt.');
  });

  // FastAPI antwortet bei einem blossen `HTTPException(status, "text")` mit
  // detail als Zeichenkette. Dann gibt es eine Meldung, aber keinen Code.
  it('uebernimmt detail als Zeichenkette als Meldung, ohne einen Code zu erfinden', async () => {
    const fehler = await fehlerAusAntwort(antwort(422, { detail: 'Feld fehlt.' }));

    expect(fehler.message).toBe('Feld fehlt.');
    expect(fehler.code).toBe('unknown');
  });

  it('faellt bei einer Antwort ohne JSON auf den Standardtext zurueck', async () => {
    const fehler = await fehlerAusAntwort(antwortOhneJson(502));

    expect(fehler.status).toBe(502);
    expect(fehler.code).toBe('unknown');
    expect(fehler.message).toBe('Unerwarteter Fehler. Bitte später erneut versuchen.');
    // Der HTML-Text darf nicht in der Oberflaeche landen.
    expect(fehler.message).not.toContain('<html>');
  });

  it('erfindet bei einem JSON-Koerper ohne Code und Meldung nichts', async () => {
    const fehler = await fehlerAusAntwort(antwort(500, { irgendwas: true }));

    expect(fehler.code).toBe('unknown');
    expect(fehler.message).toBe('Unerwarteter Fehler. Bitte später erneut versuchen.');
  });

  /**
   * 503 ist der Fall aus F-11: Ein nicht erreichbarer Schluesselendpunkt ist
   * kein 401. Das Token ist in Ordnung, nur ungeprueft -- ein 401 wuerde den
   * Nutzer abmelden. Die Oberflaeche muss hier also etwas anderes sagen als
   * "unerwarteter Fehler", und zwar unabhaengig davon, was im Koerper steht.
   */
  describe('bei Status 503', () => {
    const satz = 'Der Dienst ist gerade nicht erreichbar. Bitte später erneut versuchen.';

    it('setzt die eigene Meldung', async () => {
      const fehler = await fehlerAusAntwort(antwort(503, { code: 'unavailable' }));

      expect(fehler.message).toBe(satz);
    });

    // Nach oben abgegrenzt: Es genuegt nicht, dass die Meldung irgendwo
    // gesetzt wird -- sie muss die aus dem Koerper auch ueberschreiben.
    it('ueberschreibt eine Meldung aus dem Koerper', async () => {
      const fehler = await fehlerAusAntwort(
        antwort(503, { detail: { code: 'keys_unavailable', message: 'Schluessel fehlt.' } }),
      );

      expect(fehler.message).toBe(satz);
      expect(fehler.message).not.toBe('Schluessel fehlt.');
    });

    it('behaelt den fachlichen Code, obwohl die Meldung ersetzt wird', async () => {
      const fehler = await fehlerAusAntwort(antwort(503, { detail: { code: 'keys_unavailable' } }));

      expect(fehler.code).toBe('keys_unavailable');
      expect(fehler.status).toBe(503);
    });

    it('greift auch ohne JSON-Koerper', async () => {
      const fehler = await fehlerAusAntwort(antwortOhneJson(503));

      expect(fehler.message).toBe(satz);
    });
  });

  // Gegenprobe zur 503-Sonderbehandlung: Ein benachbarter Status darf sie
  // nicht ausloesen. Ohne diesen Fall waere auch eine Bedingung wie
  // `status >= 500` gruen.
  it('behandelt 500 und 502 nicht wie 503', async () => {
    for (const status of [500, 502, 504]) {
      const fehler = await fehlerAusAntwort(
        antwort(status, { code: 'serverfehler', message: 'Etwas ging schief.' }),
      );

      expect(fehler.message).toBe('Etwas ging schief.');
    }
  });
});

describe('ApiError', () => {
  it('ist ein Error und traegt Status und Code', () => {
    const fehler = new ApiError(401, 'not_authenticated', 'Nicht angemeldet.');

    expect(fehler).toBeInstanceOf(Error);
    expect(fehler.status).toBe(401);
    expect(fehler.code).toBe('not_authenticated');
    expect(fehler.message).toBe('Nicht angemeldet.');
  });
});
