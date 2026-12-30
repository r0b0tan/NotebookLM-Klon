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
 * Die Notizbuch-Ansicht auf schmalen Geraeten.
 *
 * Ein Bereich zur Zeit, Umschalter oben, und die Fundstelle kommt als Blase
 * ueber den Chat. Was hier geprueft wird, ist das **Verhalten**: Welche
 * Angaben traegt der Arbeitsbereich, oeffnet und schliesst sich die Blase zur
 * rechten Zeit, und bleibt die Verwaltung der Quellen erreichbar. Wie es
 * aussieht, prueft der Stilabgleich; dass Aussehen und Verhalten bei
 * derselben Breite umschalten, prueft `e2e/mobil.spec.ts`.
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

/** Eine Antwort mit zwei Belegen - erst dann hat die Leiste am Fuss der Blase
 * etwas zu tun. */
const ANTWORT: Message = {
  id: 'm-2',
  role: 'assistant',
  content: 'Erstens dies[1], zweitens das[2].',
  created_at: '2026-12-28T10:01:00Z',
  citations: [
    {
      marker: 1,
      source_id: 'q-1',
      filename: 'bericht_2024.pdf',
      page_number: 12,
      quote: 'Erstens',
      rects: [{ x: 0.1, y: 0.1, w: 0.4, h: 0.02 }],
    },
    {
      marker: 2,
      source_id: 'q-1',
      filename: 'bericht_2024.pdf',
      page_number: 220,
      quote: 'Zweitens',
      rects: [{ x: 0.1, y: 0.3, w: 0.4, h: 0.02 }],
    },
  ],
};

class ApiDouble {
  constructor(
    private readonly quellen: readonly Source[],
    private readonly nachrichten: readonly Message[] = [],
  ) {}

  notebook(): Promise<Notebook> {
    return Promise.resolve(NOTIZBUCH);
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
  schmal: boolean,
  quellen: readonly Source[] = [quelle()],
  nachrichten: readonly Message[] = [ANTWORT],
): Promise<Fixture> {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: Api, useValue: new ApiDouble(quellen, nachrichten) },
    ],
  });
  TestBed.inject(Fenster).setzenFuerTest(schmal);
  const fixture = TestBed.createComponent(Notizbuch);
  fixture.componentRef.setInput('id', 'nb-1');
  fixture.detectChanges();
  await beruhigen(fixture);
  return fixture;
}

function el(fixture: Fixture, auswahl: string): HTMLElement | null {
  return fixture.nativeElement.querySelector(auswahl);
}

function pruef(fixture: Fixture, testid: string): HTMLElement | null {
  return el(fixture, `[data-testid="${testid}"]`);
}

/** Wischt von `von` nach `bis` (Pixel von oben) auf dem genannten Element.
 *
 * jsdom kennt weder `TouchEvent` noch `Touch`, deshalb ein gewoehnliches
 * `Event` mit den beiden Listen, die der Handler liest. Gefahren wird ueber
 * das DOM und nicht ueber die Methode der Komponente: Sonst bliebe
 * ungeprueft, dass die Bindung am richtigen Element haengt.
 */
function wischen(fixture: Fixture, auswahl: string, von: number, bis: number): void {
  const ziel = el(fixture, auswahl)!;
  const tupfer = (typ: string, y: number): void => {
    const ereignis = new Event(typ, { bubbles: true });
    const punkt = { clientY: y };
    Object.defineProperty(ereignis, 'touches', { value: typ === 'touchend' ? [] : [punkt] });
    Object.defineProperty(ereignis, 'changedTouches', { value: [punkt] });
    ziel.dispatchEvent(ereignis);
  };
  tupfer('touchstart', von);
  tupfer('touchend', bis);
}

async function belegKlicken(fixture: Fixture, nummer: number): Promise<void> {
  pruef(fixture, `beleg-${nummer}`)!.click();
  await beruhigen(fixture);
}

/** Erhebt den Zustand der Blase **in einem Zug**.
 *
 * Nicht drei Abfragen nacheinander: Die Frage ist nicht, ob die Karte
 * irgendwann die Blase ist und der Schleier irgendwann an, sondern ob beides
 * gleichzeitig gilt. Dieselbe Lehre wie F-39.
 */
function blase(fixture: Fixture): {
  sheet: boolean;
  offen: boolean;
  voll: boolean;
  schleier: boolean;
  ansicht: string | null;
} {
  const karte = el(fixture, '#sources');
  const schleier = pruef(fixture, 'schleier');
  return {
    sheet: karte?.classList.contains('sheet') ?? false,
    offen: karte?.classList.contains('is-open') ?? false,
    voll: karte?.classList.contains('is-full') ?? false,
    schleier: schleier?.classList.contains('is-on') ?? false,
    ansicht: el(fixture, '.workspace')?.getAttribute('data-view') ?? null,
  };
}

