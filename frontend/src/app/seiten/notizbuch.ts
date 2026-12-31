import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api } from '../core/api';
import { Banner } from '../core/banner';
import { Dialog, dialogOffen } from '../core/dialog';
import { Fenster } from '../core/fenster';
import { Krume } from '../core/krume';
import { istNichtGefunden, istVerbindungsfehler } from '../core/fehler';
import { Leer } from '../core/leer';
import { Verbindung } from '../core/verbindung';
import { Toasts } from '../core/toasts';
import { spektrum } from '../core/quellenfarbe';
import type { ApiCitation, Message, Notebook, Source } from '../core/api-model';
import type { Citation } from '../pdf/citation';
import { fehlschlagText } from './quellenstatus';
import { type Wortmeldung, gliedern } from './wortmeldung';
import { ChatKarte } from './chat-karte';
import { QuellenKarte } from './quellen-karte';
import { QuellenVerwalten } from './quellen-verwalten';
import { UploadDialog } from './upload-dialog';
import { Uploads } from './uploads';

/** Die beiden Karten der Ansicht. Die Namen sind zugleich ihre Element-IDs
 * (`#chat`, `#sources`), weil das globale Blatt sie so anspricht. */
type Bereich = 'chat' | 'sources';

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
 * etwa wenn ein Zaehler sich bewegt, aber nie ankommt. 15 Minuten ab Beginn
 * des Einlesens; die Zeit in der Warteschlange zaehlt nicht mit.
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
  imports: [
    Banner,
    ChatKarte,
    Dialog,
    Leer,
    QuellenKarte,
    QuellenVerwalten,
    RouterLink,
    UploadDialog,
  ],
  // Die Warteschlange gehoert diesem Notizbuch, nicht der Anwendung: Zwei
  // Notizbuecher teilen sich keine Uploads.
  providers: [Uploads],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Esc raeumt eine Schicht ab. Am Host und nicht an `document`, damit der
  // Horcher mit der Komponente verschwindet -- ein vergessener Horcher auf
  // `document` wuerde nach dem Verlassen der Seite weiterlaufen. Welche
  // Schicht gemeint ist, entscheidet `beiEscape()`.
  host: { '(document:keydown.escape)': 'beiEscape()' },
  templateUrl: './notizbuch.html',
  styleUrl: './notizbuch.css',
})
export class Notizbuch {
  /** Kommt aus der Route (withComponentInputBinding). */
  readonly id = input.required<string>();

  private readonly api = inject(Api);
  private readonly krume = inject(Krume);
  private readonly toasts = inject(Toasts);
  protected readonly uploads = inject(Uploads);

  protected readonly notebook = signal<Notebook | null>(null);
  protected readonly sources = signal<readonly Source[]>([]);
  protected readonly verlauf = signal<readonly Wortmeldung[]>([]);
  protected readonly laedt = signal(true);
  /**
   * Nur Zustaende, keine Ereignisse.
   *
   * Hier steht, was **weiterhin gilt** -- die Liste liess sich nicht laden,
   * die Verarbeitung steht. Was einmal passiert ist, meldet ein Toast und
   * nicht dieses Banner: Beides in einem Signal hiess, dass ein geglueckter
   * Umbenennen-Versuch die Meldung ueber eine nicht geladene Liste
   * mitloeschte.
   */
  protected readonly fehler = signal<string | null>(null);
  /**
   * Das Notizbuch gibt es nicht (mehr).
   *
   * Eigener Zustand und kein `fehler`: Neben einem Banner bleibt die Ansicht
   * stehen, und alles, was sie anbietet, scheiterte hier (F-54).
   */
  protected readonly fehlt = signal(false);
  protected readonly fragt = signal(false);

  /** Welcher Dialog offen ist. Hoechstens einer, deshalb kein Stapel. */
  protected readonly uploadOffen = signal(false);
  protected readonly verwaltenOffen = signal(false);
  /** Die Quelle, die gerade umbenannt oder entfernt werden soll. */
  protected readonly umbenennenZiel = signal<Source | null>(null);
  protected readonly entfernenZiel = signal<Source | null>(null);
  protected readonly neuerName = signal('');
  protected readonly nameLeer = signal(false);

