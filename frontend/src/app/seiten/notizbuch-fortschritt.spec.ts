import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, Source, SourcePhase } from '../core/api-model';
import { Notizbuch } from './notizbuch';
// Unmittelbar aus `quellenstatus.ts`, seit die Texte und Zahlen dort liegen:
// Zuvor fuehrte der Weg ueber eine Weiterleitung an der Komponente, die es
// nach Paket 3 nicht mehr gibt. Die Zusicherung ist dieselbe und haengt jetzt
// an der Stelle, an der die Entscheidung wirklich faellt.
import { fortschritt, phaseText } from './quellenstatus';

/**
 * Der Fortschrittsbalken beim Einlesen.
 *
 * Grosse Dokumente dauern -- gemessen rund 50 Sekunden allein fuer das
 * Extrahieren eines Geschaeftsberichts mit 318 Seiten, das Einbetten kommt
 * dazu. Vorher stand in der Liste eine Minute lang nur "wird verarbeitet …".
 *
 * Die Zusicherungen hier sind die vier, an denen sich ein ehrlicher Balken von
 * einem beruhigenden unterscheidet:
 *
 * 1. Er zeigt nur gezaehlte Werte. Fehlt der Nenner, fehlt der Balken.
 * 2. Er erreicht 100 Prozent nur, wenn die Phase wirklich durch ist.
 * 3. Er verschwindet rueckstandsfrei, sobald die Quelle fertig oder
 *    gescheitert ist.
 * 4. Er sagt, *was* er zaehlt -- Seiten und Textstellen sind nicht dasselbe.
 */

const NOTIZBUCH: Notebook = {
  id: 'nb-1',
  title: 'Berichte',
  created_at: '2026-12-28T10:00:00Z',
  updated_at: '2026-12-28T10:00:00Z',
};

function quelle(felder: Partial<Source> = {}): Source {
  return {
    id: 'q-1',
    notebook_id: 'nb-1',
    filename: 'bericht_2024.pdf',
    status: 'processing',
    error_code: null,
    page_count: null,
    byte_size: 8_000_000,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-28T10:00:00Z',
    ...felder,
  };
}

/** Eine Quelle mitten in einer Phase. */
function inPhase(phase: SourcePhase, fertig: number | null, gesamt: number | null): Source {
  return quelle({ status: 'processing', phase, phase_fertig: fertig, phase_gesamt: gesamt });
}

/**
 * Ein Api-Double, das immer denselben Zustand liefert.
 *
 * Die Abfrageschleife der Komponente fragt `source` sekuendlich nach. Hier
 * bekommt sie stets dieselbe Antwort: Der gerenderte Zustand bleibt damit
 * stehen, und die Tests pruefen die Darstellung, nicht das Nachfragen.
 */
class ApiDouble {
  constructor(private readonly zustand: Source) {}

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([this.zustand]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  source(): Promise<Source> {
    return Promise.resolve(this.zustand);
  }
}

type Fixture = ComponentFixture<Notizbuch>;

/**
 * Mikrotasks abarbeiten lassen und danach rendern.
 *
 * `whenStable()` allein reicht nicht: Die Ladepromises der Komponente stehen
 * dann noch aus, und im DOM steht "Wird geladen …". Siehe notizbuecher.spec.ts.
 */
async function beruhigen(fixture: Fixture): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function aufbauen(zustand: Source): Promise<Fixture> {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: new ApiDouble(zustand) },
    ],
  });
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await beruhigen(fixture);
  return fixture;
}

function el(fixture: Fixture, testid: string): HTMLElement | null {
  return fixture.nativeElement.querySelector(`[data-testid="${testid}"]`);
}

