import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Notebook, NotebookListItem } from '../core/api-model';
import { Notizbuecher } from './notizbuecher';

/**
 * Das Anlegen eines Notizbuchs lief gegen den ersten Listenabruf.
 *
 * Das Formular steht ausserhalb von `@if (laedt())` und ist benutzbar, bevor
 * die Liste geladen ist. Wer sofort tippt und abschickt, hatte zwei Anfragen
 * gleichzeitig unterwegs: den GET aus dem Konstruktor und den POST. Welche
 * zuerst beantwortet wurde, entschied nicht der Code, sondern das Netz -- und
 * beide Reihenfolgen waren falsch:
 *
 * - Antwort des GET aelter als der POST: Sie setzt die ganze Liste und
 *   verschluckt das eben angelegte Notizbuch. Der Browsertest wartete dann
 *   30 s auf einen Verweis, den es nie gab.
 * - Antwort des GET juenger als der POST: Sie enthaelt das neue Notizbuch
 *   bereits, und `anlegen()` stellte eine zweite Zeile davor. Playwright
 *   meldete „resolved to 2 elements".
 *
 * Beides ist in der CI aufgetreten, siehe F-33. Behoben ist es nicht durch
 * Entdoppeln, sondern durch eine feste Reihenfolge: Der POST geht erst raus,
 * wenn der erste Listenabruf beantwortet ist. Damit kann seine Antwort nichts
 * mehr ueberschreiben und das neue Notizbuch noch nicht enthalten.
 */

/** Ein Api-Double, dessen Antworten einzeln von Hand freigegeben werden. */
class ApiDouble {
  private listeAufloesen!: (nb: NotebookListItem[]) => void;
  private listeAblehnenMit!: (fehler: unknown) => void;
  private readonly listeVersprechen = new Promise<NotebookListItem[]>((auf, ab) => {
    this.listeAufloesen = auf;
    this.listeAblehnenMit = ab;
  });

  private anlegenAufloesen!: (nb: Notebook) => void;
  private readonly anlegenVersprechen = new Promise<Notebook>((r) => {
    this.anlegenAufloesen = r;
  });

  listeGerufen = 0;
  anlegenGerufen = 0;
  zuletztAngelegt: string | null = null;

  notebooks(): Promise<NotebookListItem[]> {
    this.listeGerufen += 1;
    return this.listeVersprechen;
  }

  notebookAnlegen(title: string): Promise<Notebook> {
    this.anlegenGerufen += 1;
    this.zuletztAngelegt = title;
    return this.anlegenVersprechen;
  }

  /** Beantwortet den GET aus dem Konstruktor. */
  listeBeantworten(nb: NotebookListItem[]): void {
    this.listeAufloesen(nb);
  }

  /** Laesst den GET scheitern. */
  listeAblehnen(fehler: Error): void {
    this.listeAblehnenMit(fehler);
  }

  /** Beantwortet den POST aus dem Formular. */
  anlegenBeantworten(nb: Notebook): void {
    this.anlegenAufloesen(nb);
  }
}

function notizbuch(id: string, title: string): NotebookListItem {
  return {
    id,
    title,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    // Die Uebersicht liest diese Angaben jetzt von der Liste. Fuer die Frage
    // dieser Datei -- die Reihenfolge von GET und POST -- sind sie belanglos;
    // sie muessen nur vorhanden sein, weil die Karte sie unbedingt erwartet.
    source_count: 0,
    source_preview: [],
    last_question_at: null,
  };
}

const NEU = notizbuch('neu-1', 'Durchklicken 1798470555371');
const ALT = notizbuch('alt-1', 'Schon da');

type Fixture = ReturnType<typeof TestBed.createComponent<Notizbuecher>>;

