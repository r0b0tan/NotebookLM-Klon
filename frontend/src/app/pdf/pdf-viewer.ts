import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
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
 * Ein vollstaendig geladener Darstellungszustand.
 *
 * Zoomstufe und Seitenmasse gehoeren zusammen in *einen* Wert. Haengt das
 * Zeichnen stattdessen direkt am Zoom-Eingang, laeuft es bereits los, bevor
 * die zur neuen Zoomstufe gehoerenden Seitenmasse feststehen - und meldet
 * "fertig" fuer eine Darstellung, die es nie gezeichnet hat.
 */
interface Layout {
  readonly token: number;
  readonly zoom: number;
  readonly pages: readonly RenderedPage[];
}

/** Positioniertes Overlay-Rechteck in Pixeln der gerenderten Seite. */
interface Overlay {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

@Component({
  selector: 'app-pdf-viewer',
  templateUrl: './pdf-viewer.html',
  styleUrl: './pdf-viewer.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PdfViewer {
  /** URL des PDF-Dokuments. */
  readonly src = input.required<string>();
  /** Aktive Fundstelle; null blendet die Markierung aus. */
  readonly citation = input<Citation | null>(null);
  /** Zoomstufe, 1 entspricht 100 Prozent. */
  readonly zoom = input(1);

  protected readonly status = signal<'leer' | 'laedt' | 'bereit' | 'fehler'>('leer');
  protected readonly errorMessage = signal<string | null>(null);

  /** Zoomstufe, mit der die sichtbaren Pixel tatsaechlich gezeichnet wurden.
   *
   * Ein blosses "fertig"-Flag reicht nicht: nach einem Zoomwechsel steht es
   * noch vom vorherigen Durchlauf auf true, bevor das neue Zeichnen beginnt.
   */
  protected readonly renderedZoom = signal<number | null>(null);
  protected readonly painted = signal(false);

  private readonly layout = signal<Layout | null>(null);
  protected readonly pages = computed<readonly RenderedPage[]>(
    () => this.layout()?.pages ?? [],
  );

  private readonly container = viewChild<ElementRef<HTMLElement>>('container');

  /** Canvas-Elemente als Signal-Query.
   *
   * Nicht querySelector: die Query aktualisiert sich erst, wenn die Elemente
   * wirklich im DOM stehen. Ein Aufruf direkt nach dem Setzen der Seitenmasse
   * laeuft vor dem Rendern des Templates - dann findet man nichts und zeichnet
   * stillschweigend nicht.
   */
  private readonly canvases = viewChildren<ElementRef<HTMLCanvasElement>>('pageCanvas');

  private document: PDFDocumentProxy | null = null;
  // Aufgeraeumt wird ueber den Loading-Task: PDFDocumentProxy kennt kein
  // destroy(), nur cleanup().
  private loadingTask: PDFDocumentLoadingTask | null = null;
  private renderToken = 0;
  private activeRenders: RenderTask[] = [];

  constructor() {
    // Dokument laden und Seitenmasse zur aktuellen Zoomstufe bestimmen.
    effect(() => {
      const src = this.src();
      const zoom = this.zoom();
      void this.load(src, zoom);
    });

    // Zeichnen, sobald zu jedem Seitenmass ein Canvas im DOM steht.
    effect(() => {
      const layout = this.layout();
      const canvases = this.canvases();
      if (!layout || layout.pages.length === 0) {
        return;
      }
      if (canvases.length !== layout.pages.length) {
        return;
      }
      void this.paint(layout, canvases);
    });

    // Nach dem Zeichnen zur aktiven Fundstelle scrollen.
    effect(() => {
      const citation = this.citation();
      if (this.painted() && citation) {
        queueMicrotask(() => this.scrollToPage(citation.page));
      }
    });
  }

  /** Overlay-Rechtecke fuer eine Seite, in Pixeln der gerenderten Seite.
   *
   * Hier passiert die gesamte Koordinatenarbeit des Frontends: Multiplikation
   * der normalisierten Werte mit der gerenderten Seitengroesse. Kein Y-Flip,
   * keine Viewport-Umrechnung, kein Sonderfall je Zoomstufe.
   */
  protected overlaysFor(page: RenderedPage): readonly Overlay[] {
    const citation = this.citation();
    if (!citation || citation.page !== page.number) {
      return [];
    }
    return citation.rects.map((rect: CitationRect) => ({
      left: rect.x * page.width,
      top: rect.y * page.height,
      width: rect.w * page.width,
      height: rect.h * page.height,
    }));
  }

  private async load(src: string, zoom: number): Promise<void> {
    const token = ++this.renderToken;
    this.status.set('laedt');
    this.painted.set(false);
    this.renderedZoom.set(null);
    this.errorMessage.set(null);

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

      const pages: RenderedPage[] = [];
      for (let number = 1; number <= document.numPages; number++) {
        const page = await document.getPage(number);
        // getViewport beruecksichtigt /Rotate und die CropBox: die Masse
        // entsprechen genau der Basis, gegen die das Backend normalisiert hat.
        const viewport = page.getViewport({ scale: zoom });
        pages.push({ number, width: viewport.width, height: viewport.height });
      }
      if (token !== this.renderToken) {
        return;
      }
      this.layout.set({ token, zoom, pages });
      this.status.set('bereit');
    } catch {
      if (token === this.renderToken) {
        this.status.set('fehler');
        this.errorMessage.set('Das Dokument konnte nicht angezeigt werden.');
      }
    }
  }

  private async paint(
    layout: Layout,
    canvases: readonly ElementRef<HTMLCanvasElement>[],
  ): Promise<void> {
    const document = this.document;
    if (!document || layout.token !== this.renderToken) {
      return;
    }

    // Laufende Zeichenvorgaenge zuerst abbrechen. Ohne das bricht sie erst das
    // Neusetzen von canvas.width ab - und deren Promise schlaegt dann als
    // unbehandelte Rejection auf.
    for (const task of this.activeRenders) {
      task.cancel();
    }
    this.activeRenders = [];

    for (const reference of canvases) {
      if (layout.token !== this.renderToken) {
        return;
      }
      const canvas = reference.nativeElement;
      const number = Number(canvas.dataset['page']);
      const context = canvas.getContext('2d');
      if (!Number.isFinite(number) || !context) {
        continue;
      }
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: layout.zoom });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      const task = page.render({ canvas, canvasContext: context, viewport });
      this.activeRenders.push(task);
      try {
        await task.promise;
      } catch (error) {
        // Ein abgebrochener Vorgang ist kein Fehler, sondern der Normalfall
        // bei schnellen Zoom- oder Dokumentwechseln.
        if ((error as { name?: string })?.name !== 'RenderingCancelledException') {
          throw error;
        }
        return;
      } finally {
        this.activeRenders = this.activeRenders.filter((t) => t !== task);
      }
    }
    if (layout.token === this.renderToken) {
      this.renderedZoom.set(layout.zoom);
      this.painted.set(true);
    }
  }

  private scrollToPage(number: number): void {
    const host = this.container()?.nativeElement;
    const target = host?.querySelector<HTMLElement>(`[data-page-wrapper="${number}"]`);
    target?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
}
