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

/** Die Grenzen beim Zoomen mit den Fingern, dieselben wie in der Werkzeugleiste.
 * Kleiner als der Betrachter wird eine Seite dabei nicht. */
const KLEINSTE_STUFE = 0.5;
const GROESSTE_STUFE = 3;

/** Ein Finger, der sich weiter bewegt, tippt nicht. In Pixeln. */
const TIPP_WEG = 10;
/** So schnell und so nah beieinander gelten zwei Tipper als Doppeltippen. */
const DOPPELTIPP_MS = 400;
const DOPPELTIPP_WEG = 40;

/** Abstand der eingepassten Fundstelle zum Rand, in Pixeln. */
const STELLENRAND = 8;

/** So viele Pixel bekommt ein Canvas hoechstens.
 *
 * Ein Telefon hat bis zu drei Geraetepixel je CSS-Pixel. Eine A4-Seite bei
 * 300 % braeuchte damit 40 Millionen, also 160 MB, und iOS zeichnet ab rund 16
 * Millionen gar nichts mehr.
 */
const PIXEL_HOECHSTENS = 2 ** 23;

/** Positioniertes Overlay-Rechteck in Pixeln der gerenderten Seite. */
interface Overlay {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Eine Stelle der Seite, als Anteil 0..1. */
interface Stelle {
  readonly x: number;
  readonly y: number;
}

/** Zwei Finger auf der Seite: wie weit sie auseinander lagen und auf welcher Stelle. */
interface Griff {
  readonly abstand: number;
  readonly stelle: Stelle;
}

/** Ein Punkt im Fenster. */
interface Punkt {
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

/** Das kleinste Rechteck um alle Zeilen einer Fundstelle, in Anteilen der Seite. */
function umriss(rects: readonly CitationRect[]): {
  links: number;
  oben: number;
  breite: number;
  hoehe: number;
} {
  const links = Math.min(...rects.map((r) => r.x));
  const oben = Math.min(...rects.map((r) => r.y));
  return {
    links,
    oben,
    breite: Math.max(...rects.map((r) => r.x + r.w)) - links,
    hoehe: Math.max(...rects.map((r) => r.y + r.h)) - oben,
  };
}

/** Die Stufe, in der die Seite genau in die Breite passt.
 *
 * Mit Fundstelle darf sie groesser sein, solange die Fundstelle ganz zu sehen
 * bleibt: Eine A4-Seite steht am Telefon sonst bei rund 60 %. Ueber 100 % geht
 * es deswegen nicht, sonst fuellte ein einzelnes Wort den Bildschirm.
 */
function passendeStufe(
  breite: number,
  seitenbreite: number,
  stelle: readonly CitationRect[],
): number {
  const seite = breite / seitenbreite;
  if (!stelle.length) {
    return seite;
  }
  const fundstelle = (breite - 2 * STELLENRAND) / (umriss(stelle).breite * seitenbreite);
  return Math.max(seite, Math.min(fundstelle, 1));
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
  /** Zoomstufe, 1 entspricht 100 Prozent. `null` passt die Seite in die Breite ein.
   *
   * Zweiwegig, weil auch die Finger auf der Seite sie aendern.
   */
  readonly zoom = model<number | null>(1);
  /** Beim Einpassen zaehlt die Breite der Fundstelle statt der ganzen Seite. */
  readonly stelleEinpassen = input(false);
  /** Ob eingepasst die Ausgangslage ist, zu der die Finger zurueckfuehren.
   *
   * Doppeltippen vergroessert dann und passt wieder ein, und eine ganz
   * zusammengezogene Seite gilt als eingepasst. Fuer schmale Geraete: Dort gibt
   * es keine Knoepfe zum Zoomen.
   */
  readonly einpassbar = input(false);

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
  /** Um wie viel zwei Finger die gezeichnete Seite gerade strecken.
   *
   * Neu gezeichnet wird erst nach dem Loslassen. Bis dahin streckt der Browser
   * das fertige Bild, sonst ruckelte jede Bewegung.
   */
  private readonly streckung = signal(1);
  /** Die Seite in der Groesse, in der sie gerade zu sehen ist. */
  protected readonly page = computed<RenderedPage | null>(() => {
    const page = this.layout()?.page;
    const faktor = this.streckung();
    return page
      ? { number: page.number, width: page.width * faktor, height: page.height * faktor }
      : null;
  });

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
  private griff: Griff | null = null;
  /** Wo der Finger gerade aufgesetzt hat, solange daraus ein Tippen werden kann. */
  private aufgesetzt: Punkt | null = null;
  private letzterTipp: (Punkt & { readonly zeit: number }) | null = null;
  /** Der Punkt, der beim naechsten Zoomen stehen bleibt; sonst ist es die Mitte. */
  private haltepunkt: Punkt | null = null;
  /** Die Breite, die der Seite zur Verfuegung steht; 0, solange sie niemand sieht. */
  private readonly breite = signal(0);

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
        if (zoom !== null) {
          void this.messen(document, nummer, () => zoom);
          return;
        }
        const breite = this.breite();
        const stelle = this.einzupassendeStelle(nummer);
        // Ohne Breite ist der Betrachter ausgeblendet. Er zeichnet, sobald er
        // sichtbar wird und der Beobachter sich meldet.
        if (breite > 0) {
          void this.messen(document, nummer, (seitenbreite) =>
            passendeStufe(breite, seitenbreite, stelle),
          );
        }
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
    //
    //    Eine eingepasste Fundstelle dagegen nach jedem Zeichnen: Neu gezeichnet
    //    wird sie nur, wenn sich die Breite aendert, etwa beim Drehen.
    effect(() => {
      const fertig = this.painted();
      const citation = this.citation();
      const eingepasst = this.zoom() === null && this.stelleEinpassen();
      if (
        fertig &&
        citation &&
        (eingepasst || citation !== this.angesprungen) &&
        this.renderedPage() === citation.page
      ) {
        this.angesprungen = citation;
        queueMicrotask(() =>
          eingepasst ? this.fundstelleZeigen(citation) : this.scrollToHighlight(),
        );
      }
    });

    // 6. Die verfuegbare Breite verfolgen. `contentRect` ist sie ohne Polster
    //    und Rollbalken. Die 0 beim Ausblenden zaehlt nicht: Sonst zeichnete
    //    jeder Wechsel zwischen Chat und Quellen dieselbe Seite neu.
    //
    //    Breiter wird es nur, wenn der Betrachter selbst breiter wird. Sonst
    //    macht ein Rollbalken die Seite schmaler und damit niedriger, er
    //    verschwindet deshalb, und das Spiel beginnt von vorn.
    effect((aufraeumen) => {
      const host = this.container()?.nativeElement;
      if (!host || typeof ResizeObserver !== 'function') {
        return;
      }
      let aussen = 0;
      const beobachter = new ResizeObserver(([eintrag]) => {
        const breite = Math.floor(eintrag.contentRect.width);
        if (breite > 0) {
          const gleich = host.offsetWidth === aussen;
          aussen = host.offsetWidth;
          this.breite.update((bisher) => (gleich ? Math.min(bisher, breite) : breite));
        }
      });
      beobachter.observe(host);
      aufraeumen(() => beobachter.disconnect());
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
    this.streckung.set(1);
    this.griff = null;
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

  private async messen(
    document: PDFDocumentProxy,
    nummer: number,
    stufeFuer: (seitenbreite: number) => number,
  ): Promise<void> {
    const sicher = Math.min(Math.max(nummer, 1), document.numPages);
    this.painted.set(false);
    try {
      const page = await document.getPage(sicher);
      // getViewport beruecksichtigt /Rotate und die CropBox: die Masse
      // entsprechen genau der Basis, gegen die das Backend normalisiert hat.
      const zoom = stufeFuer(page.getViewport({ scale: 1 }).width);
      const viewport = page.getViewport({ scale: zoom });
      const bisher = this.layout();
      if (bisher && bisher.page.number === sicher && bisher.zoom !== zoom) {
        this.bildmitteHalten();
      } else if (bisher && bisher.page.number !== sicher) {
        // Eine neue Seite beginnt oben, nicht auf der Hoehe der vorigen.
        this.container()?.nativeElement.scrollTo({ top: 0 });
      }
      this.haltepunkt = null;
      this.streckung.set(1);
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
    // In Geraetepixeln zeichnen, angezeigt wird in CSS-Pixeln. Ohne das waere
    // eine eingepasste Seite am Telefon nicht klein, sondern unleserlich.
    const masse = page.getViewport({ scale: layout.zoom });
    const schaerfe = Math.min(
      window.devicePixelRatio || 1,
      Math.sqrt(PIXEL_HOECHSTENS / (masse.width * masse.height)),
    );
    const viewport = page.getViewport({ scale: layout.zoom * schaerfe });

    // Erst daneben zeichnen, dann uebertragen: Ein neues Mass leert das Canvas,
    // und nach jedem Zoomen mit den Fingern blitzte die Seite weiss auf. Nur
    // eine andere Seite wird sofort geleert, sonst laege die Markierung kurz
    // auf dem falschen Text.
    if (this.renderedPage() !== layout.page.number) {
      canvas.width = 1;
    }
    const puffer = window.document.createElement('canvas');
    puffer.width = Math.floor(viewport.width);
    puffer.height = Math.floor(viewport.height);

    const task = page.render({ canvas: puffer, viewport });
    this.activeRender = task;
    try {
      await task.promise;
      canvas.width = puffer.width;
      canvas.height = puffer.height;
      context.drawImage(puffer, 0, 0);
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
      // Sonst haelt iOS den Speicher noch eine Weile fest.
      puffer.width = 0;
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

  /** Zwei Finger greifen die Seite. */
  protected griffBeginnen(ereignis: TouchEvent): void {
    if (ereignis.touches.length !== 2 || !this.layout()) {
      return;
    }
    const finger = this.fingerlage(ereignis);
    const stelle = this.stelleUnter(finger.x, finger.y);
    this.griff = stelle ? { abstand: finger.abstand / this.streckung(), stelle } : null;
  }

  /** Streckt die Seite mit den Fingern.
   *
   * Die Stelle, auf der sie aufgesetzt haben, bleibt zwischen ihnen. Damit
   * laesst sich die Seite auch mit zwei Fingern schieben.
   */
  protected griffFolgen(ereignis: TouchEvent): void {
    const griff = this.griff;
    const layout = this.layout();
    if (!griff || !layout || ereignis.touches.length !== 2) {
      return;
    }
    // Sonst vergroesserte der Browser die ganze Anwendung.
    if (ereignis.cancelable) {
      ereignis.preventDefault();
    }
    const finger = this.fingerlage(ereignis);
    const ganzeSeite = (this.breite() * layout.zoom) / layout.page.width;
    const kleinste = Math.min(layout.zoom, ganzeSeite < 1 ? ganzeSeite : KLEINSTE_STUFE);
    const gewuenscht = (layout.zoom * finger.abstand) / griff.abstand;
    const stufe = Math.min(Math.max(gewuenscht, kleinste), GROESSTE_STUFE);
    this.streckung.set(stufe / layout.zoom);
    this.nachDemZeichnen(() => this.stelleSchieben(griff.stelle, finger.x, finger.y));
  }

  /** Nach dem Loslassen gilt die neue Stufe, und die Seite wird scharf gezeichnet. */
  protected griffEnden(ereignis: TouchEvent): void {
    const layout = this.layout();
    if (!this.griff || ereignis.touches.length >= 2) {
      return;
    }
    this.griff = null;
    if (!layout || this.streckung() === 1) {
      return;
    }
    const stufe = layout.zoom * this.streckung();
    const abweichung = Math.abs(stufe / this.eingepassteStufe(layout) - 1);
    const ziel = this.einpassbar() && abweichung < 0.01 ? null : stufe;
    if (ziel === this.zoom()) {
      // Niemand misst neu, also auch niemand, der die Streckung zuruecknimmt.
      this.streckung.set(1);
    } else {
      this.zoom.set(ziel);
    }
  }

  /** Merkt sich, wo ein Finger aufsetzt. Ein zweiter macht daraus einen Griff. */
  protected tippBeginnen(ereignis: PointerEvent): void {
    const allein = ereignis.isPrimary && ereignis.button === 0;
    this.aufgesetzt = allein ? { x: ereignis.clientX, y: ereignis.clientY } : null;
    if (!allein) {
      this.letzterTipp = null;
    }
  }

  /** Zweimal kurz nacheinander auf dieselbe Stelle getippt: zoomen.
   *
   * Selbst gezaehlt statt `dblclick`: Ob ein Telefon das Ereignis beim Tippen
   * schickt, haengt vom Browser ab. Scrollt der Finger, kommt `pointercancel`
   * statt `pointerup`, und es zaehlt nicht.
   */
  protected tippEnden(ereignis: PointerEvent): void {
    const hier = { x: ereignis.clientX, y: ereignis.clientY };
    const nah = (punkt: Punkt, weg: number) => Math.hypot(punkt.x - hier.x, punkt.y - hier.y) < weg;
    const davor = this.letzterTipp;
    const getippt = this.aufgesetzt && nah(this.aufgesetzt, TIPP_WEG);
    this.aufgesetzt = null;
    this.letzterTipp = null;
    if (!this.einpassbar() || !getippt) {
      return;
    }
    if (davor && ereignis.timeStamp - davor.zeit < DOPPELTIPP_MS && nah(davor, DOPPELTIPP_WEG)) {
      this.zoomUmschalten(hier);
    } else {
      this.letzterTipp = { ...hier, zeit: ereignis.timeStamp };
    }
  }

  /** Eingepasst wird doppelt so gross, und was groesser ist, wieder eingepasst. */
  private zoomUmschalten(punkt: Punkt): void {
    const layout = this.layout();
    if (!layout) {
      return;
    }
    const vergroessert = layout.zoom > this.eingepassteStufe(layout) * 1.05;
    this.haltepunkt = punkt;
    this.zoom.set(vergroessert ? null : Math.min(2 * layout.zoom, GROESSTE_STUFE));
  }

  private einzupassendeStelle(nummer: number): readonly CitationRect[] {
    const citation = this.stelleEinpassen() ? this.citation() : null;
    return citation?.page === nummer ? citation.rects : [];
  }

  /** In welcher Stufe die gezeigte Seite eingepasst steht oder stuende. */
  private eingepassteStufe({ page, zoom }: Layout): number {
    return passendeStufe(this.breite(), page.width / zoom, this.einzupassendeStelle(page.number));
  }

  private fingerlage(ereignis: TouchEvent): { x: number; y: number; abstand: number } {
    const [a, b] = Array.from(ereignis.touches);
    return {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      // Nie 0: Durch den Abstand wird geteilt.
      abstand: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    };
  }

  /** Haelt beim Zoomen die Stelle fest, die gerade in der Mitte steht oder auf
   * die getippt wurde.
   *
   * Ohne das behielte der Browser die Scrollposition in Pixeln, und die
   * gelesene Stelle wanderte mit jeder Stufe weiter aus dem Bild. Gemessen
   * wird vor der neuen Groesse, gescrollt erst, wenn sie im DOM steht.
   */
  private bildmitteHalten(): void {
    const fest = this.haltepunkt;
    const mitte = fest ?? this.mitte();
    const stelle = mitte && this.stelleUnter(mitte.x, mitte.y);
    if (!stelle) {
      return;
    }
    this.nachDemZeichnen(() => {
      const jetzt = fest ?? this.mitte();
      if (jetzt) {
        this.stelleSchieben(stelle, jetzt.x, jetzt.y);
      }
    });
  }

  private nachDemZeichnen(was: () => void): void {
    afterNextRender(was, { injector: this.injector });
  }

  private blatt(): DOMRect | null {
    const seite = this.container()?.nativeElement.querySelector('.seite');
    return seite?.getBoundingClientRect() ?? null;
  }

  /** Die Mitte des Betrachters im Fenster. */
  private mitte(): { x: number; y: number } | null {
    const host = this.container()?.nativeElement;
    if (!host) {
      return null;
    }
    const rahmen = host.getBoundingClientRect();
    return { x: rahmen.left + host.clientWidth / 2, y: rahmen.top + host.clientHeight / 2 };
  }

  /** Welche Stelle der Seite unter einem Punkt des Fensters liegt. */
  private stelleUnter(x: number, y: number): Stelle | null {
    const blatt = this.blatt();
    return blatt && { x: (x - blatt.left) / blatt.width, y: (y - blatt.top) / blatt.height };
  }

  /** Scrollt so, dass eine Stelle der Seite unter einem Punkt des Fensters liegt. */
  private stelleSchieben(stelle: Stelle, x: number, y: number): void {
    const blatt = this.blatt();
    if (blatt) {
      this.container()!.nativeElement.scrollBy({
        left: blatt.left + stelle.x * blatt.width - x,
        top: blatt.top + stelle.y * blatt.height - y,
      });
    }
  }

  /** Stellt die eingepasste Fundstelle ganz ins Bild.
   *
   * In die Mitte, und eine, die hoeher ist als der Betrachter, an den Anfang.
   */
  private fundstelleZeigen(citation: Citation): void {
    const host = this.container()?.nativeElement;
    const blatt = this.blatt();
    const mitte = this.mitte();
    if (!host || !blatt || !mitte || !citation.rects.length) {
      return;
    }
    const stelle = umriss(citation.rects);
    const sichtbar = (host.clientHeight - 2 * STELLENRAND) / blatt.height;
    this.stelleSchieben(
      {
        x: stelle.links + stelle.breite / 2,
        y: stelle.oben + Math.min(stelle.hoehe, sichtbar) / 2,
      },
      mitte.x,
      mitte.y,
    );
  }

  private scrollToHighlight(): void {
    const host = this.container()?.nativeElement;
    const ziel = host?.querySelector<HTMLElement>('[data-testid="markierung"]');
    ziel?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
}
