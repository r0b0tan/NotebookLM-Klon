import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Api } from '../core/api';
import type { Message, Notebook, Source } from '../core/api-model';
import { Notizbuch } from './notizbuch';

/**
 * Wie lange die Seite auf ein grosses Dokument wartet.
 *
 * Vorher hing die Geduld an der verstrichenen Zeit: 90 Abfragen im
 * Sekundentakt, danach "Die Verarbeitung dauert ungewöhnlich lange". Das war
 * gleichbedeutend mit der Aussage, Dokumente ueber anderthalb Minuten seien
 * haengengeblieben -- und genau das trifft auf grosse Dokumente zu. Allein das
 * Extrahieren eines Geschaeftsberichts mit 318 Seiten dauert rund 50 Sekunden,
 * das Einbetten von 2853 Textstellen kommt dazu. Die Verarbeitung lief weiter,
 * die Seite behauptete das Gegenteil.
 *
 * Seit es den Fortschritt gibt, laesst sich "langsam" von "steht" trennen.
 * Gezaehlt wird der Stillstand. Beide Richtungen werden hier zugesichert:
 * Ein langsamer, aber fortschreitender Lauf wird abgewartet, ein wirklich
 * stehender nicht ewig.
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
    page_count: 318,
    byte_size: 8_000_000,
    phase: 'lesen',
    phase_fertig: 0,
    phase_gesamt: 318,
    created_at: '2026-12-28T10:00:00Z',
    ...felder,
  };
}

/** Liefert bei jedem Statusabruf, was die uebergebene Funktion sagt. */
class PollDouble {
  abrufe = 0;

  constructor(private readonly folge: (abruf: number) => Source) {}

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
  }
  sources(): Promise<Source[]> {
    return Promise.resolve([this.folge(0)]);
  }
  messages(): Promise<Message[]> {
    return Promise.resolve([]);
  }
  source(): Promise<Source> {
    this.abrufe += 1;
    return Promise.resolve(this.folge(this.abrufe));
  }
}

type Fixture = ComponentFixture<Notizbuch>;

async function aufbauen(folge: (abruf: number) => Source): Promise<[Fixture, PollDouble]> {
  const api = new PollDouble(folge);
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  return [fixture, api];
}

function seitenfehler(fixture: Fixture): string | null {
  const p = fixture.nativeElement.querySelector('[data-testid="seitenfehler"]');
  return p ? (p.textContent ?? '') : null;
}

describe('Geduld beim Abwarten der Verarbeitung', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('wartet ein langsames, aber fortschreitendes Dokument ab', async () => {
    // Bewusst ohne Uebergang nach `ready`: Geprueft wird das Warten, nicht
    // das Ankommen. Eine fertige Quelle zoege das Laden der Datei und den
    // Betrachter in diesen Test hinein, die beide nichts damit zu tun haben.
    const [fixture, api] = await aufbauen((n) => quelle({ phase_fertig: n }));

    // 300 Abfragen, also weit ueber der alten Obergrenze von 90.
    await vi.advanceTimersByTimeAsync(300_000);
    fixture.detectChanges();

    expect(api.abrufe).toBeGreaterThanOrEqual(200);
    expect(seitenfehler(fixture)).toBeNull();
  });

  it('gibt auf, wenn sich ueberhaupt nichts mehr bewegt', async () => {
    const [fixture] = await aufbauen(() => quelle({ phase_fertig: 7 }));

    await vi.advanceTimersByTimeAsync(400_000);
    fixture.detectChanges();

    expect(seitenfehler(fixture)).toContain('scheint zu stehen');
  });

  it('haelt den Stillstand erst nach reichlich Geduld fuer Stillstand', async () => {
    const [fixture] = await aufbauen(() => quelle({ phase_fertig: 7 }));

    // Nach einer halben Minute ohne Bewegung ist noch nichts verloren: Eine
    // Phase kann sich zwischen zwei Meldungen laenger nicht ruehren, weil nur
    // rund zwanzigmal je Phase geschrieben wird.
    await vi.advanceTimersByTimeAsync(30_000);
    fixture.detectChanges();
    expect(seitenfehler(fixture)).toBeNull();
  });

  it('wertet auch einen blossen Phasenwechsel als Lebenszeichen', async () => {
    // Beim Wechsel faellt der Zaehler auf null zurueck. Wer nur den Zaehler
    // betrachtet, sieht darin keinen Fortschritt.
    const [fixture] = await aufbauen((n) => {
      // Alle 80 Abrufe eine neue Phase, dazwischen voellig still. Jede
      // einzelne Stille ist damit kuerzer als die Geduld, die Gesamtdauer
      // aber laenger -- genau der Fall, den eine Uhr falsch beurteilt.
      const phase = n < 80 ? 'lesen' : n < 160 ? 'einbetten' : 'speichern';
      return quelle({ phase, phase_fertig: 0, phase_gesamt: phase === 'speichern' ? null : 318 });
    });

    await vi.advanceTimersByTimeAsync(240_000);
    fixture.detectChanges();

    expect(seitenfehler(fixture)).toBeNull();
  });

  describe('in der Warteschlange', () => {
    // Das Backend liest ein Dokument nach dem anderen ein (F-51). Wer hinter
    // grossen Berichten wartet, bewegt sich minutenlang nicht -- und das ist
    // kein Stillstand, sondern die Reihenfolge.
    const wartend = () => quelle({ status: 'pending', phase: null, phase_fertig: null });

    it('haelt Warten nicht fuer Stillstand', async () => {
      const [fixture, api] = await aufbauen(wartend);

      // Zwanzig Minuten: ueber dem Stillstand *und* ueber der harten Grenze.
      await vi.advanceTimersByTimeAsync(1_200_000);
      fixture.detectChanges();

      expect(seitenfehler(fixture)).toBeNull();
      // Nicht nur geschwiegen, sondern wirklich weiter gefragt.
      expect(api.abrufe).toBeGreaterThan(1_100);
    });

    it('gibt danach trotzdem auf, wenn das Einlesen selbst steht', async () => {
      // Abgrenzung nach oben: Das Warten verlaengert die Geduld, es schaltet
      // sie nicht ab.
      const [fixture] = await aufbauen((n) => (n < 200 ? wartend() : quelle({ phase_fertig: 7 })));

      await vi.advanceTimersByTimeAsync(250_000);
      fixture.detectChanges();
      expect(seitenfehler(fixture)).toBeNull();

      await vi.advanceTimersByTimeAsync(100_000);
      fixture.detectChanges();
      expect(seitenfehler(fixture)).toContain('scheint zu stehen');
    });
  });
});