  protected readonly pdfUrl = signal<string | null>(null);
  private readonly fenster = inject(Fenster);
  protected readonly schmal = this.fenster.schmal;

  protected readonly citation = signal<Citation | null>(null);

  /* --- Mobil ------------------------------------------------------------
   * Auf schmalen Geräten steht ein Bereich zur Zeit da, und die Fundstelle
   * kommt als Blase über den Chat. */

  /** Welcher Bereich gerade gewählt ist. Steuert `data-view` am Arbeitsbereich
   * und die Auswahl im Umschalter. */
  protected readonly ansicht = signal<'chat' | 'sources'>('chat');
  /** Hat der Nutzer eine Fundstelle aufgeschlagen? */
  private readonly sheetGewuenscht = signal(false);

  /** Liegt die Fundstelle gerade als Blase über dem Chat?
   *
   * Die Breite steht hier **und** im Aufruf, und das sind zwei verschiedene
   * Fragen. Hier: Wird das Fenster breit, während die Blase steht, muss sie
   * verschwinden — die Klasse `sheet` in einem breiten Fenster setzt
   * `styles.css` auf `display: none`, die Quellenkarte wäre schlicht weg.
   * Dort: Ein Beleg, der am breiten Fenster angeklickt wurde, darf keine
   * Blase vormerken, die beim Verkleinern von selbst aufspringt und den
   * Umschalter verdeckt.
   *
   * In der Vorlage steht die Frage dagegen **nicht** mehr: Dort war sie
   * überzählig und machte die Gegenprobe hohl — F-45.
   */
  protected readonly sheetOffen = computed(() => this.schmal() && this.sheetGewuenscht());
  protected readonly sheetVoll = signal(false);
  /** Zu welcher Wortmeldung gehört die Fundstelle in der Blase? */
  private readonly sheetWortmeldung = signal<string | null>(null);

  /** Die Blase zeigt die Karte — also darf der Arbeitsbereich sie nicht
   * ausblenden. `data-view` fällt dafür weg, statt eine eigene Regel
   * danebenzustellen: Ohne das Attribut greift keine der beiden
   * Ausblendregeln der Referenz, der Chat füllt die Spalte und die Blase
   * liegt fest darüber. */
  protected readonly datenAnsicht = computed(() => (this.sheetOffen() ? null : this.ansicht()));

  /** Die Belege der Antwort, zu der die Blase gehört, ohne die entfernter Quellen. */
  private readonly sheetBelege = computed<readonly ApiCitation[]>(() => {
    const belege = this.verlauf().find((w) => w.id === this.sheetWortmeldung())?.belege ?? [];
    const quellen = new Set(this.sources().map((q) => q.id));
    return belege.filter((b) => quellen.has(b.source_id));
  });

  protected readonly fundstelleGesamt = computed(() => this.sheetBelege().length);

  protected readonly fundstelleNummer = computed(() => {
    const marke = this.aktiverBeleg();
    const treffer = this.sheetBelege().findIndex(
      (b) => `${this.sheetWortmeldung()}-${b.marker}` === marke,
    );
    return treffer < 0 ? null : treffer + 1;
  });
  protected readonly aktiverBeleg = signal<string | null>(null);
  /** Quelle, deren Datei im Betrachter steht. */
  protected readonly aktiveQuelle = signal<string | null>(null);
  protected readonly frage = signal('');

  protected readonly bereiteQuellen = computed(
    () => this.sources().filter((q) => q.status === 'ready').length,
  );
  private readonly laedtHoch = computed(() => this.uploads.laeuft());

  /** Wird noch etwas hochgeladen oder eingelesen?
   *
   * Der Upload zaehlt mit: Eine kleine Datei ist fertig eingelesen, bevor eine
   * grosse ueberhaupt beim Server ist. In der Quellenliste steht dann nur die
   * fertige, und es saehe aus, als waere alles getan.
   */
  private readonly inArbeit = computed(
    () =>
      this.laedtHoch() ||
      this.sources().some((q) => q.status === 'pending' || q.status === 'processing'),
  );
  protected readonly kannFragen = computed(() => this.bereiteQuellen() > 0 && !this.fragt());

