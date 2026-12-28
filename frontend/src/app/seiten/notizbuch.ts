import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Api } from '../core/api';
import { Hinweise } from '../core/hinweise';
import type { ApiCitation, Message, Notebook, Source } from '../core/api-model';
import type { Citation } from '../pdf/citation';
import { PdfViewer } from '../pdf/pdf-viewer';

/** Ein Stück Antworttext: entweder Fließtext oder eine anklickbare Belegziffer. */
interface Teil {
  readonly text: string;
  readonly beleg: ApiCitation | null;
}

interface Wortmeldung {
  readonly id: string;
  readonly rolle: 'user' | 'assistant';
  readonly teile: readonly Teil[];
  readonly belege: readonly ApiCitation[];
}

/** Zustandstexte der Quellen - dieselbe Sprache wie die Fehlermeldungen. */
const STATUS_TEXT: Record<string, string> = {
  pending: 'wartet',
  processing: 'wird verarbeitet …',
  ready: 'bereit',
  failed: 'fehlgeschlagen',
};

/** Was der Nutzer statt des Phasennamens liest.
 *
 * Die Namen aus dem Backend sind fachlich ('lesen'), nicht fuer Augen
 * bestimmt. Steht eine Phase hier nicht drin, faellt die Anzeige auf den
 * allgemeinen Statustext zurueck -- lieber "wird verarbeitet" als ein
 * technisches Wort aus der Datenbank.
 */
const PHASE_TEXT: Record<string, string> = {
  lesen: 'Text wird gelesen',
  einbetten: 'Textstellen werden eingebettet',
  speichern: 'Wird gespeichert',
};

/** Was die Zahlen am Balken zaehlen.
 *
 * Ohne Einheit stuende da "140 von 318" -- und in der naechsten Phase
 * "1280 von 2853", ohne dass erkennbar waere, dass jetzt etwas anderes
 * gezaehlt wird.
 */
const PHASE_EINHEIT: Record<string, string> = {
  lesen: 'Seiten',
  einbetten: 'Textstellen',
};

/**
 * Status, in denen ueberhaupt noch gearbeitet wird.
 *
 * Der Status entscheidet, ob ein Balken erscheint -- nicht die Frage, ob in
 * der Zeile noch Zahlen stehen. Nach einem harten Abbruch stehen dort naemlich
 * welche: Wird der Serverprozess waehrend des Einlesens erschlagen, etwa vom
 * OOM-Killer, laeuft kein `except` mehr, und `phase` samt Zaehlern bleibt so
 * stehen, wie es zuletzt geschrieben wurde. Das Backend raeumt das beim
 * naechsten Statusabruf mit weg (`ingestion_interrupted`), aber die
 * Oberflaeche darf sich darauf nicht verlassen -- sonst zeigt sie neben einer
 * gescheiterten Quelle einen Balken bei 60 Prozent.
 */
const IN_ARBEIT = new Set(['pending', 'processing']);

/** Fehler, an denen ein zweiter Versuch nichts aendert.
 *
 * Sie beschreiben eine Eigenschaft des Dokuments, keine Stoerung. Bei ihnen
 * waere "Erneut verarbeiten" ein Versprechen, das die Anwendung nicht halten
 * kann -- der Versuch endete zwangslaeufig mit demselben Code. Dieselbe Liste
 * steht im Backend als DAUERHAFTE_FEHLER und wird dort auch durchgesetzt;
 * hier geht es nur darum, den Knopf gar nicht erst anzubieten.
 */
const DAUERHAFT = new Set([
  'not_a_pdf',
  'file_too_large',
  'empty_file',
  'too_many_pages',
  'pdf_encrypted',
  'no_extractable_text',
]);

/** Was statt des Knopfes dasteht: ein naechster Schritt, kein Vorwurf. */
const AUSWEG: Record<string, string> = {
  not_a_pdf: 'Bitte eine PDF-Datei hochladen.',
  file_too_large: 'Bitte eine kleinere Datei hochladen.',
  empty_file: 'Bitte eine Datei mit Inhalt hochladen.',
  too_many_pages: 'Bitte ein kürzeres Dokument hochladen.',
  pdf_encrypted: 'Bitte ein PDF ohne Passwortschutz hochladen.',
  no_extractable_text: 'Bitte ein PDF mit auslesbarem Text hochladen.',
};

