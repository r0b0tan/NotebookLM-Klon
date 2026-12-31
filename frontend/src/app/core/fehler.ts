/** Fehler aus der API, mit fachlichem Code.
 *
 * Das Backend liefert zu jedem abgewiesenen Fall einen stabilen Code und einen
 * deutschen Satz. Die Oberflaeche zeigt den Satz und entscheidet anhand des
 * Codes, ob etwas anderes zu tun ist - sie formuliert die Meldung nicht selbst
 * neu. Sonst gaebe es zwei Orte, an denen derselbe Fall erklaert wird.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Ob diesen Fehler schon das Verbindungsbanner traegt.
 *
 * `api.ts` baut bei einem Netzwerkfehler den Text des Verbindungsbanners
 * woertlich in die Ausnahme. Wer ihn danach in ein Seitenbanner schreibt,
 * zeigt denselben Satz zweimal untereinander -- einmal vom Rahmen, einmal von
 * der Seite. Das Verbindungsbanner ist dabei das bessere der beiden: Es steht
 * ueber dem Seitenwechsel und verschwindet erst nach einem geglueckten Aufruf.
 *
 * Eine Seite ergaenzt deshalb nur noch, was das Banner **nicht** sagt --
 * naemlich, welche ihrer Aufgaben liegengeblieben ist.
 */
export function istVerbindungsfehler(fehler: unknown): boolean {
  return fehler instanceof ApiError && fehler.code === 'network_error';
}

/**
 * Ob es das Angefragte nicht gibt.
 *
 * Fremdes meldet das Backend genauso wie Geloeschtes, damit niemand erfaehrt,
 * was anderen gehoert. Die Oberflaeche darf deshalb nicht behaupten, etwas sei
 * geloescht worden.
 */
export function istNichtGefunden(fehler: unknown): boolean {
  return fehler instanceof ApiError && fehler.code === 'not_found';
}

/**
 * Ob diese Antwort vom Proxy stammt, weil das Backend weg ist.
 *
 * Vor dem Backend sitzt der Proxy des Dev-Servers oder nginx. Antwortet das
 * Backend nicht, tun sie es -- mit 502 oder 503, aber nie mit JSON. Das Backend
 * meldet dieselben Status auch selbst, etwa wenn das Modell ausfaellt, dann
 * aber immer als JSON (F-59).
 *
 * 504 gehoert nicht dazu: Da war das Backend erreichbar, nur zu langsam, und
 * die Anfrage kann trotzdem verarbeitet worden sein.
 */
export function istBackendWeg(status: number, inhaltstyp: string | null): boolean {
  return (status === 502 || status === 503) && !inhaltstyp?.includes('json');
}

const UNBEKANNT = 'Unerwarteter Fehler. Bitte später erneut versuchen.';

export async function fehlerAusAntwort(response: Response): Promise<ApiError> {
  let code = 'unknown';
  let message = UNBEKANNT;
  try {
    const body = (await response.json()) as {
      detail?: { code?: string; message?: string } | string;
      code?: string;
      message?: string;
    };
    const detail = typeof body.detail === 'object' && body.detail ? body.detail : body;
    code = detail.code ?? code;
    message = detail.message ?? (typeof body.detail === 'string' ? body.detail : message);
  } catch {
    // Antwort ohne JSON-Koerper - etwa ein Proxy-Fehler. Der Standardtext
    // bleibt stehen; der Status trägt die eigentliche Information.
  }
  if (response.status === 503) {
    message = 'Der Dienst ist gerade nicht erreichbar. Bitte später erneut versuchen.';
  }
  return new ApiError(response.status, code, message);
}