  /** Welche Karte zur Leiste eingeklappt ist - hoechstens eine.
   *
   * Der Wert steht als `data-collapsed` am `.workspace` und entscheidet dort
   * ueber die Spaltenbreiten; dieselbe Angabe setzt `is-collapsed` an der
   * betroffenen Karte. Beides aus einem Signal, weil beides immer zusammen
   * gelten muss: Eine schmale Spalte mit vollem Inhalt waere abgeschnitten,
   * voller Inhalt in schmaler Spalte unlesbar.
   */
  protected readonly eingeklappt = signal<Bereich | null>(null);

  /** Welche Karte im Vollbild steht - ebenfalls hoechstens eine. */
  protected readonly vollbild = signal<Bereich | null>(null);

  /**
   * Der Spektrum-Streifen der Karten und der Balken jeder Antwort.
   *
   * Dieselbe Rechnung wie auf der Uebersichtskarte, damit ein Notizbuch in der
   * Liste und in der Ansicht denselben Streifen traegt. Grau, solange keine
   * Quelle bereit ist - er faerbt sich mit der ersten.
   */
  protected readonly spektrum = computed(() => spektrum(this.sources()));

  /**
   * Quellen, zu denen es etwas zu sagen gibt.
   *
   * Bereite Quellen stehen nicht darunter: Ihr Reiter nennt den Namen, die
   * Statuszeile im Kartenkopf die Zahl. Eine Zeile "bereit" fuer jede fertige
   * Datei waere eine Liste, die genau dann am laengsten ist, wenn sie am
   * wenigsten zu melden hat.
   */
  protected readonly zuMelden = computed(() => this.sources().filter((q) => q.status !== 'ready'));

  constructor() {
    // Eine frisch angelegte Quelle kommt aus der Warteschlange herein. Sie
    // gehoert in die Liste und braucht eine Statusabfrage - das Einlesen
    // laeuft im Backend als Hintergrundaufgabe, und ihr Status ist die
    // einzige Verbindung dorthin.
    this.uploads.beiNeuerQuelle = (quelle) => {
      this.sources.set([...this.sources(), quelle]);
      void this.verarbeitungAbwarten(quelle.id);
    };
    this.uploads.beiFehlendemNotizbuch = (id) => this.alsFehlendZeigen(id);

    // Effekt statt Konstruktor: Routen-Eingaben sind im Konstruktor noch nicht
    // gesetzt, `this.id()` liefert dort nichts. Der Effekt laeuft, sobald die
    // Eingabe steht - und erneut, wenn in ein anderes Notizbuch gewechselt
    // wird, ohne dass die Komponente dafuer neu erzeugt werden muss.
    effect(() => {
      const id = this.id();
      this.zuruecksetzen();
      void this.laden(id);
    });

    // Scheitert der letzte Upload oder wird er abgebrochen, arbeitet nichts
    // mehr -- aber es fragt auch niemand mehr einen Status ab, der das
    // Oeffnen sonst anstoesst.
    effect(() => {
      if (!this.laedtHoch()) {
        untracked(() => this.automatischWaehlen());
      }
    });

    // Ist der Server nach einem Ausfall wieder da, wird nachgeholt, was
    // liegengeblieben ist. Ohne das stuende ein Dokument fuer immer auf „wird
    // verarbeitet": Nach drei Fehlschlaegen fragt niemand mehr nach.
    const rueckkehr = inject(Verbindung).rueckkehr;
    const bisher = rueckkehr();
    effect(() => {
      if (rueckkehr() !== bisher) {
        untracked(() => this.nachholen());
      }
    });

    // Der Schleier hinter einer Vollbildkarte. Er haengt am `body`, weil das
    // globale Blatt ihn dort erzeugt (`body.has-fullscreen::after`) -- eine
    // Karte kann keinen Schleier ueber ihre eigenen Grenzen hinaus zeichnen.
    // Die einzige Stelle, an der diese Ansicht ausserhalb ihres eigenen
    // Markups arbeitet.
    effect((aufraeumen) => {
      const an = this.vollbild() !== null;
      document.body.classList.toggle('has-fullscreen', an);
      aufraeumen(() => document.body.classList.remove('has-fullscreen'));
    });

    // Der Titel in der Kopfleiste. Beim Verlassen weggeraeumt, sonst stuende
    // er noch in der Uebersicht.
    effect((aufraeumen) => {
      this.krume.setzen(this.notebook()?.title ?? null);
      aufraeumen(() => this.krume.setzen(null));
    });
  }