describe('Die Ansicht auf schmalen Geraeten', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  describe('Umschalter', () => {
    it('steht beim Oeffnen auf dem Chat', async () => {
      const fixture = await aufbauen(true);
      expect(blase(fixture).ansicht).toBe('chat');
      expect(pruef(fixture, 'ansicht-chat')!.getAttribute('aria-selected')).toBe('true');
      expect(pruef(fixture, 'ansicht-quellen')!.getAttribute('aria-selected')).toBe('false');
    });

    it('schaltet auf die Quellen um', async () => {
      const fixture = await aufbauen(true);

      pruef(fixture, 'ansicht-quellen')!.click();
      await beruhigen(fixture);

      expect(blase(fixture).ansicht).toBe('sources');
      expect(pruef(fixture, 'ansicht-quellen')!.getAttribute('aria-selected')).toBe('true');
    });

    it('nennt die Zahl der Quellen', async () => {
      const fixture = await aufbauen(true, [quelle(), quelle({ id: 'q-2' })]);
      expect(pruef(fixture, 'ansicht-quellen')!.textContent).toContain('2');
    });
  });

  describe('die Fundstelle als Blase', () => {
    it('oeffnet sich beim Klick auf einen Beleg', async () => {
      const fixture = await aufbauen(true);
      expect(blase(fixture).offen).toBe(false);

      await belegKlicken(fixture, 1);

      expect(blase(fixture)).toMatchObject({ sheet: true, offen: true, schleier: true });
    });

    it('bleibt auf breiten Fenstern aus', async () => {
      // Dort scrollt die Markierung in den Blick, so wie bisher.
      const fixture = await aufbauen(false);

      await belegKlicken(fixture, 1);

      expect(blase(fixture)).toMatchObject({ sheet: false, offen: false, schleier: false });
    });

    it('nimmt `data-view` weg, solange sie offen ist', async () => {
      // Sonst blendet `.workspace[data-view="chat"] #sources` genau die Karte
      // aus, die gerade die Blase ist.
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 1);
      expect(blase(fixture).ansicht).toBeNull();
    });

    it('verschwindet, wenn das Fenster breit wird', async () => {
      // Sonst truege die Quellenkarte die Klasse `sheet` in ein breites
      // Fenster -- und `styles.css` setzt die dort auf `display: none`.
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 1);
      expect(blase(fixture).offen).toBe(true);

      TestBed.inject(Fenster).setzenFuerTest(false);
      await beruhigen(fixture);

      expect(blase(fixture)).toMatchObject({ sheet: false, offen: false, schleier: false });
    });

    it('springt nicht auf, wenn ein Beleg am breiten Fenster angeklickt wurde', async () => {
      // Sonst steht nach dem Drehen des Geraets eine Blase da, die niemand
      // geoeffnet hat -- und sie verdeckt den Umschalter.
      const fixture = await aufbauen(false);
      await belegKlicken(fixture, 1);

      TestBed.inject(Fenster).setzenFuerTest(true);
      await beruhigen(fixture);

      expect(blase(fixture).offen).toBe(false);
    });

    it('zeigt Datei und Seite im Kopf', async () => {
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 2);
      expect(pruef(fixture, 'sheet-datei')!.textContent).toContain('bericht_2024.pdf');
      expect(pruef(fixture, 'sheet-seite')).not.toBeNull();
    });

    it('zaehlt die Fundstellen der Antwort', async () => {
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 2);
      expect(pruef(fixture, 'fundstelle-anzeige')!.textContent).toContain('Fundstelle 2 von 2');
    });

    it('geht zur naechsten Fundstelle und wieder herum', async () => {
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 1);

      pruef(fixture, 'fundstelle-vor')!.click();
      await beruhigen(fixture);
      expect(pruef(fixture, 'fundstelle-anzeige')!.textContent).toContain('Fundstelle 2 von 2');

      pruef(fixture, 'fundstelle-vor')!.click();
      await beruhigen(fixture);
      expect(pruef(fixture, 'fundstelle-anzeige')!.textContent).toContain('Fundstelle 1 von 2');
    });

    it('schaltet auf Vollbild und zurueck', async () => {
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 1);
      expect(blase(fixture).voll).toBe(false);

      pruef(fixture, 'sheet-vollbild')!.click();
      await beruhigen(fixture);
      expect(blase(fixture).voll).toBe(true);

      pruef(fixture, 'sheet-vollbild')!.click();
      await beruhigen(fixture);
      expect(blase(fixture).voll).toBe(false);
    });

    it('zeigt „Zurück zur Antwort“ nur, solange sie offen ist', async () => {
      const fixture = await aufbauen(true);
      expect(pruef(fixture, 'zurueck-zur-antwort')).toBeNull();

      await belegKlicken(fixture, 1);

      expect(pruef(fixture, 'zurueck-zur-antwort')).not.toBeNull();
    });
  });

  describe('die Blase geht zu', () => {
    const wege: Array<[string, string]> = [
      ['das Kreuz im Kopf', 'sheet-schliessen'],
      ['der Schleier', 'schleier'],
      ['„Zurück zur Antwort“', 'zurueck-zur-antwort'],
    ];

    for (const [name, testid] of wege) {
      it(`${name} schliesst sie`, async () => {
        const fixture = await aufbauen(true);
        await belegKlicken(fixture, 1);

        pruef(fixture, testid)!.click();
        await beruhigen(fixture);

        expect(blase(fixture)).toMatchObject({ offen: false, schleier: false, ansicht: 'chat' });
      });
    }

    it('Escape schliesst sie', async () => {
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 1);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await beruhigen(fixture);

      expect(blase(fixture).offen).toBe(false);
    });

    it('Escape raeumt genau eine Schicht ab, und zwar die oberste', async () => {
      // Die Taste gehoert dem obersten Fenster -- dieselbe Lehre wie F-44,
      // nur eine Schicht hoeher. Geprueft am breiten Fenster, weil sich die
      // Faelle nur dort uebereinanderlegen lassen: Steht die Blase, ist der
      // Kartenkopf weg und mit ihm jeder Knopf, der einen Dialog oeffnet.
      const fixture = await aufbauen(false);
      pruef(fixture, 'quellen-vollbild')!.click();
      await beruhigen(fixture);
      expect(el(fixture, '#sources')!.classList.contains('is-fullscreen')).toBe(true);

      pruef(fixture, 'quellen-verwalten')!.click();
      await beruhigen(fixture);
      expect(pruef(fixture, 'dialog-verwalten')).not.toBeNull();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await beruhigen(fixture);

      // Der Dialog geht zu, das Vollbild bleibt. Vorher nahm dieselbe Taste
      // beides auf einmal.
      expect(pruef(fixture, 'dialog-verwalten')).toBeNull();
      expect(el(fixture, '#sources')!.classList.contains('is-fullscreen')).toBe(true);
    });
  });

  describe('Quellen verwalten bleibt erreichbar', () => {
    it('steht auf schmalen Geraeten in der Quellenleiste', async () => {
      // `.card__tools` blendet `styles.css` unter 768 Pixeln aus; stuende der
      // Knopf nur dort, gaebe es auf dem Telefon kein Umbenennen, kein
      // Herunterladen und kein Entfernen mehr.
      const fixture = await aufbauen(true);
      const knopf = pruef(fixture, 'quellen-verwalten')!;
      expect(knopf).not.toBeNull();
      expect(knopf.closest('.sources__tabs')).not.toBeNull();
      expect(knopf.closest('.card__tools')).toBeNull();
    });

    it('steht auf breiten Fenstern im Kartenkopf', async () => {
      const fixture = await aufbauen(false);
      const knopf = pruef(fixture, 'quellen-verwalten')!;
      expect(knopf.closest('.card__tools')).not.toBeNull();
    });

    it('steht nie zweimal da', async () => {
      // Zwei Knoepfe mit derselben Kennung waeren fuer jeden Test ein Rätsel.
      for (const schmal of [true, false]) {
        TestBed.resetTestingModule();
        const fixture = await aufbauen(schmal);
        const alle = fixture.nativeElement.querySelectorAll(
          '[data-testid="quellen-verwalten"]',
        ) as NodeListOf<HTMLElement>;
        expect(alle, `schmal=${schmal}`).toHaveLength(1);
      }
    });
  });
  describe('was hinter dem Schleier liegt', () => {
    it('ist inert, solange die Blase offen ist', async () => {
      // Der Schleier nimmt dem Chat die Maus, nicht die Tastatur. Ohne
      // `inert` lief der Tabulator erst durch Belegziffern und Fragefeld
      // dahinter. Dass daraus wirklich eine Sperre fuer den Fokus wird,
      // prueft der Browsertest -- jsdom setzt `inert` nicht um.
      const fixture = await aufbauen(true);
      expect(el(fixture, 'app-chat-karte')!.hasAttribute('inert')).toBe(false);

      await belegKlicken(fixture, 1);
      expect(el(fixture, 'app-chat-karte')!.hasAttribute('inert')).toBe(true);

      pruef(fixture, 'sheet-schliessen')!.click();
      await beruhigen(fixture);
      expect(el(fixture, 'app-chat-karte')!.hasAttribute('inert')).toBe(false);
    });

    it('bleibt am breiten Fenster bedienbar', async () => {
      // Dort gibt es keinen Schleier ueber dem Chat -- ein `inert` waere hier
      // kein Schoenheitsfehler, sondern eine tote Haelfte der Seite.
      const fixture = await aufbauen(false);
      await belegKlicken(fixture, 1);
      expect(el(fixture, 'app-chat-karte')!.hasAttribute('inert')).toBe(false);
    });
  });

  describe('die Wischgeste', () => {
    /* Die Referenz gibt vor: nach oben vergroessern, nach unten verkleinern,
     * aus dem kleinen Zustand nach unten schliessen -- und das alles nur am
     * Griff oder am Kopf, nicht im Dokument. Vierzig Pixel sind die Schwelle.
     *
     * Vorher gab es dazu keinen einzigen Test: Die Geste tat von Anfang an,
     * was sie sollte, und wurde gerade deshalb nie geprueft. */

    async function offeneBlase(): Promise<Fixture> {
      const fixture = await aufbauen(true);
      await belegKlicken(fixture, 1);
      return fixture;
    }

    it('nach oben macht sie gross', async () => {
      const fixture = await offeneBlase();
      expect(blase(fixture).voll).toBe(false);

      wischen(fixture, '.sheet__grip', 400, 280);
      await beruhigen(fixture);

      expect(blase(fixture)).toMatchObject({ offen: true, voll: true });
    });

    it('noch einmal nach oben laesst sie gross', async () => {
      // Nach oben vergroessert, es schaltet nicht um: Die Referenz fuegt
      // `is-full` hinzu, sie wechselt es nicht. Wer hier einen Umschalter
      // einbaut, klappt die Blase beim zweiten Wisch wieder zusammen.
      const fixture = await offeneBlase();
      wischen(fixture, '.sheet__grip', 400, 280);
      await beruhigen(fixture);

      wischen(fixture, '.sheet__grip', 400, 280);
      await beruhigen(fixture);

      expect(blase(fixture).voll).toBe(true);
    });

    it('nach unten macht die grosse Blase wieder klein, ohne sie zu schliessen', async () => {
      const fixture = await offeneBlase();
      wischen(fixture, '.sheet__grip', 400, 280);
      await beruhigen(fixture);

      wischen(fixture, '.sheet__head', 280, 400);
      await beruhigen(fixture);

      expect(blase(fixture)).toMatchObject({ offen: true, voll: false });
    });

    it('nach unten schliesst die kleine Blase', async () => {
      const fixture = await offeneBlase();

      wischen(fixture, '.sheet__head', 280, 400);
      await beruhigen(fixture);

      expect(blase(fixture)).toMatchObject({ offen: false, schleier: false, ansicht: 'chat' });
    });

    /* Nach **jedem** Wisch nachsehen, nicht erst am Ende.
     *
     * Die erste Fassung dieser beiden Tests wischte hin und zurueck und
     * verglich den Endzustand -- und war damit blind: Mit abgeschalteter
     * Schwelle vergroesserte der erste Wisch und der zweite verkleinerte
     * wieder, unterm Strich sah alles unveraendert aus. Beide Gegenproben
     * blieben gruen. Dieselbe Falle wie F-45: Eine Pruefung, die zwei
     * gegenlaeufige Schritte zusammen misst, misst gar nichts. */

    it('ein kurzer Wisch bewegt nichts', async () => {
      // Sonst schliesst schon ein Wackeln beim Antippen die Blase.
      const fixture = await offeneBlase();

      wischen(fixture, '.sheet__head', 400, 361);
      await beruhigen(fixture);
      expect(blase(fixture), 'nach 39 Pixeln nach oben').toMatchObject({
        offen: true,
        voll: false,
      });

      wischen(fixture, '.sheet__head', 400, 439);
      await beruhigen(fixture);
      expect(blase(fixture), 'nach 39 Pixeln nach unten').toMatchObject({
        offen: true,
        voll: false,
      });
    });

    it('ein Wisch ausserhalb von Griff und Kopf bewegt nichts', async () => {
      // Im Dokument blaettert und scrollt man -- dabei darf die Blase weder
      // aufgehen noch zugehen. Geprueft am Fuss der Blase: Der liegt
      // innerhalb der Karte, gehoert aber nicht zur Greifflaeche.
      const fixture = await offeneBlase();
      expect(el(fixture, '#sources .sheet__foot'), 'der Fuss fehlt').not.toBeNull();

      wischen(fixture, '.sheet__foot', 700, 500);
      await beruhigen(fixture);
      expect(blase(fixture), 'nach oben gewischt').toMatchObject({ offen: true, voll: false });

      wischen(fixture, '.sheet__foot', 500, 700);
      await beruhigen(fixture);
      expect(blase(fixture), 'nach unten gewischt').toMatchObject({ offen: true, voll: false });
    });
  });
});
