import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { NotebookListItem } from '../core/api-model';
import { Menue } from '../core/menue';
import { quellenfarbe, spektrum } from '../core/quellenfarbe';

/** Monatskuerzel wie in der Referenz ("12. Dez."). */
const MONATE = [
  'Jan.',
  'Feb.',
  'Mär.',
  'Apr.',
  'Mai',
  'Jun.',
  'Jul.',
  'Aug.',
  'Sep.',
  'Okt.',
  'Nov.',
  'Dez.',
];

/** So viele Dateinamen stehen auf der Karte; der Rest wird gezaehlt. */
const NAMEN_AUF_DER_KARTE = 2;

/**
 * Eine Notizbuch-Karte der Uebersicht. Markup und Klassen aus
 * `design-reference/uebersicht.html`.
 */
@Component({
  selector: 'app-notizbuch-karte',
  imports: [RouterLink, Menue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './notizbuch-karte.css',
  template: `
    <a
      class="card nb-card"
      [routerLink]="['/notizbuecher', notizbuch().id]"
      [attr.data-testid]="'notizbuch-' + notizbuch().id"
    >
      <div class="spectrum" [style.--spectrum]="streifen()"></div>
      <div class="nb-card__body">
        <div class="nb-card__top">
          <div>
            <h2 class="nb-card__name">{{ notizbuch().title }}</h2>
            <p class="nb-card__meta">{{ beschreibung() }}</p>
          </div>
          <app-menue
            [beschriftung]="'Optionen für ' + notizbuch().title"
            [pruefname]="'karte-menue-' + notizbuch().id"
          >
            <button
              class="menu__item"
              role="menuitem"
              type="button"
              [attr.data-testid]="'umbenennen-' + notizbuch().id"
              (click)="umbenennen.emit()"
            >
              <svg
                class="icon"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="M11 2.5 13.5 5 6 12.5H3.5V10L11 2.5Z" />
              </svg>
              Umbenennen
            </button>
            <div class="menu__sep" role="separator"></div>
            <button
              class="menu__item menu__item--danger"
              role="menuitem"
              type="button"
              [attr.data-testid]="'loeschen-' + notizbuch().id"
              (click)="loeschen.emit()"
            >
              <svg
                class="icon"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
              </svg>
              Notizbuch löschen
            </button>
          </app-menue>
        </div>
        @if (notizbuch().source_preview.length > 0) {
          <ul class="nb-card__files">
            @for (q of sichtbareQuellen(); track q.filename; let i = $index) {
              <li>
                <i class="dot" [style.--c]="punktfarbe(q.status, i)"></i
                ><span>{{ q.filename }}</span>
              </li>
            }
            @if (weitere() > 0) {
              <li class="more">+{{ weitere() }} weitere</li>
            }
          </ul>
        }
      </div>
    </a>
  `,
})
export class NotizbuchKarte {
  readonly notizbuch = input.required<NotebookListItem>();

  readonly umbenennen = output<void>();
  readonly loeschen = output<void>();

  protected readonly streifen = computed(() => spektrum(this.notizbuch().source_preview));

  protected readonly sichtbareQuellen = computed(() =>
    this.notizbuch().source_preview.slice(0, NAMEN_AUF_DER_KARTE),
  );

  /**
   * Wie viele PDFs die Karte nicht nennt.
   *
   * Gerechnet wird gegen `source_count`, nie gegen die Laenge der Vorschau:
   * Die Vorschau ist serverseitig gekuerzt, und bei einem Notizbuch mit
   * zweihundert PDFs stuende dort sonst "+3 weitere".
   */
  protected readonly weitere = computed(() =>
    Math.max(0, this.notizbuch().source_count - NAMEN_AUF_DER_KARTE),
  );

  protected readonly beschreibung = computed(() => {
    const anzahl = this.notizbuch().source_count;
    const pdfs = anzahl === 0 ? 'Noch kein PDF' : anzahl === 1 ? '1 PDF' : `${anzahl} PDFs`;
    return `${pdfs} · ${this.gefragt()}`;
  });

  /**
   * Eine Quellenfarbe bekommt eine PDF erst, wenn sie bereit ist -- so steht
   * es in der Zustandsreferenz. Vorher ist der Punkt grau.
   */
  protected punktfarbe(status: string, position: number): string {
    return status === 'ready' ? quellenfarbe(position) : 'var(--border)';
  }

  private gefragt(): string {
    const wert = this.notizbuch().last_question_at;
    if (!wert) {
      return 'Noch keine Frage';
    }
    const zeitpunkt = new Date(wert);
    if (Number.isNaN(zeitpunkt.getTime())) {
      return 'Noch keine Frage';
    }
    const heute = new Date();
    const gleicherTag =
      zeitpunkt.getFullYear() === heute.getFullYear() &&
      zeitpunkt.getMonth() === heute.getMonth() &&
      zeitpunkt.getDate() === heute.getDate();

    if (gleicherTag) {
      const stunde = String(zeitpunkt.getHours()).padStart(2, '0');
      const minute = String(zeitpunkt.getMinutes()).padStart(2, '0');
      return `Zuletzt gefragt: heute, ${stunde}:${minute}`;
    }
    return `Zuletzt gefragt: ${zeitpunkt.getDate()}. ${MONATE[zeitpunkt.getMonth()]}`;
  }
}
