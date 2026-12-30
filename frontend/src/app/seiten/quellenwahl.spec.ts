import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, Source } from '../core/api-model';
import { Fenster } from '../core/fenster';
import { Notizbuch } from './notizbuch';

/**
 * Welche Quelle im Betrachter steht.
 *
 * Bei genau einer bereiten Quelle zeigt die Anwendung sie ungefragt; bei
 * mehreren wartet sie auf eine Entscheidung, statt eine Datei herunterzuladen,
 * die niemand verlangt hat. Dazwischen liegt der Reiterwechsel.
 *
 * Diese Datei ist nachtraeglich entstanden: Der ganze Mehrquellen-Fall hatte
 * keinen Test. Er lief von Anfang an und fiel deshalb nie auf -- geprueft war
 * bisher nur die Einfaerbung der Reiter, nicht, was ein Klick darauf bewirkt.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Zwei Quellen',
  created_at: '2026-12-28T10:00:00Z',
  updated_at: '2026-12-28T10:00:00Z',
};

function quelle(felder: Partial<Source> = {}): Source {
  return {
    id: 'q-1',
    notebook_id: 'nb-1',
    filename: 'erste.pdf',
    status: 'ready',
    error_code: null,
    page_count: 3,
    byte_size: 4000,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-28T10:00:00Z',
    ...felder,
  };
}

const ZWEITE = quelle({ id: 'q-2', filename: 'zweite.pdf', page_count: 2 });

class ApiDouble {
  /** Jede Quelle, fuer die eine Datei-URL geholt wurde -- in der Reihenfolge. */
  readonly geholt: string[] = [];

  constructor(private readonly quellen: readonly Source[]) {}

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([...this.quellen]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  source(id: string): Promise<Source> {
    return Promise.resolve(this.quellen.find((q) => q.id === id) ?? this.quellen[0]);
  }
  dateiUrl(id: string): Promise<{ url: string }> {
    this.geholt.push(id);
    return Promise.resolve({ url: `blob:${id}` });
  }
}

type Fixture = ComponentFixture<Notizbuch>;

async function beruhigen(fixture: Fixture): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function aufbauen(quellen: readonly Source[]): Promise<{ fixture: Fixture; api: ApiDouble }> {
  const api = new ApiDouble(quellen);
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: api },
    ],
  });
  TestBed.inject(Fenster).setzenFuerTest(false);
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await beruhigen(fixture);
  await beruhigen(fixture);
  return { fixture, api };
}

/** Erhebt die Reiterleiste **in einem Zug** (F-39): Quelle, Auswahl, Sperre.
 *
 * Erkannt wird die Quelle an ihrer Kennung, nicht am Text: Im Reiter steht
 * neben dem Dateinamen noch der Status fuer Vorlesehilfen.
 */
function reiter(fixture: Fixture): Array<{ id: string; gewaehlt: boolean; gesperrt: boolean }> {
  const knoepfe = fixture.nativeElement.querySelectorAll(
    '.src-tab:not(.src-tab--add)',
  ) as NodeListOf<HTMLButtonElement>;
  return [...knoepfe].map((k) => ({
    id: k.getAttribute('data-testid')!.replace('quelle-', ''),
    gewaehlt: k.getAttribute('aria-selected') === 'true',
    gesperrt: k.disabled,
  }));
}

function leerTitel(fixture: Fixture): string | null {
  return fixture.nativeElement.querySelector('.viewer .empty__title')?.textContent?.trim() ?? null;
}

/** Die Zeilen der Liste fuer mehrere unfertige Quellen, in einem Zug erhoben. */
function zeilen(fixture: Fixture): Array<{ id: string; name: string; erneut: boolean }> {
  const liste = fixture.nativeElement.querySelector('[data-testid="mehrere-liste"]');
  if (!liste) {
    return [];
  }
  return [...liste.querySelectorAll('.src-row')].map((zeile: Element) => {
    const id = zeile.getAttribute('data-testid')!.replace('stand-', '');
    return {
      id,
      name: zeile.querySelector('.src-row__name')!.textContent!.trim(),
      erneut: zeile.querySelector(`[data-testid="stand-erneut-${id}"]`) !== null,
    };
  });
}