  /** Einklappen ist ein Umschalter: Derselbe Knopf klappt wieder aus. */
  protected einklappenUmschalten(bereich: Bereich): void {
    this.eingeklappt.set(this.eingeklappt() === bereich ? null : bereich);
    // Eingeklappt und zugleich im Vollbild ergibt keinen Zustand, den jemand
    // sehen will: ein 64 Pixel breiter Streifen ueber dem halben Bildschirm.
    if (this.vollbild() === bereich) {
      this.vollbild.set(null);
    }
  }

  protected vollbildUmschalten(bereich: Bereich): void {
    this.vollbild.set(this.vollbild() === bereich ? null : bereich);
    if (this.eingeklappt() === bereich) {
      this.eingeklappt.set(null);
    }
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
    this.fehlt.set(false);
  }

  /** Raeumt die Ansicht ab und laesst nur den Weg zur Uebersicht.
   *
   * Dialoge und Vollbild gehen mit: Der Schleier haengt am `body` und laege
   * sonst weiter ueber der Seite, und ein vorgemerkter Dialog ginge im
   * naechsten Notizbuch von selbst wieder auf. Uploads enden ebenfalls, denn
   * mit dem Dialog verschwinden die Knoepfe, die sie anhalten koennten.
   */
  private alsFehlendZeigen(id: string): void {
    if (id !== this.id()) {
      return;
    }
    this.zuruecksetzen();
    this.uploadOffen.set(false);
    this.uploads.verwerfen();
    this.verwaltenOffen.set(false);
    this.umbenennenZiel.set(null);
    this.entfernenZiel.set(null);
    this.vollbild.set(null);
    this.fehlt.set(true);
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
      if (istNichtGefunden(fehler)) {
        this.alsFehlendZeigen(id);
        return;
      }
      // Bei unterbrochener Verbindung steht der Satz schon oben im
      // Verbindungsbanner. Hier kommt nur dazu, was dort nicht steht:
      // welche Aufgabe dieser Seite liegengeblieben ist.
      this.fehler.set(
        istVerbindungsfehler(fehler)
          ? 'Das Notizbuch konnte nicht geladen werden.'
          : this.text(fehler),
      );
    } finally {
      this.laedt.set(false);
    }