const FEHLER_TEXT: Record<string, string> = {
  not_a_pdf: 'Keine PDF-Datei.',
  file_too_large: 'Datei zu groß.',
  empty_file: 'Datei ist leer.',
  too_many_pages: 'Zu viele Seiten.',
  pdf_unreadable: 'Datei konnte nicht gelesen werden.',
  pdf_encrypted: 'PDF ist passwortgeschützt.',
  no_extractable_text: 'Kein auslesbarer Text — gescannte PDFs werden nicht unterstützt.',
  embedding_failed: 'Konnte nicht durchsuchbar gemacht werden.',
  ingestion_failed: 'Verarbeitung fehlgeschlagen.',
  ingestion_interrupted: 'Verarbeitung wurde unterbrochen.',
  embeddings_outdated: 'Mit einem anderen Modell eingelesen — bitte erneut verarbeiten.',
  upload_failed: 'Datei konnte nicht gespeichert werden.',
};

/** Wie lange eine Signed URL wiederverwendet wird.
 *
 * Deutlich unter SIGNED_URL_TTL_SECONDS (300) des Backends, damit eine URL
 * nicht mitten im Laden ablaeuft.
 */
const URL_GUELTIG_MS = 200_000;

/** Wie lange nach dem Hochladen auf das Ende der Verarbeitung gewartet wird. */
const POLL_MS = 1000;
/** So viele misslungene Abrufe hintereinander, bevor aufgegeben wird. */
const POLL_FEHLER_MAX = 3;

/**
 * So viele Abrufe ohne *jede* Veraenderung, bevor aufgegeben wird.
 *
 * Hier stand frueher eine feste Obergrenze von 90 Abrufen, also 90 Sekunden
 * ab dem Hochladen. Das war gleichbedeutend mit "Dokumente, die laenger als
 * anderthalb Minuten brauchen, gelten als haengengeblieben" -- und genau das
 * trifft auf grosse Dokumente zu: Fuer einen Geschaeftsbericht mit 318 Seiten
 * dauert allein das Extrahieren rund 50 Sekunden, das Einbetten kommt dazu.
 * Die Verarbeitung lief weiter, die Seite behauptete aber, sie dauere
 * ungewoehnlich lange.
 *
 * Seit es den Fortschritt gibt, laesst sich "langsam" von "steht" trennen.
 * Gezaehlt wird deshalb der Stillstand, nicht die verstrichene Zeit: Solange
 * sich Phase oder Zaehler bewegen, wird weiter gefragt.
 */
const POLL_STILLSTAND_MAX = 90;

/**
 * Harte Obergrenze, damit die Schleife unter keinen Umstaenden ewig laeuft --
 * etwa wenn ein Zaehler sich bewegt, aber nie ankommt. 15 Minuten.
 */
const POLL_MAX = 900;

/**
 * Ein Notizbuch: links die Unterhaltung, rechts das Dokument.
 *
 * Quellen und Fundstelle liegen in einem Bereich, weil beides dieselbe Frage
 * beantwortet - welches Dokument sehe ich gerade. Ist genau eine Quelle
 * bereit, wird sie beim Oeffnen von sich aus angezeigt; bei mehreren waehlt
 * der Nutzer, damit nicht ungefragt mehrere Dateien heruntergeladen werden.
 *
 * Der gesamte Zustand wird beim Betreten aus der API geladen - Notizbuch,
 * Quellen und Verlauf. Deshalb ueberlebt alles das Neuladen der Seite, ohne
 * dass hier etwas zwischengespeichert wird.
 */
