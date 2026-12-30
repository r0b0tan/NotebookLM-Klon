import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { SourceStatus } from '../core/api-model';
import { statusEtikett, statusKlasse } from './quellenstatus';

/**
 * Das Statuszeichen einer Quelle: Symbol und Wort, in der Farbe des Zustands.
 *
 * Eigener Baustein, weil dasselbe Zeichen an drei Stellen steht -- in der
 * Upload-Liste, in "Quellen verwalten" und am Reiter der Quellen-Karte. Die
 * vier Symbole dreimal ins Markup zu schreiben hiesse, sie dreimal zu pflegen.
 *
 * `display: contents` am Wirt: Das Zeichen ist in der Referenz ein `<span>`
 * innerhalb einer Zeile aus Gitter- oder Flex-Kindern. Ein zusaetzlicher Kasten
 * dazwischen waere selbst das Gitterkind, und `.src-status` saesse darin statt
 * in der Zeile.
 */
@Component({
  selector: 'app-statuszeichen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }
  `,
  template: `
    <span class="src-status src-status--{{ klasse() }}" [attr.data-testid]="pruefname()">
      @switch (klasse()) {
        @case ('processing') {
          <span class="spinner"></span>
        }
        @case ('ready') {
          <svg
            class="icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            aria-hidden="true"
          >
            <path d="m3 8 3 3 7-7" />
          </svg>
        }
        @case ('error') {
          <svg
            class="icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="6.5" />
            <path d="M8 4.5v4M8 11v.5" />
          </svg>
        }
        @default {
          <svg
            class="icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="6.5" />
            <path d="M8 5v3l2 1.5" />
          </svg>
        }
      }
      {{ etikett() }}
    </span>
  `,
})
export class Statuszeichen {
  readonly status = input.required<SourceStatus>();
  readonly pruefname = input<string | null>(null);

  protected readonly klasse = computed(() => statusKlasse(this.status()));
  protected readonly etikett = computed(() => statusEtikett(this.status()));
}
