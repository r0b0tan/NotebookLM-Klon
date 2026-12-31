import { ApiError, istBackendWeg } from './fehler';

/**
 * Der Upload einer Datei - als XMLHttpRequest, nicht als `fetch`.
 *
 * Die einzige Ausnahme von `fetch` in dieser Anwendung, und sie hat genau
 * einen Grund: `fetch` meldet keinen Sendefortschritt. Die Antwort liesse sich
 * als Strom lesen, die Anfrage nicht - ein hochgeladenes PDF kaeme als
 * Fortschrittsbalken an, der bei null steht und dann fertig ist. Bei 24 MB
 * ueber eine Haushaltsleitung sind das zwei Minuten ohne jedes Lebenszeichen.
 *
 * Gekapselt, damit diese Ausnahme eine Ausnahme bleibt: Niemand sonst sieht
 * ein XHR, und der Rest der Anwendung spricht weiter mit `Api`.
 */

/** Wie weit der Upload ist. `gesamt` ist 0, solange die Groesse unbekannt ist. */
export interface Sendestand {
  readonly fertig: number;
  readonly gesamt: number;
}

/** Ein laufender Upload: das Ergebnis und der Griff zum Abbrechen. */
export interface LaufenderUpload<T> {
  readonly ergebnis: Promise<T>;
  abbrechen(): void;
}

/** Wird geworfen, wenn der Nutzer selbst abgebrochen hat.
 *
 * Ein eigener Typ und kein `ApiError`: Ein Abbruch ist kein Fehler, den man
 * dem Nutzer melden muesste - er weiss ja, dass er abgebrochen hat. Die
 * Oberflaeche nimmt die Zeile dann aus der Liste, statt sie rot zu faerben.
 */
export class UploadAbgebrochen extends Error {
  constructor() {
    super('Upload abgebrochen');
    this.name = 'UploadAbgebrochen';
  }
}

/** Standardtext, wenn die Antwort keinen eigenen mitbringt. */
const UNBEKANNT = 'Unerwarteter Fehler. Bitte später erneut versuchen.';

/** Dieselbe Auswertung wie `fehlerAusAntwort`, nur auf einem Rohtext.
 *
 * Ein XHR liefert keinen `Response`, deshalb laesst sich jene Funktion nicht
 * wiederverwenden. Die Form der Fehlerantwort steht aber nur einmal fest -
 * weicht sie hier ab, meldet derselbe Fall je nach Weg einen anderen Code.
 */
function fehlerAusText(status: number, rohtext: string): ApiError {
  let code = 'unknown';
  let message = UNBEKANNT;
  try {
    const body = JSON.parse(rohtext) as {
      detail?: { code?: string; message?: string } | string;
      code?: string;
      message?: string;
    };
    const detail = typeof body.detail === 'object' && body.detail ? body.detail : body;
    code = detail.code ?? code;
    message = detail.message ?? (typeof body.detail === 'string' ? body.detail : message);
  } catch {
    // Antwort ohne JSON-Koerper - etwa ein Proxy-Fehler. Derselbe Fall wie in
    // `fehlerAusAntwort`: Der Status traegt dann die Information.
  }
  return new ApiError(status, code, message);
}

export interface UploadAuftrag {
  readonly url: string;
  readonly datei: File;
  /**
   * Das Zugriffstoken - als Versprechen, weil es erneuert werden kann und
   * deshalb nicht sofort vorliegt.
   *
   * Gewartet wird darauf erst innerhalb des Uploads. Den Griff zum Abbrechen
   * gibt es trotzdem sofort: Sonst waere die Datei in genau dem Moment nicht
   * zu stoppen, in dem der Nutzer merkt, dass er die falsche gewaehlt hat.
   */
  readonly token: Promise<string | null>;
  /** Wird bei jedem Fortschrittsereignis gerufen, auch bei 0 von n. */
  readonly fortschritt?: (stand: Sendestand) => void;
}

/**
 * Laedt eine Datei hoch und meldet den Sendefortschritt.
 *
 * Die Zusagen sind dieselben wie bei `Api.anfrage`: Eine Fehlerantwort wird zu
 * einem `ApiError` mit fachlichem Code, ein Netzfehler zu einem `ApiError` mit
 * Status 0. Nur der Abbruch faellt heraus - er ist kein Fehler, sondern eine
 * Entscheidung des Nutzers.
 */
export function dateiSenden<T>(auftrag: UploadAuftrag): LaufenderUpload<T> {
  const xhr = new XMLHttpRequest();
  let abgebrochen = false;

  function senden(token: string | null): Promise<T> {
    return new Promise<T>((aufloesen, ablehnen) => {
      xhr.open('POST', auftrag.url);
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      // Content-Type bewusst nicht gesetzt: Bei FormData setzt ihn der Browser
      // selbst, einschliesslich der Grenzmarke zwischen den Teilen. Von Hand
      // gesetzt fehlt die Marke, und das Backend findet kein Feld `file`.

      xhr.upload.addEventListener('progress', (ereignis) => {
        auftrag.fortschritt?.({
          fertig: ereignis.loaded,
          // `lengthComputable` ist bei einer Datei praktisch immer wahr; die
          // Null steht fuer den Fall, dass es sie nicht ist. Die Oberflaeche
          // zeigt dann keinen Prozentwert, sondern einen unbestimmten Balken.
          gesamt: ereignis.lengthComputable ? ereignis.total : 0,
        });
      });

      // `error` deckt den Netzfehler ab, `timeout` den Zeitablauf. Beide sind
      // dasselbe wie ein geworfenes `fetch`: Es kam keine Antwort zustande.
      const netzfehler = () =>
        ablehnen(new ApiError(0, 'network_error', 'Verbindung zum Server nicht möglich.'));

      xhr.addEventListener('load', () => {
        if (istBackendWeg(xhr.status, xhr.getResponseHeader('Content-Type'))) {
          netzfehler();
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            aufloesen(JSON.parse(xhr.responseText) as T);
          } catch {
            ablehnen(new ApiError(xhr.status, 'unknown', UNBEKANNT));
          }
          return;
        }
        ablehnen(fehlerAusText(xhr.status, xhr.responseText));
      });

      xhr.addEventListener('error', netzfehler);
      xhr.addEventListener('timeout', netzfehler);
      xhr.addEventListener('abort', () => ablehnen(new UploadAbgebrochen()));

      const formular = new FormData();
      formular.append('file', auftrag.datei, auftrag.datei.name);
      xhr.send(formular);
    });
  }

  async function starten(): Promise<T> {
    const token = await auftrag.token;
    // Abgebrochen, waehrend das Token kam: Dann wurde noch nichts gesendet,
    // und `abort()` auf einem ungeoeffneten XHR loest kein Ereignis aus - der
    // Abbruch muss also hier gemeldet werden, sonst bliebe das Versprechen
    // fuer immer offen.
    if (abgebrochen) {
      throw new UploadAbgebrochen();
    }
    return senden(token);
  }

  return {
    ergebnis: starten(),
    abbrechen: () => {
      // Zweimal abbrechen soll nichts tun: Nach dem ersten Mal ist die
      // Anfrage weg, und `abort()` auf einem fertigen XHR loest kein Ereignis
      // mehr aus - die Zusage waere also still gebrochen.
      if (!abgebrochen) {
        abgebrochen = true;
        xhr.abort();
      }
    },
  };
}
