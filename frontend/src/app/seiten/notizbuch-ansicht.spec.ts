import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import { ApiError } from '../core/fehler';
import type { Message, Notebook, Source } from '../core/api-model';
import { Notizbuch } from './notizbuch';

/**
 * Die Notizbuch-Ansicht in Spectrum Glow.
 *
 * Geprueft wird hier, was die Referenz an Verhalten vorgibt und was sich an
 * einer gerenderten Komponente ueberhaupt feststellen laesst:
 *
 * 1. Einklappen und Vollbild wirken **zusammengehoerig** -- die Spaltenbreite
 *    am Raster und der Zustand an der Karte muessen immer denselben Stand
 *    melden. Zwei Angaben, die auseinanderlaufen koennen, waeren genau die
 *    Sorte Fehler, die man erst im Bild sieht.
 * 2. Die beiden Zustaende schliessen einander aus.
 * 3. Esc beendet das Vollbild, und der Schleier am `body` verschwindet mit ihm.
 * 4. Die Quellenfarbe ist **eine** Angabe: Reiter, Fussnote, Chip und
 *    Markierung tragen dieselbe, sonst zeigt die Oberflaeche auf verschiedene
 *    Quellen, waehrend sie dasselbe meint.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Deutsche Bahn',
  created_at: '2026-12-28T10:00:00Z',
  updated_at: '2026-12-28T10:00:00Z',
};

function quelle(felder: Partial<Source> = {}): Source {
  return {
    id: 'q-1',
    notebook_id: 'nb-1',
    filename: 'bericht_2024.pdf',
    status: 'ready',
    error_code: null,
    page_count: 318,
    byte_size: 8_000_000,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-28T10:00:00Z',
    ...felder,
  };
}

const ANTWORT: Message = {
  id: 'm-2',
  role: 'assistant',
  content: 'Fünf Bereiche sind genannt.[1]',
  created_at: '2026-12-28T10:01:00Z',
  citations: [
    {
      marker: 1,
      source_id: 'q-2',
      filename: 'zweitquelle.pdf',
      page_number: 220,
      quote: 'Fünf Bereiche',
      rects: [{ x: 0.1, y: 0.1, w: 0.4, h: 0.02 }],
    },
  ],
};

class ApiDouble {
  /** Setzt man das, scheitert jeder Ladeaufruf damit. */
  ladefehler: unknown = null;

  constructor(
    private readonly quellen: readonly Source[],
    private readonly nachrichten: readonly Message[] = [],
  ) {}

  notebook(): Promise<Notebook> {
    return this.ladefehler ? Promise.reject(this.ladefehler) : Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([...this.quellen]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([...this.nachrichten]);
  }
  source(id: string): Promise<Source> {
    return Promise.resolve(this.quellen.find((q) => q.id === id) ?? this.quellen[0]);
  }
  dateiUrl(): Promise<{ url: string }> {
    return Promise.resolve({ url: 'blob:test' });
  }
}

type Fixture = ComponentFixture<Notizbuch>;

async function beruhigen(fixture: Fixture): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function aufbauen(
  quellen: readonly Source[],
  nachrichten: readonly Message[] = [],
  ladefehler: unknown = null,
): Promise<Fixture> {
  const doppel = new ApiDouble(quellen, nachrichten);
  doppel.ladefehler = ladefehler;
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: doppel },
    ],
  });
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await beruhigen(fixture);
  return fixture;
}

function el(fixture: Fixture, auswahl: string): HTMLElement | null {
  return fixture.nativeElement.querySelector(auswahl);
}

/** Erhebt Raster und Karte **in einem Zug**.
 *
 * Nicht zwei Abfragen nacheinander: Die Frage ist nicht, ob beides irgendwann
 * stimmt, sondern ob es gleichzeitig stimmt. Dieselbe Lehre wie F-39.
 */