describe('Notizbuecher: Anlegen waehrend der erste Listenabruf laeuft', () => {
  let api: ApiDouble;

  beforeEach(() => {
    api = new ApiDouble();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Api, useValue: api },
      ],
    });
  });

  /**
   * Laesst alle offenen Mikrotasks durchlaufen und rendert danach.
   *
   * `whenStable()` allein genuegt nicht: Ein von Hand aufgeloestes Versprechen
   * ist keine Aufgabe, auf die Angular wartet, und die Fortsetzung in der
   * Komponente liefe sonst erst nach der Zusicherung.
   */
  async function beruhigen(fixture: Fixture): Promise<void> {
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  /** Baut die Komponente auf; der Konstruktor startet den Listenabruf. */
  async function aufbauen(): Promise<Fixture> {
    const fixture = TestBed.createComponent(Notizbuecher);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  /** Oeffnet den Dialog "Neues Notizbuch".
   *
   * Seit der Uebernahme der Design-Referenz steht das Eingabefeld nicht mehr
   * dauerhaft auf der Seite, sondern in einem Dialog. Der Knopf, der ihn
   * oeffnet, liegt weiterhin ausserhalb von `@if (laedt())` -- die Frage
   * dieser Datei, ob das Anlegen schon vor dem Listenabruf beginnen kann,
   * bleibt damit dieselbe.
   */
  async function dialogOeffnen(fixture: Fixture): Promise<void> {
    const knopf = fixture.nativeElement.querySelector(
      '[data-testid="neu-oeffnen"]',
    ) as HTMLButtonElement | null;
    expect(knopf, 'Der Knopf steht vor dem Laden der Liste zur Verfuegung').toBeTruthy();
    knopf!.click();
    await beruhigen(fixture);
  }

  /** Tippt einen Titel und schickt das Formular ab. */
  async function anlegen(fixture: Fixture, titel: string): Promise<void> {
    await dialogOeffnen(fixture);
    const feld = fixture.nativeElement.querySelector(
      '[data-testid="neuer-titel"]',
    ) as HTMLInputElement | null;
    expect(feld, 'Das Eingabefeld steht vor dem Laden der Liste zur Verfuegung').toBeTruthy();
    feld!.value = titel;
    feld!.dispatchEvent(new Event('input'));
    await beruhigen(fixture);
    (
      fixture.nativeElement.querySelector('[data-testid="dialog-anlegen"] form') as HTMLFormElement
    ).dispatchEvent(new Event('submit'));
    await beruhigen(fixture);
  }

  /** Alle gerenderten Verweise auf ein bestimmtes Notizbuch. */
  function verweise(fixture: Fixture, id: string): Element[] {
    const treffer = fixture.nativeElement.querySelectorAll(
      `[data-testid="notizbuch-${id}"]`,
    ) as NodeListOf<Element>;
    return Array.from(treffer);
  }

  /** Die Reihenfolge der gerenderten Verweise. */
  function reihenfolge(fixture: Fixture): (string | null)[] {
    const treffer = fixture.nativeElement.querySelectorAll(
      '.grid a.nb-card',
    ) as NodeListOf<Element>;
    return Array.from(treffer).map((a) => a.getAttribute('data-testid'));
  }

  it('das Formular ist schon benutzbar, bevor die Liste geladen ist', async () => {
    const fixture = await aufbauen();
    await dialogOeffnen(fixture);

    expect(api.listeGerufen).toBe(1);
    expect(fixture.nativeElement.querySelector('[data-testid="neuer-titel"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-testid="anlegen"]')).toBeTruthy();
  });

  it('der POST geht erst raus, wenn der erste Listenabruf beantwortet ist', async () => {
    const fixture = await aufbauen();
    await anlegen(fixture, NEU.title);

    expect(api.anlegenGerufen, 'Solange die Liste unterwegs ist, darf nichts angelegt werden').toBe(
      0,
    );

    api.listeBeantworten([ALT]);
    await beruhigen(fixture);

    expect(api.anlegenGerufen, 'Nach der Antwort geht der POST raus').toBe(1);
    expect(api.zuletztAngelegt).toBe(NEU.title);
  });

  it('das neue Notizbuch steht genau einmal in der Liste und vorne', async () => {
    const fixture = await aufbauen();
    await anlegen(fixture, NEU.title);

    api.listeBeantworten([ALT]);
    await beruhigen(fixture);
    api.anlegenBeantworten(NEU);
    await beruhigen(fixture);

    expect(
      verweise(fixture, NEU.id).length,
      'Dasselbe Notizbuch darf nicht zweimal in der Liste stehen',
    ).toBe(1);
    expect(
      verweise(fixture, ALT.id).length,
      'Das vorhandene Notizbuch darf nicht verloren gehen',
    ).toBe(1);
    expect(reihenfolge(fixture)).toEqual([`notizbuch-${NEU.id}`, `notizbuch-${ALT.id}`]);
  });

  it('die Antwort des Listenabrufs kann das neue Notizbuch nicht mehr verschlucken', async () => {
    const fixture = await aufbauen();
    await anlegen(fixture, NEU.title);

    // Die Liste wird beantwortet, dann der POST. Eine spaetere Antwort des
    // Abrufs gibt es nicht mehr -- er ist bereits verbraucht.
    api.listeBeantworten([ALT]);
    await beruhigen(fixture);
    api.anlegenBeantworten(NEU);
    await beruhigen(fixture);

    expect(api.listeGerufen, 'Es gibt genau einen Listenabruf').toBe(1);
    expect(
      verweise(fixture, NEU.id).length,
      'Das eben angelegte Notizbuch darf nicht wieder verschwinden',
    ).toBe(1);
  });

  it('auch wenn der POST zuerst fertig ist, ueberschreibt der Listenabruf nichts', async () => {
    const fixture = await aufbauen();
    await anlegen(fixture, NEU.title);

    // Die Antwort auf den POST wird freigegeben, bevor die Liste da ist. Mit
    // der festen Reihenfolge ist der POST zu diesem Zeitpunkt noch gar nicht
    // raus -- er geht erst nach der Liste raus und wird dann sofort fertig.
    // Ohne die Reihenfolge waere die Liste die spaetere Antwort und wuerde das
    // neue Notizbuch wieder aus der Anzeige werfen. Genau das war das
    // 30-Sekunden-Zeitlimit in der CI.
    api.anlegenBeantworten(NEU);
    await beruhigen(fixture);
    api.listeBeantworten([ALT]);
    await beruhigen(fixture);

    expect(
      verweise(fixture, NEU.id).length,
      'Das eben angelegte Notizbuch darf nicht wieder verschwinden',
    ).toBe(1);
    expect(verweise(fixture, ALT.id).length).toBe(1);
  });

  it('ein gescheiterter Listenabruf blockiert das Anlegen nicht', async () => {
    const fixture = await aufbauen();
    await anlegen(fixture, NEU.title);

    api.listeAblehnen(new Error('Netz weg'));
    await beruhigen(fixture);

    expect(api.anlegenGerufen, 'Auch nach einem Fehler geht der POST raus').toBe(1);

    api.anlegenBeantworten(NEU);
    await beruhigen(fixture);

    expect(verweise(fixture, NEU.id).length).toBe(1);
  });

  it('nach dem Anlegen ist das Eingabefeld wieder leer', async () => {
    const fixture = await aufbauen();
    await anlegen(fixture, NEU.title);
    api.listeBeantworten([ALT]);
    await beruhigen(fixture);
    api.anlegenBeantworten(NEU);
    await beruhigen(fixture);

    // Der Dialog schliesst sich nach dem Anlegen. Zugesichert bleibt, was
    // zugesichert war: Ein einmal getippter Titel darf beim naechsten Anlegen
    // nicht wieder dastehen.
    await dialogOeffnen(fixture);
    const feld = fixture.nativeElement.querySelector(
      '[data-testid="neuer-titel"]',
    ) as HTMLInputElement;
    expect(feld.value).toBe('');
  });

  it('ohne Wettlauf bleibt das Anlegen unveraendert', async () => {
    const fixture = await aufbauen();

    // Erst laden lassen, dann anlegen - der haeufige Fall.
    api.listeBeantworten([ALT]);
    await beruhigen(fixture);
    expect(verweise(fixture, ALT.id).length).toBe(1);

    await anlegen(fixture, NEU.title);
    expect(api.anlegenGerufen, 'Ist die Liste schon da, wird nicht gewartet').toBe(1);

    api.anlegenBeantworten(NEU);
    await beruhigen(fixture);

    expect(reihenfolge(fixture)).toEqual([`notizbuch-${NEU.id}`, `notizbuch-${ALT.id}`]);
  });

  it('ein leerer Titel legt nichts an', async () => {
    const fixture = await aufbauen();
    api.listeBeantworten([ALT]);
    await beruhigen(fixture);

    await anlegen(fixture, '   ');

    expect(api.anlegenGerufen).toBe(0);
  });
});
