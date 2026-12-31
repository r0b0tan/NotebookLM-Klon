import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from './fehler';
import { UploadAbgebrochen, dateiSenden } from './hochladen';

/**
 * Der Upload als XMLHttpRequest.
 *
 * Zwei dieser Zusicherungen standen bis Paket 3 in `api.spec.ts` und galten
 * dem `fetch`-Weg: dass bei `FormData` kein Content-Type von Hand gesetzt wird
 * und dass die Datei unter dem Feld `file` mit ihrem Namen liegt. Sie sind
 * mitgewandert, weil der Upload es getan hat -- `fetch` meldet keinen
 * Sendefortschritt. Der Gegenstand ist derselbe geblieben.
 *
 * Dazu kommt, was es vorher nicht gab: Fortschritt, Abbruch und die Frage, ob
 * ein Netzfehler von einer Fehlerantwort unterschieden wird.
 */

/** Ein XHR-Doppel, das festhaelt, was gesendet wurde. */
class XhrDoppel {
  static letzter: XhrDoppel | null = null;

  readonly upload = new EventTarget();
  readonly kopfzeilen = new Map<string, string>();
  methode: string | null = null;
  ziel: string | null = null;
  koerper: unknown = null;
  abgebrochen = false;
  geoeffnet = false;
  gesendet = false;

  status = 200;
  responseText = '{}';
  inhaltstyp: string | null = 'application/json';

  private readonly horcher = new Map<string, Set<() => void>>();

  constructor() {
    XhrDoppel.letzter = this;
  }

  open(methode: string, ziel: string): void {
    this.methode = methode;
    this.ziel = ziel;
    this.geoeffnet = true;
  }

  setRequestHeader(name: string, wert: string): void {
    this.kopfzeilen.set(name.toLowerCase(), wert);
  }

  getResponseHeader(name: string): string | null {
    return name.toLowerCase() === 'content-type' ? this.inhaltstyp : null;
  }

  send(koerper: unknown): void {
    this.koerper = koerper;
    this.gesendet = true;
  }

  abort(): void {
    this.abgebrochen = true;
    this.ausloesen('abort');
  }

  addEventListener(art: string, hoerer: () => void): void {
    const menge = this.horcher.get(art) ?? new Set();
    menge.add(hoerer);
    this.horcher.set(art, menge);
  }

  /** Loest ein Ereignis aus, als kaeme es vom Browser. */
  ausloesen(art: string): void {
    for (const hoerer of this.horcher.get(art) ?? []) {
      hoerer();
    }
  }

  /** Meldet Sendefortschritt, wie es `xhr.upload` tut. */
  fortschritt(loaded: number, total: number, lengthComputable = true): void {
    const ereignis = new Event('progress') as Event & {
      loaded: number;
      total: number;
      lengthComputable: boolean;
    };
    Object.assign(ereignis, { loaded, total, lengthComputable });
    this.upload.dispatchEvent(ereignis);
  }
}

const echtesXhr = globalThis.XMLHttpRequest;

function datei(name = 'akte.pdf'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'application/pdf' });
}

/** Mikrotasks abarbeiten lassen: `dateiSenden` wartet erst auf das Token. */
async function gleich(): Promise<void> {
  await new Promise((fertig) => setTimeout(fertig, 0));
}

