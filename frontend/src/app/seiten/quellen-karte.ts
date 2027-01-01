import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { Banner } from '../core/banner';
import { Fenster } from '../core/fenster';
import { UNTERKANTE_RANG, Unterkante } from '../core/toastabstand';
import type { Source } from '../core/api-model';
import { Leer } from '../core/leer';
import { quellenfarbe } from '../core/quellenfarbe';
import type { Citation } from '../pdf/citation';
import { PdfViewer } from '../pdf/pdf-viewer';
import { Statuszeichen } from './statuszeichen';
import {
  ausweg,
  fortschritt,
  phaseText,
  statusText,
  wiederholbar,
  zeilenangabe,
} from './quellenstatus';

/** Die Zoomstufen der Werkzeugleiste, 1 entspricht 100 Prozent.
 *
 * Feste Stufen statt eines Faktors je Klick: So trifft man die 100 Prozent
 * beim Zurueckgehen immer genau wieder.
 */
const ZOOMSTUFEN: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

/** Die Quellenkarte: Reiter, Seitenwechsler, Werkzeugleiste und Betrachter.
 *
 * Der Seitenwechsler steht hier und nicht mehr im Betrachter. So will es die
 * Referenz -- eine eigene Leiste zwischen Kartenkopf und Dokument -- und so
 * ergibt es auch Sinn: Die Leiste gehoert zur Karte, nicht zum Dokument. Der
 * Betrachter meldet seine Seitenzahl nach aussen und nimmt die gewuenschte
 * Seite entgegen.
 */
@Component({
  selector: 'app-quellen-karte',
  imports: [Banner, Leer, PdfViewer, Statuszeichen, Unterkante],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quellen-karte.html',
  styleUrl: './quellen-karte.css',
})
export class QuellenKarte {
  protected readonly UNTERKANTE_RANG = UNTERKANTE_RANG;

  readonly quellen = input.required<readonly Source[]>();
  readonly aktiveQuelle = input<string | null>(null);
  readonly pdfUrl = input<string | null>(null);
  readonly citation = input<Citation | null>(null);
  readonly spektrum = input.required<string>();
  readonly eingeklappt = input(false);
  readonly vollbild = input(false);

  /** Zeigt die Karte gerade eine Fundstelle als Blase? Nur auf schmalen
   * Geräten, und nur solange eine offen ist. */
  readonly alsSheet = input(false);
  /** Die Blase füllt das Fenster. */
  readonly voll = input(false);
  /** Die wievielte Fundstelle der Antwort steht gerade da, und wie viele gibt
   * es? Nur für die Leiste am Fuß der Blase. */
  readonly fundstelleNummer = input<number | null>(null);
  readonly fundstelleGesamt = input(0);

  readonly quelleGewaehlt = output<string>();
  /** Dateien, die auf die Karte gezogen wurden. */
  readonly dateien = output<File[]>();
  /** „+ PDF“ und „PDFs auswählen“: beide öffnen den Upload-Dialog. */
  readonly hinzufuegen = output<void>();
  readonly verwalten = output<void>();
  readonly erneut = output<string>();
  readonly einklappen = output<void>();
  readonly vollbildUmschalten = output<void>();
  readonly sheetSchliessen = output<void>();
  readonly sheetVollUmschalten = output<void>();
  /** -1 oder 1: eine Fundstelle zurück oder vor. */
  readonly fundstelleSchritt = output<number>();

  private readonly fenster = inject(Fenster);
  protected readonly schmal = this.fenster.schmal;

  /** Hängt gerade eine Datei über der Karte? */
  protected readonly ueber = signal(false);

  /** Der Dateiname der Quelle, die gerade im Betrachter steht. */
  protected readonly aktiveDatei = computed(
    () => this.quellen().find((q) => q.id === this.aktiveQuelle())?.filename ?? '',
  );

  /** Anfang eines Wischers am Griff oder am Kopf der Blase. */
  private wischVon: number | null = null;

  /** Die angezeigte Seite. Der Betrachter schreibt hier ebenfalls hinein. */
  protected readonly seite = signal(1);
  protected readonly seitenzahl = signal(0);