describe('Welche Quelle im Betrachter steht', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  describe('bei genau einer bereiten Quelle', () => {
    it('zeigt sie ungefragt', async () => {
      const { fixture, api } = await aufbauen([quelle()]);

      expect(api.geholt).toEqual(['q-1']);
      expect(reiter(fixture)).toEqual([{ id: 'q-1', gewaehlt: true, gesperrt: false }]);
    });

    it('wartet damit, solange noch eine andere arbeitet', async () => {
      // Bis E-38 ging sie sofort auf. Dann war nicht mehr zu sehen, wie weit
      // die uebrigen sind -- siehe `uebersicht-einlesen.spec.ts`.
      const { fixture, api } = await aufbauen([quelle(), quelle({ id: 'q-2', status: 'pending' })]);

      expect(api.geholt).toEqual([]);
      expect(reiter(fixture)).toEqual([
        { id: 'q-1', gewaehlt: false, gesperrt: false },
        { id: 'q-2', gewaehlt: false, gesperrt: true },
      ]);
    });
  });

  describe('bei mehreren bereiten Quellen', () => {
    it('waehlt keine von sich aus und laedt auch keine herunter', async () => {
      // Jede Datei, die hier ungefragt aufginge, waere ein vollstaendiger
      // Download, den niemand verlangt hat.
      const { fixture, api } = await aufbauen([quelle(), ZWEITE]);

      expect(api.geholt).toEqual([]);
      expect(reiter(fixture)).toEqual([
        { id: 'q-1', gewaehlt: false, gesperrt: false },
        { id: 'q-2', gewaehlt: false, gesperrt: false },
      ]);
    });

    it('sagt im Betrachter, was zu tun ist', async () => {
      const { fixture } = await aufbauen([quelle(), ZWEITE]);
      expect(leerTitel(fixture)).toBe('Quelle auswählen');
    });

    it('ein Klick auf den zweiten Reiter holt die zweite Datei', async () => {
      const { fixture, api } = await aufbauen([quelle(), ZWEITE]);

      (
        fixture.nativeElement.querySelectorAll('.src-tab:not(.src-tab--add)')[1] as HTMLElement
      ).click();
      await beruhigen(fixture);

      expect(api.geholt).toEqual(['q-2']);
      expect(reiter(fixture)).toEqual([
        { id: 'q-1', gewaehlt: false, gesperrt: false },
        { id: 'q-2', gewaehlt: true, gesperrt: false },
      ]);
    });

    it('ein Wechsel hin und zurueck holt keine Datei zweimal', async () => {
      // Eine neue URL ist fuer den Betrachter ein neues Dokument: Er laedt
      // die Datei erneut herunter und liest sie erneut ein. Deshalb merkt
      // sich die Ansicht die URL je Quelle, solange sie gilt -- wer zwischen
      // zwei PDFs hin und her springt, bezahlt den Download genau einmal.
      const { fixture, api } = await aufbauen([quelle(), ZWEITE]);
      const knoepfe = fixture.nativeElement.querySelectorAll(
        '.src-tab:not(.src-tab--add)',
      ) as NodeListOf<HTMLElement>;

      knoepfe[1].click();
      await beruhigen(fixture);
      knoepfe[0].click();
      await beruhigen(fixture);
      knoepfe[1].click();
      await beruhigen(fixture);

      expect(api.geholt).toEqual(['q-2', 'q-1']);
      // Nach oben abgegrenzt: Der dritte Klick holt nichts nach.
      expect(api.geholt.filter((id) => id === 'q-2')).toHaveLength(1);
    });

    it('ein zweiter Klick auf denselben Reiter laedt nichts nach', async () => {
      const { fixture, api } = await aufbauen([quelle(), ZWEITE]);
      const zweiter = fixture.nativeElement.querySelectorAll(
        '.src-tab:not(.src-tab--add)',
      )[1] as HTMLElement;

      zweiter.click();
      await beruhigen(fixture);
      zweiter.click();
      await beruhigen(fixture);

      expect(api.geholt).toEqual(['q-2']);
    });
  });

  describe('eine Quelle, die nicht bereit ist', () => {
    it('laesst sich nicht waehlen', async () => {
      const { fixture, api } = await aufbauen([
        quelle({ status: 'processing' }),
        quelle({ id: 'q-2', filename: 'zweite.pdf', status: 'failed', error_code: 'no_text' }),
      ]);

      expect(reiter(fixture)).toEqual([
        { id: 'q-1', gewaehlt: false, gesperrt: true },
        { id: 'q-2', gewaehlt: false, gesperrt: true },
      ]);
      expect(api.geholt).toEqual([]);
      // Der Betrachter sagt dann nicht "Quelle auswaehlen" -- es gibt keine
      // zu waehlen. Bei mehreren unfertigen nennt er sie **alle**: Vorher
      // sprach er nur ueber die erste, und wer drei Dateien auf einmal
      // einwarf, sah von zweien nur einen ausgegrauten Reiter.
      expect(leerTitel(fixture)).toBe('1 Quelle wird verarbeitet');
      expect(zeilen(fixture)).toEqual([
        { id: 'q-1', name: 'erste.pdf', erneut: false },
        { id: 'q-2', name: 'zweite.pdf', erneut: true },
      ]);
    });

    it('nennt die Einzelne weiterhin beim Namen', async () => {
      // Die Liste gilt erst ab zwei. Bei einer bleibt es beim Wortlaut der
      // Referenz -- "<Datei> wird verarbeitet".
      const { fixture } = await aufbauen([quelle({ status: 'processing' })]);

      expect(leerTitel(fixture)).toBe('erste.pdf wird verarbeitet');
      expect(fixture.nativeElement.querySelector('[data-testid="mehrere-liste"]')).toBeNull();
    });

    it('zeigt beide, solange keine fertig ist', async () => {
      const { fixture } = await aufbauen([
        quelle({ status: 'processing' }),
        quelle({ id: 'q-2', filename: 'zweite.pdf', status: 'processing' }),
      ]);

      expect(leerTitel(fixture)).toBe('2 Quellen werden verarbeitet');
      expect(zeilen(fixture).map((z) => z.name)).toEqual(['erste.pdf', 'zweite.pdf']);
    });

    it('weicht dem Dokument erst, wenn der Nutzer eines oeffnet', async () => {
      // Bis E-38 gehoerte die Flaeche dem ersten fertigen PDF. Jetzt bleibt
      // die Uebersicht, bis alle durch sind -- oder bis jemand waehlt.
      const { fixture } = await aufbauen([
        quelle(),
        quelle({ id: 'q-2', filename: 'zweite.pdf', status: 'processing' }),
        quelle({ id: 'q-3', filename: 'dritte.pdf', status: 'processing' }),
      ]);

      expect(zeilen(fixture).map((z) => z.id)).toEqual(['q-1', 'q-2', 'q-3']);
      expect(fixture.nativeElement.querySelector('[data-testid="pdf-viewer"]')).toBeNull();

      (fixture.nativeElement.querySelector('[data-testid="quelle-q-1"]') as HTMLElement).click();
      await beruhigen(fixture);

      expect(zeilen(fixture)).toEqual([]);
      expect(fixture.nativeElement.querySelector('[data-testid="pdf-viewer"]')).not.toBeNull();
    });

    it('sagt es deutlich, wenn gar keine mehr arbeitet', async () => {
      const { fixture } = await aufbauen([
        quelle({ status: 'failed', error_code: 'no_text' }),
        quelle({ id: 'q-2', filename: 'zweite.pdf', status: 'failed', error_code: 'no_text' }),
      ]);

      expect(leerTitel(fixture)).toBe('Keine dieser Quellen konnte gelesen werden');
      expect(zeilen(fixture)).toHaveLength(2);
    });
  });
});