describe('Fortschrittsbalken beim Einlesen', () => {
  beforeEach(() => TestBed.resetTestingModule());

  describe('waehrend einer Phase mit bekannter Gesamtzahl', () => {
    let fixture: Fixture;

    beforeEach(async () => {
      fixture = await aufbauen(inPhase('lesen', 140, 318));
    });

    it('meldet Rolle, Wert und Maximum an Vorlesehilfen', () => {
      // Kein natives <progress> mehr: Die Design-Referenz faerbt ein
      // Kindelement (`.progress > i`), und ein <progress> kann keines haben.
      // Die Zusicherung bleibt dieselbe -- der Balken nennt Rolle, Wert und
      // Maximum --, nur steht sie jetzt als ARIA daran statt im Element.
      const balken = el(fixture, 'balken-q-1');
      expect(balken).not.toBeNull();
      expect(balken!.getAttribute('role')).toBe('progressbar');
      expect(balken!.getAttribute('aria-valuenow')).toBe('140');
      expect(balken!.getAttribute('aria-valuemin')).toBe('0');
      expect(balken!.getAttribute('aria-valuemax')).toBe('318');
    });

    it('uebersetzt den Phasennamen, statt ihn durchzureichen', () => {
      const text = el(fixture, 'phase-q-1')?.textContent ?? '';
      expect(text).toContain('Text wird gelesen');
      expect(text).not.toContain('lesen,');
      expect(text.trim()).not.toBe('lesen');
    });

    it('nennt Stand, Gesamtzahl, Einheit und Prozent', () => {
      const text = (el(fixture, 'fortschritt-zahlen-q-1')?.textContent ?? '').replace(/\s+/g, ' ');
      expect(text).toContain('140 von 318 Seiten');
      expect(text).toContain('44 %');
    });

    it('beschriftet den Balken fuer Vorlesehilfen', () => {
      const label = el(fixture, 'balken-q-1')?.getAttribute('aria-label') ?? '';
      expect(label).toContain('Text wird gelesen');
      expect(label).toContain('44');
      expect(label).toContain('Prozent');
    });
  });

  it('zaehlt in der Einbettungsphase Textstellen, nicht Seiten', async () => {
    const fixture = await aufbauen(inPhase('einbetten', 1280, 2853));
    expect(el(fixture, 'phase-q-1')?.textContent).toContain('Textstellen werden eingebettet');
    const text = (el(fixture, 'fortschritt-zahlen-q-1')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(text).toContain('1280 von 2853 Textstellen');
    expect(text).not.toContain('Seiten');
  });

  it('zeigt auch beim Speichern einen Balken und zaehlt Textstellen', async () => {
    const fixture = await aufbauen(inPhase('speichern', 1200, 3281));
    expect(el(fixture, 'phase-q-1')?.textContent).toContain('Wird gespeichert');
    expect(el(fixture, 'balken-q-1')?.getAttribute('aria-valuenow')).toBe('1200');
    const text = (el(fixture, 'fortschritt-zahlen-q-1')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(text).toContain('1200 von 3281 Textstellen');
  });

  describe('die Grenze bei 100 Prozent', () => {
    it('zeigt 99 Prozent, solange auch nur eine Einheit fehlt', async () => {
      const fixture = await aufbauen(inPhase('einbetten', 2852, 2853));
      const text = el(fixture, 'fortschritt-zahlen-q-1')?.textContent ?? '';
      expect(text).toContain('99 %');
      expect(text).not.toContain('100 %');
    });

    it('zeigt 100 Prozent erst, wenn die Phase wirklich durch ist', async () => {
      const fixture = await aufbauen(inPhase('einbetten', 2853, 2853));
      expect(el(fixture, 'fortschritt-zahlen-q-1')?.textContent).toContain('100 %');
    });
  });

  describe('ohne gezaehlte Werte gibt es keinen Balken', () => {
    it('zeigt beim Speichern nur die Beschriftung', async () => {
      const fixture = await aufbauen(inPhase('speichern', null, null));
      expect(el(fixture, 'phase-q-1')?.textContent).toContain('Wird gespeichert');
      expect(el(fixture, 'balken-q-1')).toBeNull();
      expect(el(fixture, 'fortschritt-zahlen-q-1')).toBeNull();
    });

    it('zeigt keinen Balken, solange die Gesamtzahl fehlt', async () => {
      const fixture = await aufbauen(inPhase('lesen', 0, null));
      expect(el(fixture, 'balken-q-1')).toBeNull();
    });
  });

  describe('bei einem Endstatus verschwindet er rueckstandsfrei', () => {
    it('zeigt nichts mehr, wenn die Quelle bereit ist', async () => {
      const fixture = await aufbauen(quelle({ status: 'ready', page_count: 318 }));
      expect(el(fixture, 'fortschritt-q-1')).toBeNull();
      expect(el(fixture, 'balken-q-1')).toBeNull();
    });

    it('zeigt nichts mehr, wenn die Quelle gescheitert ist', async () => {
      const fixture = await aufbauen(quelle({ status: 'failed', error_code: 'too_many_pages' }));
      expect(el(fixture, 'fortschritt-q-1')).toBeNull();
      expect(el(fixture, 'balken-q-1')).toBeNull();
    });

    it('zeigt nichts, wenn eine abgebrochene Quelle noch Fortschritt in der Zeile hat', async () => {
      // Der Fall nach einem harten Abbruch: Wird der Serverprozess waehrend
      // des Einlesens erschlagen -- etwa vom OOM-Killer --, laeuft kein
      // `except` mehr. Die Zeile bleibt mit `phase` und Zaehlern stehen, bis
      // sie beim naechsten Abruf als `ingestion_interrupted` befreit wird.
      //
      // Die Oberflaeche darf sich auf das Aufraeumen nicht verlassen: Sie
      // zeigt einen Balken nur, solange wirklich verarbeitet wird.
      const fixture = await aufbauen(
        quelle({
          status: 'failed',
          error_code: 'ingestion_interrupted',
          phase: 'lesen',
          phase_fertig: 240,
          phase_gesamt: 400,
        }),
      );
      expect(el(fixture, 'fortschritt-q-1')).toBeNull();
      expect(el(fixture, 'balken-q-1')).toBeNull();
    });

    it('zeigt nichts, wenn eine fertige Quelle noch Fortschritt in der Zeile hat', async () => {
      const fixture = await aufbauen(
        quelle({
          status: 'ready',
          page_count: 400,
          phase: 'speichern',
          phase_fertig: 0,
          phase_gesamt: null,
        }),
      );
      expect(el(fixture, 'fortschritt-q-1')).toBeNull();
    });

    it('liefert auch unmittelbar keine Zahlen fuer eine beendete Quelle', () => {
      // Direkt an der Methode, nicht ueber das DOM.
      //
      // Im Template blendet bereits `phaseText` alles aus, sobald die Quelle
      // beendet ist -- die zweite Pruefung in `fortschritt` ist damit ueber
      // das DOM nicht beobachtbar. Eine Mutationsprobe hat das gezeigt: Sie
      // zu entfernen liess alle Tests gruen. Die Pruefung bleibt trotzdem
      // stehen, denn sie haengt nicht davon ab, dass jemand die beiden
      // Methoden im Template in dieser Reihenfolge aufruft. Damit sie etwas
      // zusichert, wird sie hier einzeln angefasst.
      const beendet = quelle({
        status: 'failed',
        error_code: 'ingestion_interrupted',
        phase: 'lesen',
        phase_fertig: 240,
        phase_gesamt: 400,
      });
      expect(phaseText(beendet)).toBeNull();
      expect(fortschritt(beendet)).toBeNull();
    });

    it('zeigt nichts, solange die Quelle nur wartet', async () => {
      const fixture = await aufbauen(quelle({ status: 'pending' }));
      expect(el(fixture, 'fortschritt-q-1')).toBeNull();
    });
  });

  describe('robust gegen Versionsversatz und Unfug aus der Datenbank', () => {
    it('faellt bei unbekannter Phase auf den Statustext zurueck', async () => {
      // Nach einem Deploy, bei dem das Backend eine Phase kennt, die diese
      // Oberflaeche noch nicht kennt. Ein technisches Wort aus der Datenbank
      // darf dabei nicht im Text landen.
      const fixture = await aufbauen(
        quelle({ status: 'processing', phase: 'zerlegen' as SourcePhase }),
      );
      const text = el(fixture, 'phase-q-1')?.textContent ?? '';
      expect(text).toContain('wird verarbeitet');
      expect(text).not.toContain('zerlegen');
    });

    it('begrenzt einen Stand oberhalb der Gesamtzahl', async () => {
      const fixture = await aufbauen(inPhase('lesen', 400, 318));
      const balken = el(fixture, 'balken-q-1');
      expect(balken!.getAttribute('aria-valuenow')).toBe('318');
      const text = el(fixture, 'fortschritt-zahlen-q-1')?.textContent ?? '';
      expect(text).toContain('318 von 318');
      expect(text).toContain('100 %');
    });

    it('begrenzt einen negativen Stand', async () => {
      const fixture = await aufbauen(inPhase('lesen', -5, 318));
      const text = el(fixture, 'fortschritt-zahlen-q-1')?.textContent ?? '';
      expect(text).toContain('0 von 318');
      expect(text).toContain('0 %');
    });
  });
});
