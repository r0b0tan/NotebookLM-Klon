import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

import type { Citation, CitationRect } from './citation';

// Der Worker wird ueber angular.json nach / kopiert, statt ihn zu buendeln.
GlobalWorkerOptions.workerSrc = 'pdf.worker.min.mjs';

interface RenderedPage {
  readonly number: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Ein vollstaendig bestimmter Darstellungszustand: welche Seite, welche
 * Zoomstufe, welche Masse.
 *
 * Die drei gehoeren in *einen* Wert. Haengt das Zeichnen stattdessen direkt an
 * den einzelnen Eingaengen, laeuft es los, bevor die zugehoerigen Seitenmasse
 * feststehen - und meldet "fertig" fuer eine Darstellung, die es nie
 * gezeichnet hat.
 */
interface Layout {
  readonly token: number;
  readonly zoom: number;
  readonly page: RenderedPage;
}

/** Positioniertes Overlay-Rechteck in Pixeln der gerenderten Seite. */
interface Overlay {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Welche Stelle der Seite in der Mitte des Betrachters steht, als Anteil 0..1. */
interface Bildmitte {
  readonly x: number;
  readonly y: number;
}

/** Wo die Maus und wo der Bildausschnitt stand, als die Seite gegriffen wurde. */
interface Zug {
  readonly mausX: number;
  readonly mausY: number;
  readonly links: number;
  readonly oben: number;
}

/**
 * PDF-Betrachter, der **genau eine Seite** rendert - die gerade gebrauchte.
 *
 * Warum nicht alle Seiten (E-18): Ein Klick auf ein Zitat auf Seite 180 soll
 * Seite 180 zeigen. Dafuer alle 180 Seiten davor zu zeichnen, kostet bei einem
 * echten Dokument Sekunden und Hunderte Megabyte - fuer Seiten, die niemand
 * ansieht. Die Anforderung lautet "vom Zitat zur Stelle springen", nicht "durch
 * das Dokument blaettern".
 *
 * Die Reihenfolge ist dabei das Heikle: Beim Klick auf das Zitat existiert die
 * Zielseite noch nicht. Erst wird sie gerendert, dann die Markierung
 * gezeichnet. Wer das umdreht, bekommt eine Markierung ueber einem leeren
 * Canvas - und die Komponente meldet trotzdem "fertig" (F-03).
 *
 * Deshalb sagt ``data-rendered-page``, *welche* Seite tatsaechlich gezeichnet
 * wurde, und nicht nur, dass irgendetwas fertig ist. Dieselbe Lehre wie bei
 * der Zoomstufe (F-04).
 */
@Component({
  selector: 'app-pdf-viewer',
  templateUrl: './pdf-viewer.html',
  styleUrl: './pdf-viewer.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PdfViewer {
  /** URL des PDF-Dokuments. */
  readonly src = input.required<string>();
  /** Aktive Fundstelle; null heisst: keine. */
  readonly citation = input<Citation | null>(null);
  /** Ob die Markierung der Fundstelle zu sehen ist.
   *
   * Ein eigener Eingang und nicht `citation = null`: Die Fundstelle bestimmt
   * auch die Seite. Wer sie zum Ausblenden wegnaehme und zum Einblenden
   * wiedergaebe, risse den Leser jedes Mal auf ihre Seite zurueck.
   */
  readonly markierungSichtbar = input(true);
  /** Zoomstufe, 1 entspricht 100 Prozent. */
  readonly zoom = input(1);

  protected readonly status = signal<'leer' | 'laedt' | 'bereit' | 'fehler'>('leer');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly pageCount = signal(0);

  /** Die angezeigte Seite - zweiwegig.
   *
   * Sie war bis Paket 2 komponenteneigen, weil der Seitenwechsler hier drin
   * stand. Die Referenz setzt ihn als eigene Leiste ueber den Betrachter, also
   * in die Karte: Dort braucht er die Seite und die Seitenzahl. Ein `model`
   * statt Ein- und Ausgabe, weil beide Seiten schreiben - der Einbettende beim
   * Blaettern, die Komponente beim Sprung auf eine Fundstelle.
   */
  readonly seite = model(1);
  /** Wie viele Seiten das geladene Dokument hat; 0, solange keines geladen ist. */
  readonly seitenzahl = output<number>();

  /** Was tatsaechlich auf dem Canvas steht - nicht, was angefordert wurde. */
  protected readonly renderedZoom = signal<number | null>(null);
  protected readonly renderedPage = signal<number | null>(null);
  protected readonly painted = signal(false);

  private readonly layout = signal<Layout | null>(null);
  protected readonly page = computed<RenderedPage | null>(() => this.layout()?.page ?? null);

  private readonly container = viewChild<ElementRef<HTMLElement>>('container');

  /** Canvas als Signal-Query.
   *
   * Nicht querySelector: Die Query aktualisiert sich erst, wenn das Element
   * wirklich im DOM steht. Ein Aufruf direkt nach dem Setzen der Seitenmasse
   * laeuft vor dem Rendern des Templates - dann findet man nichts und zeichnet
   * stillschweigend nicht.
   */
  private readonly canvases = viewChildren<ElementRef<HTMLCanvasElement>>('pageCanvas');

  private document: PDFDocumentProxy | null = null;
  // Aufgeraeumt wird ueber den Loading-Task: PDFDocumentProxy kennt kein
  // destroy(), nur cleanup().
  private loadingTask: PDFDocumentLoadingTask | null = null;
  private readonly geladen = signal<PDFDocumentProxy | null>(null);
  private renderToken = 0;
  private activeRender: RenderTask | null = null;
  private readonly injector = inject(Injector);
  /** Die Fundstelle, zu der schon gesprungen wurde. */
  private angesprungen: Citation | null = null;

  /** Steht die Seite ueber, gibt es also etwas zu ziehen? */
  protected readonly ziehbar = signal(false);
  private zug: Zug | null = null;

  constructor() {
    // 1. Dokument laden.
    effect(() => {
      const src = this.src();
      void this.load(src);
    });

    // 2. Eine Fundstelle bestimmt die Seite. Das ist der eigentliche Zweck:
    //    Klick auf das Zitat, und der Betrachter springt dorthin.
    effect(() => {
      const citation = this.citation();
      if (citation) {
        this.seite.set(citation.page);
      }
    });

    // 3. Masse der gewuenschten Seite bestimmen.
    effect(() => {
      const document = this.geladen();
      const zoom = this.zoom();
      if (document) {
        // Begrenzt, weil die Seite seit Paket 2 von aussen gesetzt werden
        // kann. Eine 0 oder eine 999 bei 318 Seiten waere sonst ein Fehler
        // tief in pdf.js statt einer harmlosen Randseite.
        const nummer = Math.min(Math.max(1, this.seite()), document.numPages);
        void this.messen(document, nummer, zoom);
      }
    });

    // 4. Zeichnen, sobald das Canvas zur Seite im DOM steht.
    effect(() => {
      const layout = this.layout();
      const canvases = this.canvases();
      if (!layout || canvases.length !== 1) {
        return;
      }
      void this.paint(layout, canvases[0]);
    });

    // 5. Nach dem Zeichnen die Markierung ins Bild holen. Erst jetzt - vorher
    //    gibt es sie nicht.
    //
    //    Einmal je Fundstelle, nicht nach jedem Zeichnen: Auch ein Zoomschritt
    //    zeichnet neu, und wer weiter unten liest, verloere dabei seine Stelle.
    //    Ein erneuter Klick auf denselben Beleg springt trotzdem - der
    //    Einbettende uebergibt dann ein neues Objekt.
    effect(() => {
      const fertig = this.painted();
      const citation = this.citation();
      if (
        fertig &&
        citation &&
        citation !== this.angesprungen &&
        this.renderedPage() === citation.page
      ) {
        this.angesprungen = citation;
        queueMicrotask(() => this.scrollToHighlight());
      }
    });
  }

  /** Overlay-Rechtecke, in Pixeln der gerenderten Seite.
   *
   * Hier passiert die gesamte Koordinatenarbeit des Frontends: Multiplikation
   * der normalisierten Werte mit der gerenderten Seitengroesse. Kein Y-Flip,
   * keine Viewport-Umrechnung, kein Sonderfall je Zoomstufe.
   */
  protected overlays(): readonly Overlay[] {
    const citation = this.citation();
    const page = this.page();
    if (!this.markierungSichtbar() || !citation || !page || citation.page !== page.number) {
      return [];
    }
    return citation.rects.map((rect: CitationRect) => ({
      left: rect.x * page.width,
      top: rect.y * page.height,
      width: rect.w * page.width,
      height: rect.h * page.height,
    }));
  }

  private async load(src: string): Promise<void> {
    const token = ++this.renderToken;
    this.status.set('laedt');
    this.painted.set(false);
    this.renderedZoom.set(null);
    this.renderedPage.set(null);
    this.layout.set(null);
    this.geladen.set(null);
    this.errorMessage.set(null);
    this.angesprungen = null;

    try {
      if (this.loadingTask) {
        await this.loadingTask.destroy();
        this.loadingTask = null;
        this.document = null;
      }
      const task = getDocument({ url: src });
      const document = await task.promise;
      if (token !== this.renderToken) {
        await task.destroy();
        return;
      }
      this.loadingTask = task;
      this.document = document;
      this.pageCount.set(document.numPages);
      this.seitenzahl.emit(document.numPages);
      // Eine Fundstelle, die schon anliegt, bestimmt die Startseite. Sonst
      // beginnt der Betrachter vorn.
      this.seite.set(this.citation()?.page ?? 1);
      this.geladen.set(document);
      this.status.set('bereit');
    } catch {
      if (token === this.renderToken) {
        this.status.set('fehler');
        this.errorMessage.set('Das Dokument konnte nicht angezeigt werden.');
      }
    }
  }

  private async messen(document: PDFDocumentProxy, nummer: number, zoom: number): Promise<void> {
    const sicher = Math.min(Math.max(nummer, 1), document.numPages);
    this.painted.set(false);
    try {
      const page = await document.getPage(sicher);
      // getViewport beruecksichtigt /Rotate und die CropBox: die Masse
      // entsprechen genau der Basis, gegen die das Backend normalisiert hat.
      const viewport = page.getViewport({ scale: zoom });
      const bisher = this.layout();
      if (bisher && bisher.page.number === sicher && bisher.zoom !== zoom) {
        this.bildmitteHalten();
      }
      this.layout.set({
        token: this.renderToken,
        zoom,
        page: { number: sicher, width: viewport.width, height: viewport.height },
      });
    } catch {
      this.status.set('fehler');
      this.errorMessage.set('Die Seite konnte nicht geladen werden.');
    }
  }

  private async paint(layout: Layout, reference: ElementRef<HTMLCanvasElement>): Promise<void> {
    const document = this.document;
    if (!document || layout.token !== this.renderToken) {
      return;
    }

    // Bewusst *ohne* Abgleich gegen canvas.dataset['page']: Beim Seitenwechsel
    // verwendet Angular dasselbe Canvas-Element weiter und aendert nur das
    // Attribut. Die viewChildren-Query liefert dann keinen neuen Wert, dieser
    // Effekt liefe kein zweites Mal - und wer hier auf ein "passendes" Canvas
    // wartet, wartet fuer immer. Genau so blieb der Betrachter beim Sprung von
    // Seite 180 auf Seite 42 stehen.
    //
    // Das Canvas ist nur die Flaeche. Welche Seite darauf landet, entscheidet
    // layout.page.number, und ob das Ergebnis noch gilt, der Token.
    const canvas = reference.nativeElement;

    // Laufenden Zeichenvorgang zuerst abbrechen. Ohne das bricht ihn erst das
    // Neusetzen von canvas.width ab - und dessen Promise schlaegt dann als
    // unbehandelte Rejection auf.
    this.activeRender?.cancel();
    this.activeRender = null;

    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }

    const page = await document.getPage(layout.page.number);
    if (layout.token !== this.renderToken) {
      return;
    }
    const viewport = page.getViewport({ scale: layout.zoom });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const task = page.render({ canvas, canvasContext: context, viewport });
    this.activeRender = task;
    try {
      await task.promise;
    } catch (error) {
      // Ein abgebrochener Vorgang ist kein Fehler, sondern der Normalfall bei
      // schnellen Seiten- oder Zoomwechseln.
      if ((error as { name?: string })?.name !== 'RenderingCancelledException') {
        throw error;
      }
      return;
    } finally {
      if (this.activeRender === task) {
        this.activeRender = null;
      }
    }

    if (layout.token === this.renderToken) {
      this.renderedZoom.set(layout.zoom);
      this.renderedPage.set(layout.page.number);
      this.painted.set(true);
    }
  }

  protected ziehbarPruefen(): void {
    const host = this.container()?.nativeElement;
    this.ziehbar.set(
      !!host && (host.scrollWidth > host.clientWidth || host.scrollHeight > host.clientHeight),
    );
  }

  /** Greift die Seite mit der linken Maustaste.
   *
   * Nicht bei Beruehrung: Mit dem Finger schiebt der Browser den Bereich schon
   * selbst, samt Nachlauf. Beides zusammen bewegte die Seite doppelt.
   */
  protected zugBeginnen(ereignis: PointerEvent): void {
    const host = this.container()?.nativeElement;
    if (!host || ereignis.pointerType === 'touch' || ereignis.button !== 0) {
      return;
    }
    // Mit dem Fang kommen die Bewegungen auch an, wenn die Maus die Karte
    // verlaesst -- und das Loslassen dort beendet den Zug.
    (ereignis.currentTarget as HTMLElement).setPointerCapture(ereignis.pointerId);
    this.zug = {
      mausX: ereignis.clientX,
      mausY: ereignis.clientY,
      links: host.scrollLeft,
      oben: host.scrollTop,
    };
  }

  /** Schiebt den Bildausschnitt der Maus nach, solange sie gedrueckt ist.
   *
   * Ob das gilt, sagt der Fang und kein eigenes Kennzeichen: Der Browser gibt
   * ihn beim Loslassen, beim Abbruch und beim Verschwinden der Seite von
   * selbst frei. Ein Kennzeichen koennte dabei haengen bleiben, und die Seite
   * klebte an der Maus.
   */
  protected zugFolgen(ereignis: PointerEvent): void {
    const host = this.container()?.nativeElement;
    const seite = ereignis.currentTarget as HTMLElement;
    if (!host || !this.zug || !seite.hasPointerCapture(ereignis.pointerId)) {
      return;
    }
    host.scrollLeft = this.zug.links - (ereignis.clientX - this.zug.mausX);
    host.scrollTop = this.zug.oben - (ereignis.clientY - this.zug.mausY);
  }

  /** Haelt beim Zoomen die Stelle fest, die gerade in der Mitte steht.
   *
   * Ohne das behielte der Browser die Scrollposition in Pixeln, und die
   * gelesene Stelle wanderte mit jeder Stufe weiter aus dem Bild. Gemessen
   * wird vor der neuen Groesse, gescrollt erst, wenn sie im DOM steht.
   */
  private bildmitteHalten(): void {
    const mitte = this.bildmitte();
    if (!mitte) {
      return;
    }
    afterNextRender(
      () => {
        const host = this.container()?.nativeElement;
        const jetzt = this.bildmitte();
        const seite = host?.querySelector<HTMLElement>('.seite');
        if (host && jetzt && seite) {
          host.scrollLeft += (mitte.x - jetzt.x) * seite.offsetWidth;
          host.scrollTop += (mitte.y - jetzt.y) * seite.offsetHeight;
        }
      },
      { injector: this.injector },
    );
  }

  private bildmitte(): Bildmitte | null {
    const host = this.container()?.nativeElement;
    const seite = host?.querySelector<HTMLElement>('.seite');
    if (!host || !seite) {
      return null;
    }
    const rahmen = host.getBoundingClientRect();
    const blatt = seite.getBoundingClientRect();
    return {
      x: (rahmen.left + host.clientWidth / 2 - blatt.left) / blatt.width,
      y: (rahmen.top + host.clientHeight / 2 - blatt.top) / blatt.height,
    };
  }

  private scrollToHighlight(): void {
    const host = this.container()?.nativeElement;
    const ziel = host?.querySelector<HTMLElement>('[data-testid="markierung"]');
    ziel?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
}
