/** Die Datenformen, die die API liefert.
 *
 * Bewusst in snake_case belassen, genau wie das Backend sie schickt. Eine
 * Umbenennungsschicht waere eine weitere Stelle, an der Feldnamen auseinander
 * laufen koennen - und die Markierungsdaten vertragen keinen stillen
 * Namensfehler.
 */

export type SourceStatus = 'pending' | 'processing' | 'ready' | 'failed';

/** Arbeitsschritt beim Einlesen. Die Namen sind fachlich und werden in der
 *  Oberflaeche uebersetzt -- sie stehen nie so im Text. */
export type SourcePhase = 'lesen' | 'einbetten' | 'speichern';

export interface Notebook {
  readonly id: string;
  readonly title: string;
  readonly created_at: string;
  readonly updated_at: string;
}

/** Eine Quelle, soweit die Uebersichtskarte sie braucht. */
export interface SourcePreview {
  readonly filename: string;
  readonly status: SourceStatus;
}

/**
 * Ein Notizbuch in der Liste -- mit den Angaben, die nur die Uebersicht
 * braucht.
 *
 * Eigener Typ statt zusaetzlicher Felder an `Notebook`: `GET /notebooks/{id}`
 * liefert sie nicht, und ein Feld, das mal da ist und mal nicht, wird
 * irgendwann an der falschen Stelle gelesen.
 *
 * `source_preview` ist **gekuerzt** -- hoechstens so viele Eintraege, wie die
 * Karte Farben kennt. Fuer die Zahl der PDFs gilt `source_count`, nie
 * `source_preview.length`.
 */
export interface NotebookListItem extends Notebook {
  readonly source_count: number;
  readonly source_preview: readonly SourcePreview[];
  /** Wann zuletzt gefragt wurde; `null`, solange niemand gefragt hat. */
  readonly last_question_at: string | null;
}

export interface Source {
  readonly id: string;
  readonly notebook_id: string;
  readonly filename: string;
  readonly status: SourceStatus;
  readonly error_code: string | null;
  readonly page_count: number | null;
  readonly byte_size: number | null;
  /**
   * Fortschritt der laufenden Phase.
   *
   * Alle drei sind null, sobald die Quelle einen Endstatus hat.
   * `phase_gesamt` ist zusaetzlich null, solange die Zahl nicht feststeht --
   * dann gibt es keinen Nenner und damit keinen Balken, nur die Beschriftung.
   */
  readonly phase: SourcePhase | null;
  readonly phase_fertig: number | null;
  readonly phase_gesamt: number | null;
  readonly created_at: string;
}

export interface ApiRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Ein geprueftes Zitat. Seite und Rechtecke kommen aus der Datenbank. */
export interface ApiCitation {
  readonly marker: number;
  readonly source_id: string;
  readonly filename: string;
  readonly page_number: number;
  readonly rects: readonly ApiRect[];
  readonly quote: string | null;
}

export interface Message {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly created_at: string;
  readonly citations: readonly ApiCitation[];
}

export interface Answer {
  readonly message_id: string | null;
  readonly text: string;
  readonly citations: readonly ApiCitation[];
  /** Gesetzt, wenn keine belegte Antwort zustande kam. */
  readonly code: string | null;
}

export interface SignedUrl {
  readonly url: string;
  readonly expires_in: number;
}

export interface PublicConfig {
  readonly supabase_url: string;
  readonly supabase_anon_key: string;
  /**
   * `openai` oder `fake`. Die Anwendung wertet das nicht aus -- es steht hier,
   * damit ein Browserlauf gegen eine schon laufende Instanz pruefen kann, ob
   * er gerade das kostenpflichtige Modell befragt. Siehe `e2e/global-setup.ts`.
   */
  readonly llm_provider: string;
  /**
   * Obergrenzen des Uploads, wie das Backend sie nennt.
   *
   * Gefragt und nicht gewusst: Stuenden die Zahlen zusaetzlich im Bundle,
   * waeren es zwei Wahrheiten, von denen eine veraltet, ohne dass es
   * auffaellt -- derselbe Fall wie der QA-Katalog in F-38.
   */
  readonly max_upload_bytes: number;
  readonly max_pages_per_pdf: number;
}