function lage(fixture: Fixture): { raster: string | null; chat: boolean; quellen: boolean } {
  const raster = el(fixture, '.workspace');
  return {
    raster: raster?.getAttribute('data-collapsed') ?? null,
    chat: el(fixture, '#chat')?.classList.contains('is-collapsed') ?? false,
    quellen: el(fixture, '#sources')?.classList.contains('is-collapsed') ?? false,
  };
}

describe('Einklappen zur schmalen Leiste', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => document.body.classList.remove('has-fullscreen'));

  it('setzt Spaltenbreite und Kartenzustand gemeinsam', async () => {
    const fixture = await aufbauen([quelle()]);
    expect(lage(fixture)).toEqual({ raster: null, chat: false, quellen: false });

    el(fixture, '[data-testid="chat-einklappen"]')!.click();
    await beruhigen(fixture);

    expect(lage(fixture)).toEqual({ raster: 'chat', chat: true, quellen: false });
  });

  it('klappt beim zweiten Klick wieder aus', async () => {
    const fixture = await aufbauen([quelle()]);
    const knopf = el(fixture, '[data-testid="quellen-einklappen"]')!;

    knopf.click();
    await beruhigen(fixture);
    expect(lage(fixture)).toEqual({ raster: 'sources', chat: false, quellen: true });

    knopf.click();
    await beruhigen(fixture);
    expect(lage(fixture)).toEqual({ raster: null, chat: false, quellen: false });
  });

  it('klappt immer nur eine Karte ein', async () => {
    const fixture = await aufbauen([quelle()]);

    el(fixture, '[data-testid="chat-einklappen"]')!.click();
    await beruhigen(fixture);
    el(fixture, '[data-testid="quellen-einklappen"]')!.click();
    await beruhigen(fixture);

    // Beide eingeklappt waeren zwei 64-Pixel-Leisten und nichts dazwischen.
    expect(lage(fixture)).toEqual({ raster: 'sources', chat: false, quellen: true });
  });

  for (const [id, name, bereich] of [
    ['chat', 'Chat', '#chat'],
    ['quellen', 'Quellen', '#sources'],
  ]) {
    it(`zeigt in der schmalen Leiste ein Symbol statt „${name}“`, async () => {
      const fixture = await aufbauen([quelle()]);
      const symbol = `${bereich} [data-testid="${id}-symbol"]`;
      const titel = el(fixture, `${bereich} h2`)!;
      expect(el(fixture, symbol)).toBeNull();
      expect(titel.classList.contains('sr-only')).toBe(false);

      el(fixture, `[data-testid="${id}-einklappen"]`)!.click();
      await beruhigen(fixture);

      expect(el(fixture, symbol)).not.toBeNull();
      // Der Titel bleibt als Ueberschrift stehen, nur nicht sichtbar.
      expect(titel.classList.contains('sr-only')).toBe(true);
      expect(titel.textContent?.trim()).toBe(name);
    });
  }

  it('meldet den Zustand auch an der Vorlesehilfe', async () => {
    const fixture = await aufbauen([quelle()]);
    const knopf = el(fixture, '[data-testid="chat-einklappen"]')!;
    expect(knopf.getAttribute('aria-expanded')).toBe('true');
    expect(knopf.getAttribute('aria-label')).toBe('Chat einklappen');

    knopf.click();
    await beruhigen(fixture);

    expect(knopf.getAttribute('aria-expanded')).toBe('false');
    expect(knopf.getAttribute('aria-label')).toBe('Chat ausklappen');
  });
});