  /** Die gewaehlte Zoomstufe. Sie bleibt beim Wechsel der Quelle stehen.
   *
   * `null` heisst: in die Breite eingepasst. So beginnt es auf schmalen
   * Geraeten, und so beginnt dort jede Fundstelle wieder. Bliebe die Stufe vom
   * Zoomen mit den Fingern stehen, waere die naechste abgeschnitten.
   */
  protected readonly zoom = linkedSignal<unknown, number | null>({
    source: () => this.schmal() && [this.alsSheet(), this.citation()],
    computation: (schmal) => (schmal ? null : 1),
  });
  /** Die Stufe, die der Betrachter beim Einpassen gemeldet hat. */
  protected readonly eingepassteStufe = signal(1);
  private readonly stufe = computed(() => this.zoom() ?? this.eingepassteStufe());
  protected readonly zoomProzent = computed(() => `${Math.round(this.stufe() * 100)} %`);
  protected readonly zoomZurueck = computed(() =>
    this.schmal() ? 'Auf die Breite einpassen' : 'Auf 100 % zurücksetzen',
  );
  /** Die naechsten Stufen darunter und darueber; an den Enden gibt es keine.
   *
   * Von der jetzigen Stufe aus gesucht und nicht abgezaehlt: Eingepasst oder mit
   * den Fingern gezoomt steht die Seite zwischen zwei Stufen. Was kaum abweicht,
   * zaehlt nicht, sonst aenderte der Klick von 49 auf 50 % sichtbar nichts.
   */
  protected readonly kleinere = computed(() =>
    ZOOMSTUFEN.filter((stufe) => stufe < this.stufe() * 0.95).at(-1),
  );
  protected readonly groessere = computed(() =>
    ZOOMSTUFEN.find((stufe) => stufe > this.stufe() * 1.05),
  );

  /** Hat der Nutzer in der Blase weitergeblaettert?
   *
   * Dann zaehlt die ganze Seite und nicht mehr die Fundstelle, auch wenn er auf
   * deren Seite zurueckkommt.
   */
  protected readonly geblaettert = linkedSignal({
    source: this.citation,
    computation: () => false,
  });

  /** Ist die Markierung der Fundstelle eingeblendet?
   *
   * Jede neue Fundstelle setzt den Wert auf `true` zurueck: Wer auf eine
   * Belegziffer klickt, will die Stelle sehen. Bliebe die Markierung aus,
   * saehe der Klick wirkungslos aus.
   */
  protected readonly markierungSichtbar = linkedSignal({
    source: this.citation,
    computation: () => true,
  });

  protected readonly statusText = statusText;
  protected readonly wiederholbar = wiederholbar;
  protected readonly ausweg = ausweg;
  protected readonly angabe = zeilenangabe;
  protected readonly phaseText = phaseText;
  protected readonly fortschritt = fortschritt;

  protected readonly bereite = computed(
    () => this.quellen().filter((q) => q.status === 'ready').length,
  );

  protected readonly gescheitert = computed(() =>
    this.quellen().filter((q) => q.status === 'failed'),
  );

  protected farbe(index: number, quelle: Source): string {
    return quelle.status === 'ready' ? quellenfarbe(index) : 'var(--border)';
  }

  /** Die Farbe der Quelle, die gerade im Betrachter steht.
   *
   * Sie faerbt die Markierung. Steht keine Quelle fest, bleibt es bei der
   * ersten Farbe -- dann gibt es auch keine Markierung zu faerben.
   */
  protected readonly aktiveFarbe = computed(() => {
    const index = this.quellen().findIndex((q) => q.id === this.aktiveQuelle());
    return quellenfarbe(index < 0 ? 0 : index);
  });

  protected readonly warnungTitel = computed(() => {
    const anzahl = this.gescheitert().length;
    return anzahl === 1
      ? '1 Quelle konnte nicht verarbeitet werden.'
      : `${anzahl} Quellen konnten nicht verarbeitet werden.`;
  });

  protected readonly leerTitel = computed(() =>
    this.bereite() > 0 ? 'Quelle auswählen' : 'Noch nichts zu lesen',
  );

  protected readonly leerText = computed(() =>
    this.bereite() > 0
      ? 'Wähle oben eine Quelle aus oder klicke in einer Antwort auf eine Belegziffer.'
      : 'Sobald ein PDF eingelesen ist, steht es hier zum Lesen bereit.',
  );

  /** Wie viele Quellen noch warten oder eingelesen werden. */
  private readonly inArbeit = computed(
    () => this.quellen().filter((q) => q.status !== 'ready' && q.status !== 'failed').length,
  );

