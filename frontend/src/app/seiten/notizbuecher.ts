import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Api } from '../core/api';
import type { Notebook } from '../core/api-model';

/** Liste der eigenen Notizbücher: anlegen, umbenennen, löschen. */
@Component({
  selector: 'app-notizbuecher',
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './notizbuecher.css',
  template: `
    <h1>Meine Notizbücher</h1>

    <form class="neu" (ngSubmit)="anlegen()">
      <input
        name="titel"
        placeholder="Titel des neuen Notizbuchs"
        aria-label="Titel des neuen Notizbuchs"
        data-testid="neuer-titel"
        [(ngModel)]="neuerTitel"
      />
      <button type="submit" data-testid="anlegen" [disabled]="!neuerTitel.trim()">Anlegen</button>
    </form>

    @if (fehler()) {
      <p class="fehler" role="alert" data-testid="listenfehler">{{ fehler() }}</p>
    }

    @if (laedt()) {
      <p role="status">Wird geladen …</p>
    } @else if (notebooks().length === 0) {
      <p class="leer" data-testid="keine-notizbuecher">
        Noch kein Notizbuch. Oben eines anlegen und ein PDF hochladen.
      </p>
    } @else {
      <ul class="liste" data-testid="notizbuecher">
        @for (nb of notebooks(); track nb.id) {
          <li>
            @if (umbenennt() === nb.id) {
              <form class="umbenennen" (ngSubmit)="umbenennenBestaetigen(nb)">
                <input
                  name="titel"
                  aria-label="Neuer Titel"
                  data-testid="titel-eingabe"
                  [(ngModel)]="bearbeiteterTitel"
                />
                <button type="submit" data-testid="umbenennen-speichern">Speichern</button>
                <button type="button" (click)="umbenennt.set(null)">Abbrechen</button>
              </form>
            } @else {
              <a [routerLink]="['/notizbuecher', nb.id]" [attr.data-testid]="'notizbuch-' + nb.id">
                {{ nb.title }}
              </a>
              <span class="aktionen">
                <button type="button" (click)="umbenennenStarten(nb)" data-testid="umbenennen">
                  Umbenennen
                </button>
                <button type="button" class="gefahr" (click)="loeschen(nb)" data-testid="loeschen">
                  Löschen
                </button>
              </span>
            }
          </li>
        }
      </ul>
    }
  `,
})
export class Notizbuecher {
  private readonly api = inject(Api);

  protected readonly notebooks = signal<readonly Notebook[]>([]);
  protected readonly laedt = signal(true);
  protected readonly fehler = signal<string | null>(null);
  protected readonly umbenennt = signal<string | null>(null);
  protected neuerTitel = '';
  protected bearbeiteterTitel = '';

  /**
   * Der erste Listenabruf. `anlegen()` wartet ihn ab.
   *
   * Lehnt nie ab: `laden()` faengt seinen Fehler selbst und meldet ihn über
   * `fehler()`. Ein fehlgeschlagener Abruf darf das Anlegen nicht blockieren.
   */
  private readonly ersterAbruf: Promise<void>;

  constructor() {
    this.ersterAbruf = this.laden();
  }

  private async laden(): Promise<void> {
    this.laedt.set(true);
    try {
      this.notebooks.set(await this.api.notebooks());
      this.fehler.set(null);
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    } finally {
      this.laedt.set(false);
    }
  }

  protected async anlegen(): Promise<void> {
    const titel = this.neuerTitel.trim();
    if (!titel) {
      return;
    }
    try {
      // Der erste Listenabruf kann noch unterwegs sein: Das Formular steht
      // ausserhalb von `@if (laedt())` und ist sofort benutzbar. Seine Antwort
      // setzt die *ganze* Liste, und käme sie nach dem Anlegen zurück, hinge
      // das Ergebnis daran, in welcher Reihenfolge der Server antwortet --
      // entweder verschluckt sie das neue Notizbuch (Antwort älter als der
      // POST) oder sie enthält es schon und `anlegen()` stellt eine zweite
      // Zeile davor (Antwort jünger). Beides ist in der CI passiert, siehe
      // F-33. Deshalb erst den Abruf abwarten, dann anlegen.
      await this.ersterAbruf;
      const angelegt = await this.api.notebookAnlegen(titel);
      this.notebooks.set([angelegt, ...this.notebooks()]);
      this.neuerTitel = '';
      this.fehler.set(null);
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    }
  }

  protected umbenennenStarten(nb: Notebook): void {
    this.bearbeiteterTitel = nb.title;
    this.umbenennt.set(nb.id);
  }

  protected async umbenennenBestaetigen(nb: Notebook): Promise<void> {
    const titel = this.bearbeiteterTitel.trim();
    if (!titel) {
      return;
    }
    try {
      const geaendert = await this.api.notebookUmbenennen(nb.id, titel);
      this.notebooks.set(this.notebooks().map((x) => (x.id === nb.id ? geaendert : x)));
      this.umbenennt.set(null);
      this.fehler.set(null);
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    }
  }

  protected async loeschen(nb: Notebook): Promise<void> {
    // Loeschen nimmt Quellen, Verlauf und Belege mit - das sagt der Hinweis,
    // bevor es passiert. Rueckgaengig gibt es nicht.
    if (!confirm(`„${nb.title}" mit allen Quellen und dem Verlauf löschen?`)) {
      return;
    }
    try {
      await this.api.notebookLoeschen(nb.id);
      this.notebooks.set(this.notebooks().filter((x) => x.id !== nb.id));
      this.fehler.set(null);
    } catch (fehler) {
      this.fehler.set(this.text(fehler));
    }
  }

  private text(fehler: unknown): string {
    return fehler instanceof Error ? fehler.message : 'Unerwarteter Fehler.';
  }
}