describe('Vollbild je Karte', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => document.body.classList.remove('has-fullscreen'));

  it('setzt Karte und Schleier gemeinsam', async () => {
    const fixture = await aufbauen([quelle()]);
    expect(document.body.classList.contains('has-fullscreen')).toBe(false);

    el(fixture, '[data-testid="quellen-vollbild"]')!.click();
    await beruhigen(fixture);

    expect(el(fixture, '#sources')!.classList.contains('is-fullscreen')).toBe(true);
    // Der Schleier liegt ueber der ganzen Seite und kann deshalb nicht aus der
    // Karte heraus gezeichnet werden.
    expect(document.body.classList.contains('has-fullscreen')).toBe(true);
  });

  it('wird von Esc beendet, samt Schleier', async () => {
    const fixture = await aufbauen([quelle()]);
    el(fixture, '[data-testid="chat-vollbild"]')!.click();
    await beruhigen(fixture);
    expect(document.body.classList.contains('has-fullscreen')).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await beruhigen(fixture);

    expect(el(fixture, '#chat')!.classList.contains('is-fullscreen')).toBe(false);
    expect(document.body.classList.contains('has-fullscreen')).toBe(false);
  });

  it('raeumt den Schleier weg, wenn die Ansicht verlassen wird', async () => {
    const fixture = await aufbauen([quelle()]);
    el(fixture, '[data-testid="chat-vollbild"]')!.click();
    await beruhigen(fixture);
    expect(document.body.classList.contains('has-fullscreen')).toBe(true);

    // Ohne Aufraeumen bliebe die ganze Anwendung hinter einem Schleier liegen,
    // den niemand mehr wegbekommt.
    fixture.destroy();

    expect(document.body.classList.contains('has-fullscreen')).toBe(false);
  });

  it('schliesst das Vollbild, wenn dieselbe Karte eingeklappt wird', async () => {
    const fixture = await aufbauen([quelle()]);
    el(fixture, '[data-testid="chat-vollbild"]')!.click();
    await beruhigen(fixture);

    el(fixture, '[data-testid="chat-einklappen"]')!.click();
    await beruhigen(fixture);

    expect(el(fixture, '#chat')!.classList.contains('is-fullscreen')).toBe(false);
    expect(el(fixture, '#chat')!.classList.contains('is-collapsed')).toBe(true);
    expect(document.body.classList.contains('has-fullscreen')).toBe(false);
  });
});

describe('Die Quellenfarbe ist eine Angabe', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => document.body.classList.remove('has-fullscreen'));

  it('faerbt den Reiter nach der Reihenfolge der Quellen', async () => {
    const fixture = await aufbauen([
      quelle({ id: 'q-1', filename: 'erste.pdf' }),
      quelle({ id: 'q-2', filename: 'zweite.pdf' }),
    ]);

    const reiter = fixture.nativeElement.querySelectorAll('.src-tab:not(.src-tab--add)');
    expect(reiter).toHaveLength(2);
    expect((reiter[0] as HTMLElement).style.getPropertyValue('--c')).toBe('var(--src-1)');
    expect((reiter[1] as HTMLElement).style.getPropertyValue('--c')).toBe('var(--src-2)');
  });

  it('gibt einer nicht bereiten Quelle keine Farbe, sondern Grau', async () => {
    const fixture = await aufbauen([quelle({ status: 'processing', phase: 'lesen' })]);
    const reiter = el(fixture, '.src-tab:not(.src-tab--add)')!;
    expect(reiter.style.getPropertyValue('--c')).toBe('var(--border)');
  });

  it('gibt Fussnote und Chip die Farbe der belegten Quelle, nicht der ersten', async () => {
    // Der Beleg zeigt auf die *zweite* Quelle. Wuerde die Farbe am Beleg
    // haengen statt an seiner Quelle, stuende hier src-1.
    const fixture = await aufbauen(
      [
        quelle({ id: 'q-1', filename: 'erste.pdf' }),
        quelle({ id: 'q-2', filename: 'zweitquelle.pdf' }),
      ],
      [ANTWORT],
    );

    const fussnote = el(fixture, '[data-testid="beleg-1"]')!;
    const chip = el(fixture, '[data-testid="belegquelle-1"]')!;
    expect(fussnote.style.getPropertyValue('--c')).toBe('var(--src-2)');
    expect(chip.style.getPropertyValue('--c')).toBe('var(--src-2)');
  });

  it('nennt im Chip Datei und Seite so wie die Referenz', async () => {
    const fixture = await aufbauen([quelle({ id: 'q-2', filename: 'zweitquelle.pdf' })], [ANTWORT]);
    expect(el(fixture, '[data-testid="belegquelle-1"]')!.textContent?.trim()).toBe(
      'zweitquelle.pdf · S. 220',
    );
  });
});

