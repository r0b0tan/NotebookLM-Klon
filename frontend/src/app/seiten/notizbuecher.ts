import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';

import { Api } from '../core/api';
import type { Notebook, NotebookListItem } from '../core/api-model';
import { Dialog } from '../core/dialog';
import { Leer } from '../core/leer';
import { istVerbindungsfehler } from '../core/fehler';
import { Verbindung } from '../core/verbindung';
import { Toasts } from '../core/toasts';
import { NotizbuchKarte } from './notizbuch-karte';

/** Die Reihenfolgen des Auswahlfeldes. */
type Sortierung = 'bearbeitet' | 'name' | 'anzahl';

/**
 * Ein frisch angelegtes Notizbuch als Listeneintrag.
 *
 * `POST /api/notebooks` antwortet mit `NotebookOut`, ohne die Zusatzangaben
 * der Liste. Die werden hier nicht geraten, sondern stehen fest: Ein eben
 * angelegtes Notizbuch hat keine Quelle und keine Frage. Die Alternative
 * waere, nach dem Anlegen die ganze Liste neu zu holen -- und genau das
 * verbietet sich, weil die Antwort darauf das neue Notizbuch wieder aus der
 * Anzeige werfen koennte (F-33).
 */
function alsListeneintrag(nb: Notebook): NotebookListItem {
  return { ...nb, source_count: 0, source_preview: [], last_question_at: null };
}