@Component({
  selector: 'app-notizbuch',
  imports: [FormsModule, PdfViewer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notizbuch.html',
  styleUrl: './notizbuch.css',
})
export class Notizbuch {
  /** Kommt aus der Route (withComponentInputBinding). */
  readonly id = input.required<string>();

  private readonly api = inject(Api);
  private readonly hinweise = inject(Hinweise);

  protected readonly notebook = signal<Notebook | null>(null);
  protected readonly sources = signal<readonly Source[]>([]);
  protected readonly verlauf = signal<readonly Wortmeldung[]>([]);
  protected readonly laedt = signal(true);
  protected readonly fehler = signal<string | null>(null);
  protected readonly fragt = signal(false);
  protected readonly laedtHoch = signal(false);

  protected readonly pdfUrl = signal<string | null>(null);
  protected readonly citation = signal<Citation | null>(null);
  protected readonly aktiverBeleg = signal<string | null>(null);
  /** Quelle, deren Datei im Betrachter steht. */
  protected readonly aktiveQuelle = signal<string | null>(null);
  protected frage = '';

  private readonly verlaufsbereich = viewChild<ElementRef<HTMLElement>>('verlaufsbereich');

  protected readonly bereiteQuellen = computed(
    () => this.sources().filter((q) => q.status === 'ready').length,
  );
  protected readonly kannFragen = computed(() => this.bereiteQuellen() > 0 && !this.fragt());

  constructor() {
    // Effekt statt Konstruktor: Routen-Eingaben sind im Konstruktor noch nicht
    // gesetzt, `this.id()` liefert dort nichts. Der Effekt laeuft, sobald die
    // Eingabe steht - und erneut, wenn in ein anderes Notizbuch gewechselt
    // wird, ohne dass die Komponente dafuer neu erzeugt werden muss.
    effect(() => {
      const id = this.id();
      this.zuruecksetzen();
      void this.laden(id);
    });

    // Neue Wortmeldungen ans untere Ende scrollen. Ohne das steht nach einer
    // langen Antwort der Anfang des Verlaufs im Bild und die Antwort darunter
    // ausserhalb - in einem Bereich mit eigener Hoehe faellt das sofort auf.
    effect(() => {
      this.verlauf();
      this.fragt();
      const bereich = this.verlaufsbereich()?.nativeElement;
      if (bereich) {
        queueMicrotask(() => bereich.scrollTo({ top: bereich.scrollHeight }));
      }
    });
  }

  /** Alles verwerfen, was zum vorherigen Notizbuch gehoerte. */
  private zuruecksetzen(): void {
    this.notebook.set(null);
    this.sources.set([]);
    this.verlauf.set([]);
    this.pdfUrl.set(null);
    this.citation.set(null);
    this.aktiverBeleg.set(null);
    this.aktiveQuelle.set(null);
    this.fehler.set(null);
  }

  // --- Laden ---------------------------------------------------------------

  private async laden(id: string): Promise<void> {
    this.laedt.set(true);
    try {
      const [notebook, sources, messages] = await Promise.all([
        this.api.notebook(id),
        this.api.sources(id),
        this.api.messages(id),
      ]);
      this.notebook.set(notebook);
      this.sources.set(sources);
      this.verlauf.set(messages.map((m) => this.zuWortmeldung(m)));
      this.fehler.set(null);
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    } finally {
      this.laedt.set(false);
    }

    // Nach einem Neuladen laeuft das Einlesen im Backend weiter, die
    // Oberflaeche wusste davon aber nichts mehr: Das Abfragen haengte am
    // Upload-Vorgang, und den gab es in dieser Sitzung nicht. Die Quelle stand
    // dann dauerhaft auf "wird verarbeitet", bis jemand von sich aus noch
    // einmal neu lud.
    for (const quelle of this.sources()) {
      if (quelle.status === 'pending' || quelle.status === 'processing') {
        void this.verarbeitungAbwarten(quelle.id);
      }
    }

    this.automatischWaehlen();
  }

  /** Zeigt das Dokument ungefragt, solange die Wahl eindeutig ist.
   *
   * Bei genau einer bereiten Quelle gibt es nichts zu entscheiden - dann soll
   * man den Inhalt sehen, ohne erst klicken zu muessen. Bei mehreren wird
   * nicht geraten: Jede Datei, die hier automatisch aufginge, waere ein
   * vollstaendiger Download, den niemand verlangt hat.
   */
  private automatischWaehlen(): void {
    if (this.aktiveQuelle()) {
      return;
    }
    const bereit = this.sources().filter((q) => q.status === 'ready');
    if (bereit.length === 1) {
      void this.quelleWaehlen(bereit[0].id);
    }
  }

  /** Liest eine gescheiterte Quelle erneut ein.
   *
   * Die Datei liegt im Storage, ein erneuter Upload waere unnoetig - und bei
   * einem Prozessabbruch waere es unzumutbar, dem Nutzer die Schuld in Form
   * einer erneuten Dateiauswahl zu geben.
   */
  protected async erneutVerarbeiten(sourceId: string): Promise<void> {
    this.fehler.set(null);
    try {
      const quelle = await this.api.quelleErneutVerarbeiten(sourceId);
      this.sources.set(this.sources().map((q) => (q.id === sourceId ? quelle : q)));
      await this.verarbeitungAbwarten(sourceId);
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    }
  }

  private zuWortmeldung(nachricht: Message): Wortmeldung {
    return {
      id: nachricht.id,
      rolle: nachricht.role,
      teile: zerlegen(nachricht.content, nachricht.citations),
      belege: nachricht.citations,
    };
  }

  // --- Quellen -------------------------------------------------------------

  protected async hochladen(ereignis: Event): Promise<void> {
    const eingabe = ereignis.target as HTMLInputElement;
    const datei = eingabe.files?.[0];
    if (!datei) {
      return;
    }
    this.laedtHoch.set(true);
    this.fehler.set(null);
    try {
      const quelle = await this.api.quelleHochladen(this.id(), datei);
      this.sources.set([...this.sources(), quelle]);
      await this.verarbeitungAbwarten(quelle.id);
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    } finally {
      this.laedtHoch.set(false);
      eingabe.value = '';
    }
  }

  /** Fragt den Status, bis die Verarbeitung durch ist.
   *
   * Das Einlesen laeuft im Backend als Hintergrundaufgabe; der Status der
   * Quelle ist die einzige Verbindung dorthin. Aufgehoert wird bei
   * Stillstand (POLL_STILLSTAND_MAX) - nicht nach verstrichener Zeit, sonst
   * gilt jedes grosse Dokument als haengengeblieben.
   */
  private async verarbeitungAbwarten(sourceId: string): Promise<void> {
    // Ohne diese Sperre fragten nach einem Neuladen waehrend eines Uploads
    // zwei Schleifen dieselbe Quelle ab.
    if (this.wirdAbgefragt.has(sourceId)) {
      return;
    }
    this.wirdAbgefragt.add(sourceId);
    try {
      await this.abfrageschleife(sourceId);
      this.automatischWaehlen();
    } finally {
      this.wirdAbgefragt.delete(sourceId);
    }
  }

  private readonly wirdAbgefragt = new Set<string>();

  private async abfrageschleife(sourceId: string): Promise<void> {
    let fehlschlaege = 0;
    let stillstand = 0;
    let letzterStand = '';

    for (let versuch = 0; versuch < POLL_MAX; versuch++) {
      try {
        const quelle = await this.api.source(sourceId);
        fehlschlaege = 0;
        this.sources.set(this.sources().map((q) => (q.id === sourceId ? quelle : q)));

        // Jede Bewegung zaehlt als Lebenszeichen: ein neuer Status, eine neue
        // Phase, ein hoeherer Zaehler. Steht alles still, laeuft die Geduld.
        const stand = `${quelle.status}|${quelle.phase ?? ''}|${quelle.phase_fertig ?? ''}`;
        if (stand === letzterStand) {
          stillstand++;
        } else {
          letzterStand = stand;
          stillstand = 0;
        }
        if (quelle.status === 'failed') {
          // Der Status an der Quelle bleibt stehen; der Streifen sagt es
          // zusaetzlich. Nach einer Minute Wartezeit wechselt sonst nur ein
          // Wort in der Liste, und genau das wird uebersehen.
          this.hinweise.melden(this.fehlschlagText(quelle), `quelle-${quelle.id}`);
          return;
        }
        if (quelle.status === 'ready') {
          return;
        }
        if (stillstand >= POLL_STILLSTAND_MAX) {
          this.fehler.set('Die Verarbeitung scheint zu stehen. Bitte die Seite später neu laden.');
          return;
        }
      } catch (fehler) {
        // Ein einzelner misslungener Abruf darf die Schleife nicht beenden.
        //
        // Vorher tat er genau das: Ein 401 auf *einen* Statusabruf liess die
        // Schleife als unbehandelte Rejection enden. Die Quelle war im Backend
        // laengst fertig, die Oberflaeche zeigte 90 Sekunden lang "wird
        // verarbeitet" und fragte nie wieder nach. Ein Fehler, dessen Symptom
        // ("haengt") nichts mit seiner Ursache ("ein Abruf ging daneben") zu
        // tun hat.
        //
        // Dauerhaft weiterfragen ist aber auch falsch: Ist die Sitzung wirklich
        // zu Ende, fragte die Seite im Minutentakt gegen eine Wand. Deshalb
        // nach drei Fehlschlaegen hintereinander aufgeben und es sagen.
        fehlschlaege++;
        if (fehlschlaege >= POLL_FEHLER_MAX) {
          this.fehler.set(this.text(fehler));
          return;
        }
      }
      await new Promise((fertig) => setTimeout(fertig, POLL_MS));
    }
    this.fehler.set(
      'Die Verarbeitung dauert ungewöhnlich lange. Bitte die Seite später neu laden.',
    );
  }

  /** Der Text fuer den Hinweisstreifen: was war, und was nun zu tun ist. */
  protected fehlschlagText(quelle: Source): string {
    const code = quelle.error_code ?? '';
    const grund = FEHLER_TEXT[code] ?? 'Verarbeitung fehlgeschlagen.';
    const ausweg = AUSWEG[code];
    const name = quelle.filename;
    return ausweg ? `${name}: ${grund} ${ausweg}` : `${name}: ${grund}`;
  }

  /** Ob ein zweiter Versuch ueberhaupt etwas aendern kann. */
  protected wiederholbar(quelle: Source): boolean {
    return quelle.status === 'failed' && !DAUERHAFT.has(quelle.error_code ?? '');
  }

  /** Was statt des Knopfes dasteht, wenn Wiederholen nichts braechte. */
  protected ausweg(quelle: Source): string | null {
    return AUSWEG[quelle.error_code ?? ''] ?? null;
  }

  /**
   * Die Beschriftung ueber dem Balken, oder null wenn keine Phase laeuft.
   *
   * Faellt auf den Statustext zurueck, wenn das Backend eine Phase meldet,
   * die diese Oberflaeche noch nicht kennt -- nach einem Deploy, bei dem
   * Backend und Frontend kurz auseinanderstehen.
   */
  protected phaseText(quelle: Source): string | null {
    if (!IN_ARBEIT.has(quelle.status) || !quelle.phase) {
      return null;
    }
    return PHASE_TEXT[quelle.phase] ?? STATUS_TEXT[quelle.status] ?? null;
  }

  /**
   * Die Zahlen fuer den Balken, oder null wenn es keine gibt.
   *
   * Null heisst: keinen Balken zeigen. Das ist der Normalfall vor dem Beginn
   * einer Phase, beim Speichern (ein Aufruf, nichts zu zaehlen) und bei jedem
   * Endstatus. Ein Balken ohne Nenner waere geraten, und geraten wird hier
   * nicht.
   *
   * `prozent` erreicht 100 ausschliesslich, wenn die Phase wirklich durch
   * ist. Sonst stuende bei 2852 von 2853 Chunks gerundet 100 Prozent, und der
   * Nutzer wartete vor einem vollen Balken.
   */
  protected fortschritt(
    quelle: Source,
  ): { fertig: number; gesamt: number; prozent: number; einheit: string } | null {
    const gesamt = quelle.phase_gesamt;
    const fertig = quelle.phase_fertig;
    if (
      !IN_ARBEIT.has(quelle.status) ||
      !quelle.phase ||
      gesamt === null ||
      gesamt <= 0 ||
      fertig === null
    ) {
      return null;
    }
    const begrenzt = Math.max(0, Math.min(fertig, gesamt));
    const prozent = begrenzt >= gesamt ? 100 : Math.min(99, Math.floor((begrenzt / gesamt) * 100));
    return {
      fertig: begrenzt,
      gesamt,
      prozent,
      einheit: PHASE_EINHEIT[quelle.phase] ?? 'Schritte',
    };
  }

  protected statusText(quelle: Source): string {
    if (quelle.status === 'failed') {
      return FEHLER_TEXT[quelle.error_code ?? ''] ?? 'Verarbeitung fehlgeschlagen.';
    }
    const text = STATUS_TEXT[quelle.status] ?? quelle.status;
    return quelle.status === 'ready' && quelle.page_count
      ? `${text} · ${quelle.page_count} Seiten`
      : text;
  }

  // --- Fragen --------------------------------------------------------------

  protected async fragen(): Promise<void> {
    const inhalt = this.frage.trim();
    if (!inhalt || !this.kannFragen()) {
      return;
    }
    this.fragt.set(true);
    this.fehler.set(null);

    // Die eigene Frage sofort anzeigen, damit die Oberflaeche nicht fuer die
    // Dauer des Modellaufrufs stumm wirkt. Die endgueltige Fassung kommt
    // gleich darauf vom Server.
    const vorlaeufig: Wortmeldung = {
      id: `vorlaeufig-${Date.now()}`,
      rolle: 'user',
      teile: [{ text: inhalt, beleg: null }],
      belege: [],
    };
    this.verlauf.set([...this.verlauf(), vorlaeufig]);
    this.frage = '';

    try {
      await this.api.fragen(this.id(), inhalt);
      // Verlauf vom Server holen statt lokal zusammenzusetzen: Dann steht hier
      // genau das, was nach einem Neuladen auch wieder erscheint. Ein lokal
      // gepflegter Verlauf koennte davon abweichen, ohne dass es auffaellt.
      const messages = await this.api.messages(this.id());
      this.verlauf.set(messages.map((m) => this.zuWortmeldung(m)));
    } catch (fehler) {
      this.verlauf.set(this.verlauf().filter((w) => w.id !== vorlaeufig.id));
      this.frage = inhalt;
      this.fehler.set(this.text(fehler));
    } finally {
      this.fragt.set(false);
    }
  }

  // --- Beleg anspringen ----------------------------------------------------

  /** Gemerkte Signed URLs je Quelle, solange sie gelten.
   *
   * Ohne das holte jeder Belegklick eine neue URL. Eine neue URL ist fuer den
   * Betrachter ein neues Dokument: Er laedt die Datei erneut herunter und
   * liest sie erneut ein. Bei einem Dokument mit 200 Seiten macht das den
   * Gewinn des bedarfsweisen Renderns wieder zunichte - gespart wurde dann das
   * Zeichnen, bezahlt weiterhin der vollstaendige Download.
   *
   * Nachgeholt wird vor Ablauf, nicht erst danach: Eine URL, die waehrend des
   * Ladens ablaeuft, ergibt einen Fehler, den niemand erwartet.
   */
  private readonly dateiUrls = new Map<string, { url: string; gueltigBis: number }>();

  private async dateiUrl(sourceId: string): Promise<string> {
    const gemerkt = this.dateiUrls.get(sourceId);
    if (gemerkt && gemerkt.gueltigBis > Date.now()) {
      return gemerkt.url;
    }
    const { url } = await this.api.dateiUrl(sourceId);
    this.dateiUrls.set(sourceId, { url, gueltigBis: Date.now() + URL_GUELTIG_MS });
    return url;
  }

  protected async belegOeffnen(beleg: ApiCitation, wortmeldungId: string): Promise<void> {
    const id = `${wortmeldungId}-${beleg.marker}`;
    const notizbuch = this.id();
    this.aktiverBeleg.set(id);
    this.aktiveQuelle.set(beleg.source_id);
    try {
      const url = await this.dateiUrl(beleg.source_id);
      if (this.id() !== notizbuch) {
        return;
      }
      this.pdfUrl.set(url);
      this.citation.set({
        id,
        page: beleg.page_number,
        quote: beleg.quote ?? '',
        rects: beleg.rects,
      });
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    }
  }

  /** Oeffnet eine Quelle ohne Fundstelle - zum Lesen, nicht zum Nachschlagen.
   *
   * Die Markierung muss dabei weg: Sie gehoert zu einem Beleg aus einem
   * anderen Dokument und stuende sonst willkuerlich auf einer Seite, die
   * nichts damit zu tun hat.
   */
  protected async quelleWaehlen(sourceId: string): Promise<void> {
    if (this.aktiveQuelle() === sourceId) {
      return;
    }
    const notizbuch = this.id();
    this.aktiveQuelle.set(sourceId);
    this.citation.set(null);
    this.aktiverBeleg.set(null);
    try {
      const url = await this.dateiUrl(sourceId);
      if (this.id() === notizbuch) {
        this.pdfUrl.set(url);
      }
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    }
  }

  private text(fehler: unknown): string {
    return fehler instanceof Error ? fehler.message : 'Unerwarteter Fehler.';
  }
}

/** Zerlegt den Antworttext an den Belegziffern.
 *
 * Nur Ziffern, zu denen es auch einen Beleg gibt, werden anklickbar. Das
 * Backend entfernt erfundene Ziffern bereits - hier wird nicht darauf
 * vertraut, sondern noch einmal abgeglichen. Eine Ziffer ohne Beleg bliebe
 * sonst als toter Verweis stehen.
 */
export function zerlegen(text: string, belege: readonly ApiCitation[]): readonly Teil[] {
  const nachNummer = new Map(belege.map((b) => [b.marker, b]));
  const teile: Teil[] = [];
  const muster = /\[(\d+)\]/g;
  let zuletzt = 0;

  for (let treffer = muster.exec(text); treffer; treffer = muster.exec(text)) {
    const beleg = nachNummer.get(Number(treffer[1]));
    if (!beleg) {
      continue;
    }
    if (treffer.index > zuletzt) {
      teile.push({ text: text.slice(zuletzt, treffer.index), beleg: null });
    }
    teile.push({ text: treffer[0], beleg });
    zuletzt = treffer.index + treffer[0].length;
  }
  if (zuletzt < text.length) {
    teile.push({ text: text.slice(zuletzt), beleg: null });
  }
  return teile;
}