describe('dateiSenden', () => {
  beforeEach(() => {
    XhrDoppel.letzter = null;
    globalThis.XMLHttpRequest = XhrDoppel as unknown as typeof XMLHttpRequest;
  });

  afterEach(() => {
    globalThis.XMLHttpRequest = echtesXhr;
  });

  /**
   * Der leiseste Fehler in diesem Bereich. Bei `FormData` setzt der Browser den
   * Content-Type selbst -- einschliesslich der `boundary`, die den
   * Multipart-Koerper ueberhaupt erst zerlegbar macht. Wer ihn hier von Hand
   * setzt, loescht die Boundary, und jeder Upload scheitert serverseitig, ohne
   * dass im Browser etwas auffaellt.
   */
  it('setzt bei FormData keinen Content-Type', async () => {
    const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve('tok') });
    await gleich();

    expect(XhrDoppel.letzter!.kopfzeilen.has('content-type')).toBe(false);
    expect(XhrDoppel.letzter!.koerper).toBeInstanceOf(FormData);

    XhrDoppel.letzter!.ausloesen('load');
    await lauf.ergebnis;
  });

  it('legt die Datei unter dem Feld file mit ihrem Namen ab', async () => {
    const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve('tok') });
    await gleich();

    const formular = XhrDoppel.letzter!.koerper as FormData;
    expect((formular.get('file') as File).name).toBe('akte.pdf');

    XhrDoppel.letzter!.ausloesen('load');
    await lauf.ergebnis;
  });

  it('schickt das Zugriffstoken mit', async () => {
    const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve('tok-7') });
    await gleich();

    expect(XhrDoppel.letzter!.kopfzeilen.get('authorization')).toBe('Bearer tok-7');

    XhrDoppel.letzter!.ausloesen('load');
    await lauf.ergebnis;
  });

  it('meldet den Sendefortschritt', async () => {
    const staende: { fertig: number; gesamt: number }[] = [];
    const lauf = dateiSenden({
      url: '/api/x',
      datei: datei(),
      token: Promise.resolve(null),
      fortschritt: (stand) => staende.push({ ...stand }),
    });
    await gleich();

    XhrDoppel.letzter!.fortschritt(500, 1000);
    XhrDoppel.letzter!.fortschritt(1000, 1000);

    expect(staende).toEqual([
      { fertig: 500, gesamt: 1000 },
      { fertig: 1000, gesamt: 1000 },
    ]);

    XhrDoppel.letzter!.ausloesen('load');
    await lauf.ergebnis;
  });

  it('meldet keine Gesamtzahl, wenn der Browser keine kennt', async () => {
    // Dann gibt es keinen Prozentwert, und die Oberflaeche zeigt einen
    // unbestimmten Balken statt einer erfundenen Zahl.
    const staende: { gesamt: number }[] = [];
    const lauf = dateiSenden({
      url: '/api/x',
      datei: datei(),
      token: Promise.resolve(null),
      fortschritt: (stand) => staende.push({ gesamt: stand.gesamt }),
    });
    await gleich();

    XhrDoppel.letzter!.fortschritt(500, 1000, false);

    expect(staende).toEqual([{ gesamt: 0 }]);

    XhrDoppel.letzter!.ausloesen('load');
    await lauf.ergebnis;
  });

  it('gibt den geparsten Koerper zurueck', async () => {
    const lauf = dateiSenden<{ id: string }>({
      url: '/api/x',
      datei: datei(),
      token: Promise.resolve(null),
    });
    await gleich();

    XhrDoppel.letzter!.responseText = JSON.stringify({ id: 's-1' });
    XhrDoppel.letzter!.status = 201;
    XhrDoppel.letzter!.ausloesen('load');

    await expect(lauf.ergebnis).resolves.toEqual({ id: 's-1' });
  });

  it('macht aus einer Fehlerantwort einen ApiError mit fachlichem Code', async () => {
    const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve(null) });
    await gleich();

    XhrDoppel.letzter!.status = 409;
    XhrDoppel.letzter!.responseText = JSON.stringify({
      detail: { code: 'duplicate_source', message: 'Liegt schon vor: akte.pdf' },
    });
    XhrDoppel.letzter!.ausloesen('load');

    await expect(lauf.ergebnis).rejects.toMatchObject({
      status: 409,
      code: 'duplicate_source',
      message: 'Liegt schon vor: akte.pdf',
    });
  });

  it('unterscheidet den Netzfehler von einer Fehlerantwort', async () => {
    // Status 0 ist das Zeichen fuer "es kam keine Antwort zustande" -- daran
    // haengt das Verbindungsbanner. Ein 500 darf es nicht ausloesen.
    const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve(null) });
    await gleich();

    XhrDoppel.letzter!.ausloesen('error');

    await expect(lauf.ergebnis).rejects.toBeInstanceOf(ApiError);
    await expect(lauf.ergebnis).rejects.toMatchObject({ status: 0, code: 'network_error' });
  });

  it('haelt die Antwort eines Proxys fuer einen Netzfehler', async () => {
    // Ist das Backend weg, antwortet der Proxy an seiner Stelle (F-59).
    const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve(null) });
    await gleich();

    XhrDoppel.letzter!.status = 502;
    XhrDoppel.letzter!.inhaltstyp = 'text/plain';
    XhrDoppel.letzter!.responseText = '';
    XhrDoppel.letzter!.ausloesen('load');

    await expect(lauf.ergebnis).rejects.toMatchObject({
      status: 0,
      code: 'network_error',
      message: 'Verbindung zum Server nicht möglich.',
    });
  });

  it('laesst einen 502 des Backends stehen', async () => {
    // So meldet das Backend, dass es die Datei nicht ablegen konnte.
    const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve(null) });
    await gleich();

    XhrDoppel.letzter!.status = 502;
    XhrDoppel.letzter!.responseText = JSON.stringify({
      detail: { code: 'upload_failed', message: 'Die Datei konnte nicht gespeichert werden.' },
    });
    XhrDoppel.letzter!.ausloesen('load');

    await expect(lauf.ergebnis).rejects.toMatchObject({
      status: 502,
      code: 'upload_failed',
      message: 'Die Datei konnte nicht gespeichert werden.',
    });
  });

  describe('abbrechen', () => {
    it('bricht die laufende Sendung ab und meldet es als eigenen Fall', async () => {
      const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve(null) });
      await gleich();

      lauf.abbrechen();

      expect(XhrDoppel.letzter!.abgebrochen).toBe(true);
      await expect(lauf.ergebnis).rejects.toBeInstanceOf(UploadAbgebrochen);
    });

    it('bricht auch ab, bevor das Token da ist -- und sendet dann gar nicht', async () => {
      // Der Moment, in dem der Nutzer merkt, dass er die falsche Datei gewaehlt
      // hat. Ohne diese Zusicherung bliebe das Versprechen fuer immer offen:
      // `abort()` auf einem ungeoeffneten XHR loest kein Ereignis aus.
      let tokenGeben: (wert: string | null) => void = () => undefined;
      const token = new Promise<string | null>((aufloesen) => {
        tokenGeben = aufloesen;
      });
      const lauf = dateiSenden({ url: '/api/x', datei: datei(), token });

      lauf.abbrechen();
      tokenGeben('tok');

      await expect(lauf.ergebnis).rejects.toBeInstanceOf(UploadAbgebrochen);
      // Das XHR-Objekt entsteht sofort -- geoeffnet und gesendet wird es aber
      // nie. Die Datei geht also nicht doch noch auf die Reise.
      expect(XhrDoppel.letzter!.geoeffnet).toBe(false);
      expect(XhrDoppel.letzter!.gesendet).toBe(false);
    });

    it('bleibt beim zweiten Mal folgenlos', async () => {
      const lauf = dateiSenden({ url: '/api/x', datei: datei(), token: Promise.resolve(null) });
      await gleich();
      const abort = vi.spyOn(XhrDoppel.letzter!, 'abort');

      lauf.abbrechen();
      lauf.abbrechen();

      expect(abort).toHaveBeenCalledTimes(1);
      await expect(lauf.ergebnis).rejects.toBeInstanceOf(UploadAbgebrochen);
    });
  });
});