describe('Was der Kartenkopf und die Hinweiszeile sagen', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => document.body.classList.remove('has-fullscreen'));

  it('zaehlt bereite Quellen, wenn nicht alle bereit sind', async () => {
    const fixture = await aufbauen([
      quelle({ id: 'q-1' }),
      quelle({ id: 'q-2', status: 'processing', phase: 'lesen' }),
    ]);
    expect(el(fixture, '[data-testid="chat-status"]')!.textContent).toContain(
      '1 von 2 Quellen bereit',
    );
  });

  it('nennt in der Hinweiszeile die Datei, auf die noch gewartet wird', async () => {
    const fixture = await aufbauen([
      quelle({ id: 'q-1' }),
      quelle({ id: 'q-2', filename: 'lagebericht.pdf', status: 'processing', phase: 'lesen' }),
    ]);
    const hinweis = el(fixture, '[data-testid="hinweis-verarbeitung"]')!;
    expect(hinweis.textContent).toContain('lagebericht.pdf wird noch verarbeitet');
    expect(hinweis.textContent).toContain('1 von 2 Quellen');
  });

  it('zaehlt mehrere laufende Dateien, statt sie aufzuzaehlen', async () => {
    const fixture = await aufbauen([
      quelle({ id: 'q-1', filename: 'a.pdf', status: 'processing', phase: 'lesen' }),
      quelle({ id: 'q-2', filename: 'b.pdf', status: 'pending' }),
    ]);
    const hinweis = el(fixture, '[data-testid="hinweis-verarbeitung"]')!;
    expect(hinweis.textContent).toContain('2 Dateien werden noch verarbeitet');
    expect(hinweis.textContent).not.toContain('a.pdf');
  });

  it('schweigt, sobald alles bereit ist', async () => {
    const fixture = await aufbauen([quelle()]);
    expect(el(fixture, '[data-testid="hinweis-verarbeitung"]')).toBeNull();
    expect(el(fixture, '[data-testid="keine-bereite-quelle"]')).toBeNull();
    expect(el(fixture, '[data-testid="chat-status"]')!.textContent).toContain('1 Quelle bereit');
  });

  it('warnt sichtbar, wenn eine Quelle gescheitert ist', async () => {
    const fixture = await aufbauen([
      quelle({ id: 'q-1' }),
      quelle({
        id: 'q-2',
        filename: 'scan.pdf',
        status: 'failed',
        error_code: 'no_extractable_text',
      }),
    ]);
    const banner = el(fixture, '[data-testid="quellen-warnung"]')!;
    expect(banner.textContent).toContain('1 Quelle konnte nicht verarbeitet werden');
    // Eine Warnung, kein Alarm: Sie unterbricht die Vorlesehilfe nicht.
    expect(banner.getAttribute('role')).toBe('status');
    // Nur so breit wie der Inhalt. Wie breit das am Ende ist, entscheidet
    // das Blatt und ist hier nicht zu sehen -- geprueft wird, dass die
    // Karte es ueberhaupt anfordert.
    expect(banner.classList.contains('banner--schmal')).toBe(true);

    // Der Dateiname steht nicht mehr im Banner -- aber er ist nicht
    // verschwunden, sondern am Reiter abzulesen. Das wird hier mitgeprueft,
    // sonst waere das Streichen der Aufzaehlung ein Verlust statt einer
    // Doppelung weniger.
    const reiter = el(fixture, '[data-testid="quelle-q-2"]')!;
    expect(reiter.textContent).toContain('scan.pdf');
    expect(reiter.classList.contains('is-error')).toBe(true);
  });

  it('die Warnung bietet den Ausweg an, statt nur das Problem zu nennen', async () => {
    // Ein Zustandsbanner ohne Handgriff ist eine Sackgasse: Es sagt, dass
    // etwas liegengeblieben ist, und laesst den Nutzer damit stehen. Der
    // Dialog ist der einzige Ort, an dem Erneut-verarbeiten und Entfernen
    // einer gescheiterten Quelle erreichbar sind -- ihr Reiter ist
    // `disabled` und fuehrt nirgendwohin.
    const fixture = await aufbauen([
      quelle({ id: 'q-1' }),
      quelle({ id: 'q-2', filename: 'scan.pdf', status: 'failed' }),
    ]);

    const knopf = el(fixture, '[data-testid="warnung-verwalten"]') as HTMLButtonElement;
    expect(knopf, 'Die Warnung bietet keinen Weg aus dem Zustand').toBeTruthy();
    knopf.click();
    await beruhigen(fixture);

    // Der Dialog steht offen -- und er listet beide Quellen, die
    // gescheiterte eingeschlossen. Nur die Liste zu finden genuegt nicht:
    // Ein Dialog, der die gescheiterte Datei nicht zeigt, waere kein Ausweg.
    expect(el(fixture, '[data-testid="verwalten-liste"]')).toBeTruthy();
    expect(el(fixture, '[data-testid="zeile-q-2"]')!.textContent).toContain('scan.pdf');
  });

  it('bei unterbrochener Verbindung sagt die Seite nicht dasselbe noch einmal', async () => {
    // `api.ts` baut den Text des Verbindungsbanners woertlich in die
    // Ausnahme. Schreibt die Seite ihn ungeprueft in ihr eigenes Banner,
    // steht derselbe Satz zweimal untereinander -- genau so gesehen, als der
    // Server wegfiel.
    const fixture = await aufbauen(
      [quelle()],
      [],
      new ApiError(
        0,
        'network_error',
        'Verbindung zum Server nicht möglich. Fragen und Uploads sind gerade nicht möglich.',
      ),
    );

    const banner = el(fixture, '[data-testid="seitenfehler"]');
    expect(banner, 'Die Seite muss sagen, dass sie nichts laden konnte').toBeTruthy();
    const gesagt = banner!.textContent ?? '';
    expect(gesagt).toContain('Das Notizbuch konnte nicht geladen werden');
    // Und eben nicht den Satz, der oben schon steht.
    expect(gesagt).not.toContain('Verbindung zum Server');
    expect(gesagt).not.toContain('Fragen und Uploads');
  });

  it('ein Fehler, den das Verbindungsbanner nicht traegt, steht weiterhin wortgetreu da', async () => {
    // Abgrenzung nach oben: Die Regel gilt fuer Netzwerkfehler, nicht fuer
    // alles. Sonst verschluckte die Seite jede Serverauskunft.
    const fixture = await aufbauen(
      [quelle()],
      [],
      new ApiError(403, 'forbidden', 'Dieses Notizbuch gehört jemand anderem.'),
    );

    expect(el(fixture, '[data-testid="seitenfehler"]')!.textContent).toContain(
      'Dieses Notizbuch gehört jemand anderem.',
    );
  });

  it('gescheitert und "wird verarbeitet" sehen verschieden aus', async () => {
    // Beide Reiter sind grau und `disabled`. Ohne die Zustandsklassen der
    // Referenz waeren sie nicht zu unterscheiden -- und genau darauf stuetzt
    // sich das Banner, seit es die Namen nicht mehr aufzaehlt.
    const fixture = await aufbauen([
      quelle({ id: 'q-1' }),
      quelle({ id: 'q-2', filename: 'scan.pdf', status: 'failed' }),
      quelle({ id: 'q-3', filename: 'laeuft.pdf', status: 'processing' }),
    ]);

    const klassen = (id: string) => [...el(fixture, `[data-testid="quelle-${id}"]`)!.classList];
    expect(klassen('q-2')).toContain('is-error');
    expect(klassen('q-2')).not.toContain('is-processing');
    expect(klassen('q-3')).toContain('is-processing');
    expect(klassen('q-3')).not.toContain('is-error');
    // Und die fertige traegt keins von beiden.
    expect(klassen('q-1')).not.toContain('is-error');
    expect(klassen('q-1')).not.toContain('is-processing');
  });
});
