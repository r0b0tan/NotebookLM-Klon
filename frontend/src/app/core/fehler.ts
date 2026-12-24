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