    this.offeneAbwarten();
    this.automatischWaehlen();
  }

  /** Fragt den Stand aller Quellen ab, an denen noch gearbeitet wird.
   *
   * Nach einem Neuladen laeuft das Einlesen im Backend weiter, die Oberflaeche
   * wusste davon aber nichts mehr: Das Abfragen haengte am Upload-Vorgang, und
   * den gab es in dieser Sitzung nicht. Die Quelle stand dann dauerhaft auf
   * "wird verarbeitet", bis jemand von sich aus noch einmal neu lud.
   */
  private offeneAbwarten(): void {
    for (const quelle of this.sources()) {
      if (quelle.status === 'pending' || quelle.status === 'processing') {
        void this.verarbeitungAbwarten(quelle.id);
      }
    }
  }

  /** Nach einem Ausfall: laden, was nicht ankam, sonst weiterfragen. */
  private nachholen(): void {
    if (this.laedt()) {
      return;
    }
    if (this.notebook() === null) {
      void this.laden(this.id());
    } else {
      this.offeneAbwarten();
    }
  }

  /** Zeigt das Dokument ungefragt, solange die Wahl eindeutig ist.
   *
   * Bei genau einer bereiten Quelle gibt es nichts zu entscheiden - dann soll
   * man den Inhalt sehen, ohne erst klicken zu muessen. Bei mehreren wird
   * nicht geraten: Jede Datei, die hier automatisch aufginge, waere ein
   * vollstaendiger Download, den niemand verlangt hat.
   *
   * Und erst, wenn nichts mehr arbeitet (E-38): Solange noch Dokumente
   * eingelesen werden, bleibt die Uebersicht stehen. Ein Sprung in das erste
   * fertige naehme dem Nutzer den Blick auf alle anderen.
   */
  private automatischWaehlen(): void {
    if (this.aktiveQuelle() || this.inArbeit()) {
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
    try {
      const quelle = await this.api.quelleErneutVerarbeiten(sourceId);
      this.sources.set(this.sources().map((q) => (q.id === sourceId ? quelle : q)));
      this.toasts.schliessenNach(`erneut-${sourceId}`);
      await this.verarbeitungAbwarten(sourceId);
    } catch (fehler) {
      this.toasts.zeigen('Erneutes Verarbeiten fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: `erneut-${sourceId}`,
      });
    }
  }

  private zuWortmeldung(nachricht: Message): Wortmeldung {
    return {
      id: nachricht.id,
      rolle: nachricht.role,
      text: nachricht.content,
      bloecke: nachricht.role === 'user' ? [] : gliedern(nachricht.content, nachricht.citations),
      belege: nachricht.citations,
    };
  }

  // --- Quellen -------------------------------------------------------------

  /**
   * Nimmt gewaehlte oder gezogene Dateien an.
   *
   * Die Groessengrenze kommt vom Backend, nicht aus dem Bundle. Ist sie nicht
   * zu bekommen, wird **nicht** abgelehnt: Eine geratene Grenze wiese im
   * Zweifel eine Datei ab, die durchgegangen waere. Dann entscheidet das
   * Backend, so wie vor Paket 3 auch.
   */
  protected async dateienAnnehmen(dateien: File[]): Promise<void> {
    if (!dateien.length) {
      return;
    }
    this.uploadOffen.set(true);
    let grenze = Number.POSITIVE_INFINITY;
    try {
      grenze = (await this.api.grenzen()).max_upload_bytes;
    } catch {
      // Absichtlich stumm: Der Upload laeuft trotzdem, und ein Banner ueber
      // eine nicht abrufbare Konfiguration hilft dem Nutzer hier nicht.
    }
    if (this.fehlt()) {
      return;
    }
    this.uploads.annehmen(this.id(), dateien, grenze);
  }

  /** Schliesst den Upload-Dialog. Laufendes laeuft weiter. */
  protected uploadSchliessen(): void {
    this.uploadOffen.set(false);
    // Erledigte Zeilen wegraeumen, damit der Dialog beim naechsten Oeffnen
    // nicht mit dem Protokoll des letzten Mals beginnt.
    this.uploads.leeren();
  }

  // --- Umbenennen, Entfernen, Herunterladen --------------------------------

  protected umbenennenOeffnen(quelle: Source): void {
    this.umbenennenZiel.set(quelle);
    this.neuerName.set(quelle.filename);
    this.nameLeer.set(false);
  }

  protected async umbenennenSpeichern(): Promise<void> {
    const ziel = this.umbenennenZiel();
    const name = this.neuerName().trim();
    if (!ziel) {
      return;
    }
    // Erst trimmen, dann pruefen - dieselbe Reihenfolge wie im Backend und in
    // der Tabelle. Ein Name aus Leerzeichen ist leer (F-38).
    if (!name) {
      this.nameLeer.set(true);
      return;
    }
    this.umbenennenZiel.set(null);
    try {
      const neu = await this.api.quelleUmbenennen(ziel.id, name);
      this.sources.set(this.sources().map((q) => (q.id === neu.id ? neu : q)));
      this.toasts.schliessenNach('quelle-umbenennen');
      this.toasts.zeigen('Quelle gespeichert', { art: 'erfolg', text: `„${neu.filename}“` });
    } catch (fehler) {
      this.toasts.zeigen('Umbenennen fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: 'quelle-umbenennen',
      });
    }
  }

  protected async entfernenBestaetigen(): Promise<void> {
    const ziel = this.entfernenZiel();
    if (!ziel) {
      return;
    }
    this.entfernenZiel.set(null);
    try {
      await this.api.quelleEntfernen(ziel.id);
      this.sources.set(this.sources().filter((q) => q.id !== ziel.id));
      // Stand die entfernte Quelle im Betrachter, zeigt er jetzt auf eine
      // Datei, die es nicht mehr gibt.
      if (this.aktiveQuelle() === ziel.id) {
        this.aktiveQuelle.set(null);
        this.pdfUrl.set(null);
        this.citation.set(null);
        this.aktiverBeleg.set(null);
      }
      this.dateiUrls.delete(ziel.id);
      this.toasts.schliessenNach('quelle-entfernen');
      this.toasts.zeigen('Quelle entfernt', { art: 'neutral', text: ziel.filename });
      this.automatischWaehlen();
    } catch (fehler) {
      this.toasts.zeigen('Entfernen fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: 'quelle-entfernen',
      });
    }
  }

  /**
   * Laedt die Datei herunter.
   *
   * Ueber eine eigens erzeugte Signed URL mit `Content-Disposition`, nicht
   * ueber die gemerkte des Betrachters: Jene zeigt die Datei an. Der Anker
   * wird im Code erzeugt und gleich wieder weggeworfen - ein dauerhafter Link
   * im Markup traege eine URL, die nach fuenf Minuten ablaeuft.
   */
  protected async herunterladen(quelle: Source): Promise<void> {
    try {
      const { url } = await this.api.dateiUrl(quelle.id, true);
      const anker = document.createElement('a');
      anker.href = url;
      anker.download = quelle.filename;
      anker.rel = 'noopener';
      anker.click();
    } catch (fehler) {
      this.toasts.zeigen('Herunterladen fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: `herunterladen-${quelle.id}`,
      });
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
        // Wer wartet, steht nicht: Das Backend liest ein Dokument nach dem
        // anderen ein, und hinter grossen Berichten dauert das Minuten. Die
        // Geduld beginnt erst mit dem Einlesen. Endlos wird die Schleife
        // dadurch nicht -- hat der Server die Quelle verloren, etwa durch
        // einen Neustart, setzt er sie nach seiner Frist selbst auf `failed`.
        if (quelle.status === 'pending') {
          versuch = 0;
          stillstand = 0;
        }
        if (quelle.status === 'failed') {
          // Warnung, nicht Fehler: Den **Zustand** traegt die Quellenkarte --
          // der Reiter, der Betrachter und das Banner, das alle betroffenen
          // Dateien nennt. Der Toast ist nur die Nachricht, dass es gerade
          // passiert ist, und darf deshalb gehen. Noetig ist er trotzdem:
          // Nach einer Minute Wartezeit wechselt sonst nur ein Wort in der
          // Liste, und genau das wird uebersehen.
          this.toasts.zeigen('Eine Quelle konnte nicht gelesen werden', {
            art: 'warnung',
            text: this.fehlschlagText(quelle),
            herkunft: `quelle-${quelle.id}`,
          });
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
          // Anders als beim Laden steht hier kein eigener Satz: Der Inhalt
          // der Seite ist da, nur sein Stand altert. Das Verbindungsbanner
          // sagt bereits, dass gerade nichts geht, und raeumt sich beim
          // naechsten geglueckten Aufruf selbst weg.
          this.fehler.set(istVerbindungsfehler(fehler) ? null : this.text(fehler));
          return;
        }
      }
      await new Promise((fertig) => setTimeout(fertig, POLL_MS));
    }
    this.fehler.set(
      'Die Verarbeitung dauert ungewöhnlich lange. Bitte die Seite später neu laden.',
    );
  }

  /** Der Zusatz unter dem Toasttitel: was war, und was nun zu tun ist.
   *
   * Die einzige Weiterleitung, die hier bleibt: Seit der Fortschritt in der
   * Quellen-Karte steht, braucht diese Vorlage die uebrigen Texte nicht mehr.
   */
  private readonly fehlschlagText = fehlschlagText;

  // --- Fragen --------------------------------------------------------------

  protected async fragen(inhalt: string): Promise<void> {
    if (!inhalt || !this.kannFragen()) {
      return;
    }
    this.fragt.set(true);
    const notizbuch = this.id();

    // Die eigene Frage sofort anzeigen, damit die Oberflaeche nicht fuer die
    // Dauer des Modellaufrufs stumm wirkt. Die endgueltige Fassung kommt
    // gleich darauf vom Server.
    const vorlaeufig: Wortmeldung = {
      id: `vorlaeufig-${Date.now()}`,
      rolle: 'user',
      text: inhalt,
      bloecke: [],
      belege: [],
    };
    this.verlauf.set([...this.verlauf(), vorlaeufig]);
    this.frage.set('');

    try {
      await this.api.fragen(this.id(), inhalt);
      // Verlauf vom Server holen statt lokal zusammenzusetzen: Dann steht hier
      // genau das, was nach einem Neuladen auch wieder erscheint. Ein lokal
      // gepflegter Verlauf koennte davon abweichen, ohne dass es auffaellt.
      const messages = await this.api.messages(this.id());
      this.verlauf.set(messages.map((m) => this.zuWortmeldung(m)));
      // Der zweite Versuch hat geklappt -- die Meldung ueber den ersten darf
      // nicht stehen bleiben.
      this.toasts.schliessenNach('frage');
    } catch (fehler) {
      if (istNichtGefunden(fehler)) {
        this.alsFehlendZeigen(notizbuch);
        return;
      }
      this.verlauf.set(this.verlauf().filter((w) => w.id !== vorlaeufig.id));
      this.frage.set(inhalt);
      this.toasts.zeigen('Frage fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: 'frage',
      });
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

    // Auf schmalen Geraeten kommt die Fundstelle als Blase ueber den Chat,
    // auf breiten scrollt die Markierung in den Blick -- so die Referenz.
    // Die Blase oeffnet sich hier und nicht erst, wenn das PDF da ist: Sonst
    // sieht der Nutzer nach dem Tippen eine Weile gar nichts.
    this.sheetWortmeldung.set(wortmeldungId);
    if (this.schmal()) {
      this.sheetVoll.set(false);
      this.sheetGewuenscht.set(true);
    }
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
      this.toasts.zeigen('Fundstelle lässt sich nicht öffnen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: 'beleg',
      });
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
      this.toasts.zeigen('Quelle lässt sich nicht öffnen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: `quelle-oeffnen-${sourceId}`,
      });
    }
  }

  private text(fehler: unknown): string {
    return fehler instanceof Error ? fehler.message : 'Unerwarteter Fehler.';
  }

  /* --- Mobil ------------------------------------------------------------ */

  protected ansichtWaehlen(bereich: Bereich): void {
    this.ansicht.set(bereich);
  }

  protected sheetSchliessen(): void {
    this.sheetGewuenscht.set(false);
    this.sheetVoll.set(false);
  }

  /** Eine Fundstelle vor oder zurueck, rundherum -- wie in der Referenz. */
  protected async fundstelleSchritt(richtung: number): Promise<void> {
    const belege = this.sheetBelege();
    const wortmeldung = this.sheetWortmeldung();
    const jetzt = this.fundstelleNummer();
    if (!wortmeldung || belege.length < 2 || jetzt === null) {
      return;
    }
    const naechste = (jetzt - 1 + richtung + belege.length) % belege.length;
    await this.belegOeffnen(belege[naechste], wortmeldung);
  }

  /** Escape raeumt genau eine Schicht ab, und zwar die oberste.
   *
   * Von oben nach unten: ein Dialog meldet sich selbst (`core/dialog.ts`),
   * darunter die Blase der Fundstelle, darunter das Vollbild einer Karte.
   *
   * Dass der Dialog hier ueberhaupt vorkommt, ist der Kern von F-44: Vorher
   * schloss dieselbe Taste das Kartenvollbild **zusaetzlich** zum Dialog --
   * der Nutzer macht einen Dialog zu und findet die Karte verkleinert vor,
   * ohne je danach gefragt zu haben.
   */
  protected beiEscape(): void {
    if (dialogOffen()) {
      return;
    }
    if (this.sheetOffen()) {
      this.sheetSchliessen();
      return;
    }
    this.vollbild.set(null);
  }
}