/** Liste der eigenen Notizbücher: anlegen, umbenennen, löschen. */
@Component({
  selector: 'app-notizbuecher',
  imports: [Dialog, Leer, NotizbuchKarte],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notizbuecher.html',
  styleUrl: './notizbuecher.css',
})
export class Notizbuecher {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);

  protected readonly notebooks = signal<readonly NotebookListItem[]>([]);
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

  protected readonly suche = signal('');
  protected readonly sortierung = signal<Sortierung>('bearbeitet');

  protected readonly anlegenOffen = signal(false);
  protected readonly neuerTitel = signal('');
  protected readonly neuLeer = signal(false);

  protected readonly umbenennt = signal<NotebookListItem | null>(null);
  protected readonly bearbeiteterTitel = signal('');
  protected readonly umLeer = signal(false);

  protected readonly loescht = signal<NotebookListItem | null>(null);

  /**
   * Der erste Listenabruf. `anlegen()` wartet ihn ab.
   *
   * Lehnt nie ab: `laden()` faengt seinen Fehler selbst und meldet ihn über
   * `fehler()`. Ein fehlgeschlagener Abruf darf das Anlegen nicht blockieren.
   */
  private ersterAbruf: Promise<void>;

  constructor() {
    this.ersterAbruf = this.laden();

    // Eine gescheiterte Liste holt sich nach, sobald der Server wieder da ist.
    // Sonst raeumte „Erneut versuchen" oben nur das Banner weg, und darunter
    // stuende derselbe Knopf noch einmal.
    const rueckkehr = inject(Verbindung).rueckkehr;
    const bisher = rueckkehr();
    effect(() => {
      if (rueckkehr() !== bisher) {
        untracked(() => {
          if (this.fehler() && !this.laedt()) {
            this.erneutLaden();
          }
        });
      }
    });
  }

  /**
   * Die angezeigten Karten: gefiltert und sortiert.
   *
   * Beides im Browser, nicht im Server: Die Liste ist vollstaendig geladen,
   * und eine Suche, die nach jedem Tastendruck eine Anfrage stellt, waere
   * langsamer als eine, die auf schon vorhandenen Daten arbeitet.
   */
  protected readonly gefiltert = computed(() => {
    const suchbegriff = this.suche().trim().toLocaleLowerCase('de');
    const treffer = suchbegriff
      ? this.notebooks().filter((nb) => nb.title.toLocaleLowerCase('de').includes(suchbegriff))
      : [...this.notebooks()];

    switch (this.sortierung()) {
      case 'name':
        return treffer.sort((a, b) => a.title.localeCompare(b.title, 'de'));
      case 'anzahl':
        return treffer.sort((a, b) => b.source_count - a.source_count);
      default:
        // Die API liefert bereits nach `updated_at` absteigend. Nicht erneut
        // sortieren: Ein eben angelegtes Notizbuch steht vorn, obwohl sein
        // `updated_at` gleich alt ist wie das eines anderen -- ein Sortieren
        // koennte es wieder nach hinten schieben.
        return treffer;
    }
  });

  private async laden(): Promise<void> {
    this.laedt.set(true);
    try {
      this.notebooks.set(await this.api.notebooks());
      this.fehler.set(null);
    } catch (fehler) {
      this.fehler.set(
        istVerbindungsfehler(fehler)
          ? 'Die Notizbücher konnten nicht geladen werden.'
          : this.text(fehler),
      );
    } finally {
      this.laedt.set(false);
    }
  }

  protected erneutLaden(): void {
    this.ersterAbruf = this.laden();
  }

  // --- Anlegen -------------------------------------------------------------

  protected anlegenOeffnen(): void {
    this.neuerTitel.set('');
    this.neuLeer.set(false);
    this.anlegenOffen.set(true);
  }

  protected anlegenSchliessen(): void {
    this.anlegenOffen.set(false);
  }

  protected async anlegen(): Promise<void> {
    const titel = this.neuerTitel().trim();
    if (!titel) {
      this.neuLeer.set(true);
      return;
    }
    try {
      // Der erste Listenabruf kann noch unterwegs sein: Der Knopf "Neues
      // Notizbuch" steht ausserhalb von `@if (laedt())` und ist sofort
      // benutzbar. Die Antwort des Abrufs setzt die *ganze* Liste, und käme
      // sie nach dem Anlegen zurück, hinge das Ergebnis daran, in welcher
      // Reihenfolge der Server antwortet -- entweder verschluckt sie das neue
      // Notizbuch (Antwort älter als der POST) oder sie enthält es schon und
      // `anlegen()` stellt eine zweite Zeile davor (Antwort jünger). Beides
      // ist in der CI passiert, siehe F-33. Deshalb erst den Abruf abwarten,
      // dann anlegen.
      await this.ersterAbruf;
      const angelegt = await this.api.notebookAnlegen(titel);
      this.notebooks.set([alsListeneintrag(angelegt), ...this.notebooks()]);
      this.neuerTitel.set('');
      this.anlegenOffen.set(false);
      this.toasts.schliessenNach('anlegen');
      this.toasts.zeigen('Notizbuch angelegt', {
        art: 'erfolg',
        text: `„${angelegt.title}“`,
      });
    } catch (fehler) {
      this.toasts.zeigen('Anlegen fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: 'anlegen',
      });
    }
  }

  // --- Umbenennen ----------------------------------------------------------

  protected umbenennenOeffnen(nb: NotebookListItem): void {
    this.bearbeiteterTitel.set(nb.title);
    this.umLeer.set(false);
    this.umbenennt.set(nb);
  }

  protected umbenennenSchliessen(): void {
    this.umbenennt.set(null);
  }

  protected async umbenennenBestaetigen(nb: NotebookListItem): Promise<void> {
    const titel = this.bearbeiteterTitel().trim();
    if (!titel) {
      this.umLeer.set(true);
      return;
    }
    try {
      const geaendert = await this.api.notebookUmbenennen(nb.id, titel);
      // Nur den Titel uebernehmen: Die Antwort kennt die Zusatzangaben der
      // Liste nicht, und die haben sich beim Umbenennen nicht geaendert.
      this.notebooks.set(
        this.notebooks().map((x) => (x.id === nb.id ? { ...x, title: geaendert.title } : x)),
      );
      this.umbenennt.set(null);
      this.toasts.schliessenNach('umbenennen');
      this.toasts.zeigen('Notizbuch gespeichert', {
        art: 'erfolg',
        text: `„${geaendert.title}“`,
      });
    } catch (fehler) {
      this.toasts.zeigen('Umbenennen fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: 'umbenennen',
      });
    }
  }

  // --- Löschen -------------------------------------------------------------

  protected loeschenOeffnen(nb: NotebookListItem): void {
    this.loescht.set(nb);
  }

  protected loeschenSchliessen(): void {
    this.loescht.set(null);
  }

  protected async loeschenBestaetigen(nb: NotebookListItem): Promise<void> {
    try {
      await this.api.notebookLoeschen(nb.id);
      this.notebooks.set(this.notebooks().filter((x) => x.id !== nb.id));
      this.loescht.set(null);
      this.toasts.schliessenNach('loeschen');
      this.toasts.zeigen('Notizbuch gelöscht', { art: 'neutral', text: `„${nb.title}“` });
    } catch (fehler) {
      this.toasts.zeigen('Löschen fehlgeschlagen', {
        art: 'fehler',
        text: this.text(fehler),
        herkunft: 'loeschen',
      });
    }
  }

  private text(fehler: unknown): string {
    return fehler instanceof Error ? fehler.message : 'Unerwarteter Fehler.';
  }
}