  /**
   * Die Zeilen der Übersicht.
   *
   * Solange gearbeitet wird, **alle** Quellen, auch die fertigen: Eine Zeile,
   * die beim Fertigwerden verschwindet, macht aus der Übersicht eine Restliste,
   * und genau der Bearbeitungsstand ist dann nicht mehr abzulesen (E-38). Ist
   * nichts mehr in Arbeit, bleiben die gescheiterten übrig.
   */
  protected readonly uebersicht = computed(() =>
    this.inArbeit() > 0 ? this.quellen() : this.quellen().filter((q) => q.status === 'failed'),
  );

  /**
   * Mehrere Quellen in der Übersicht und keine unfertige ausdrücklich gewählt.
   *
   * Ohne sie griffe `imBlick` auf die **erste** unfertige zurück, und die
   * Fläche spräche nur über sie: Wer drei Dateien auf einmal einwirft, sähe die
   * übrigen nur als Reiter. Die Referenz sagt „Status sitzt an der Quelle selbst
   * … im PDF-Bereich, solange die **gewählte** Quelle nicht bereit ist" -- für
   * den Fall ohne Wahl trifft sie keine Aussage, und eine Liste ist die
   * einzige Antwort, die keine Datei verschweigt.
   *
   * Wählt der Nutzer eine der arbeitenden Quellen an, bekommt er wieder die
   * ausführliche Einzelansicht. Das ist dann wörtlich der Fall der Referenz.
   */
  protected readonly zeigtUebersicht = computed(() => {
    const gewaehlt = this.quellen().find((q) => q.id === this.aktiveQuelle());
    if (gewaehlt && gewaehlt.status !== 'ready') {
      return false;
    }
    return this.uebersicht().length > 1;
  });

  /** Überschrift über der Liste: nennt, wie viele noch arbeiten. */
  protected readonly mehrereTitel = computed(() => {
    const arbeiten = this.inArbeit();
    if (arbeiten === 0) {
      return 'Keine dieser Quellen konnte gelesen werden';
    }
    return arbeiten === 1 ? '1 Quelle wird verarbeitet' : `${arbeiten} Quellen werden verarbeitet`;
  });

  /** Der Satz unter der Überschrift: was sich mit den Fertigen schon tun lässt. */
  protected readonly mehrereText = computed(() => {
    const bereite = this.bereite() > 0;
    if (this.inArbeit() === 0) {
      // Hier kommt nichts mehr nach. „Sobald ein PDF bereit ist" waere ein
      // Versprechen, das niemand mehr einloest.
      const grund = 'Woran es lag, steht bei jeder Datei.';
      return bereite ? `${grund} Die übrigen kannst du oben öffnen.` : grund;
    }
    if (bereite) {
      return 'Was bereit ist, kannst du oben schon öffnen und dazu Fragen stellen.';
    }
    return 'Sobald ein PDF bereit ist, kannst du es oben öffnen, und es fließt in die Antworten ein.';
  });

  /**
   * Die Quelle, über die der Betrachter gerade etwas zu sagen hat.
   *
   * Die gewählte, wenn sie noch nicht lesbar ist -- sonst die erste, die noch
   * arbeitet oder gescheitert ist. Ohne diesen Rückfall bliebe die Fläche beim
   * ersten Upload leer: Gewählt ist dann nichts, weil es nichts Bereites zu
   * wählen gibt, und gerade dann will man sehen, dass etwas läuft.
   */
  protected readonly imBlick = computed(() => {
    const gewaehlt = this.quellen().find((q) => q.id === this.aktiveQuelle());
    if (gewaehlt && gewaehlt.status !== 'ready') {
      return gewaehlt;
    }
    return this.quellen().find((q) => q.status !== 'ready') ?? null;
  });

  protected ziehen(ereignis: DragEvent): void {
    // Ohne `preventDefault` öffnet der Browser die Datei im Tab, sobald sie
    // losgelassen wird -- und die Anwendung ist weg.
    ereignis.preventDefault();
    this.ueber.set(true);
  }

  protected fallengelassen(ereignis: DragEvent): void {
    ereignis.preventDefault();
    this.ueber.set(false);
    const dateien = Array.from(ereignis.dataTransfer?.files ?? []);
    if (dateien.length) {
      this.dateien.emit(dateien);
    }
  }

  /** Die abgeblendete Dateieingabe des leeren Zustands.
   *
   * Als Query, nicht per `querySelector`: Die Ablageflaeche haengt an einem
   * `@if`, steht also erst nach dem Rendern im Baum. Siehe die Warnung in
   * CLAUDE.md.
   */
  private readonly dateiwahl = viewChild<ElementRef<HTMLInputElement>>('dateiwahl');

  /** Oeffnet die Dateiauswahl des Betriebssystems. */
  protected auswahlOeffnen(): void {
    this.dateiwahl()?.nativeElement.click();
  }

  /** Nimmt die ausgewaehlten Dateien an und gibt die Eingabe wieder frei.
   *
   * Das Zuruecksetzen ist noetig, damit **dieselbe** Datei ein zweites Mal
   * gewaehlt werden kann: Ohne es bleibt der Wert stehen und `change` feuert
   * nicht noch einmal. Wichtig genug hier, weil ein erster Versuch an der
   * Groessengrenze oder am Dateityp scheitern kann.
   */
  protected gewaehlt(ereignis: Event): void {
    const eingabe = ereignis.target as HTMLInputElement;
    const dateien = Array.from(eingabe.files ?? []);
    eingabe.value = '';
    if (dateien.length) {
      this.dateien.emit(dateien);
    }
  }

  protected blaettern(schritt: number): void {
    const ziel = this.seite() + schritt;
    if (ziel >= 1 && ziel <= this.seitenzahl()) {
      this.seite.set(ziel);
      this.geblaettert.set(true);
    }
  }

  /** Springt zur eingetippten Seite, höchstens bis zur ersten oder letzten.
   *
   * Was keine ganze Zahl ist, ändert nichts. Das Feld wird danach in jedem
   * Fall von Hand gesetzt: Bleibt die Seite dieselbe, schreibt die Bindung
   * nicht noch einmal, und die 999 bliebe über Seite 318 stehen.
   */
  protected seiteUebernehmen(feld: HTMLInputElement): void {
    const eingabe = feld.value.trim();
    if (/^-?\d+$/.test(eingabe)) {
      this.seite.set(Math.max(1, Math.min(Number(eingabe), this.seitenzahl())));
    }
    feld.value = String(this.seite());
  }

  /** Escape im Seitenfeld: die Eingabe verwerfen und das Feld verlassen.
   *
   * Die Taste endet hier. Auf Dokumentebene beendet sie das Vollbild der
   * Karte, und Escape räumt immer nur eine Schicht ab (F-44).
   */
  protected eingabeVerwerfen(feld: HTMLInputElement, ereignis: Event): void {
    ereignis.stopPropagation();
    feld.value = String(this.seite());
    feld.blur();
  }

  /** Eine Zoomstufe groesser (1) oder kleiner (-1); an den Enden geschieht nichts. */
  protected zoomen(schritt: number): void {
    const ziel = schritt > 0 ? this.groessere() : this.kleinere();
    if (ziel !== undefined) {
      this.zoom.set(ziel);
    }
  }

  protected zoomZuruecksetzen(): void {
    this.zoom.set(this.schmal() ? null : 1);
  }

  protected markierungUmschalten(): void {
    this.markierungSichtbar.update((sichtbar) => !sichtbar);
  }

  /** Wischen an Griff und Kopf: hoch macht die Blase voll, runter verkleinert
   * sie und schließt sie aus der kleinen Höhe. Wörtlich das Verhalten der
   * Referenz, einschließlich der 40 Pixel, ab denen ein Wischer zählt.
   *
   * Nur Griff und Kopf, nicht die ganze Blase: Im Dokument darunter ist eine
   * senkrechte Bewegung ein Blättern und kein Befehl an die Blase.
   */
  protected wischStart(ereignis: TouchEvent): void {
    if (!this.alsSheet()) {
      return;
    }
    const ziel = ereignis.target as HTMLElement | null;
    this.wischVon = ziel?.closest('.sheet__grip, .sheet__head')
      ? ereignis.touches[0].clientY
      : null;
  }

  protected wischEnde(ereignis: TouchEvent): void {
    if (this.wischVon === null) {
      return;
    }
    const weg = ereignis.changedTouches[0].clientY - this.wischVon;
    this.wischVon = null;
    if (weg < -40) {
      if (!this.voll()) {
        this.sheetVollUmschalten.emit();
      }
    } else if (weg > 40) {
      if (this.voll()) {
        this.sheetVollUmschalten.emit();
      } else {
        this.sheetSchliessen.emit();
      }
    }
  }
}
