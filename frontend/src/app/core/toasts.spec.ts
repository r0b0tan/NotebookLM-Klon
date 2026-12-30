import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Fenster } from './fenster';
import { UNTERKANTE_RANG, Toastabstand } from './toastabstand';
import { TOAST_DAUER, TOAST_MAX, TOAST_MAX_SCHMAL, ToastRegion, Toasts } from './toasts';

/**
 * Toasts -- Abschnitt 7 der Referenz.
 *
 * Dieser Dienst hat `Hinweise` abgeloest; dessen Zusicherungen stehen deshalb
 * hier weiter: die Obergrenze, dass der **aelteste** verdraengt wird, und das
 * Zusammenfassen nach Herkunft. Dazu das Neue -- Arten, Dauern, Rollen und
 * das zweistufige Entfernen.
 *
 * **Warum so viel um `animationend`:** Der Timer laeuft im CSS, nicht in
 * JavaScript. Hier gibt es kein CSS, also feuert keine Animation von selbst;
 * die Tests loesen sie aus. Was sie damit pruefen, ist nicht die Animation,
 * sondern die Verdrahtung -- und genau die war der Grund, es so zu bauen:
 * Pausiert die Animation bei Hover, pausiert das Schliessen mit.
 */

type Fixture = ComponentFixture<ToastRegion>;

/** Nur der Dienst. Er zieht sich `Fenster` -- also kein `new Toasts()`. */
function dienst(schmal = false): Toasts {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  TestBed.inject(Fenster).setzenFuerTest(schmal);
  return TestBed.inject(Toasts);
}

function aufbauen(schmal = false): { fixture: Fixture; toasts: Toasts } {
  const toasts = dienst(schmal);
  const fixture = TestBed.createComponent(ToastRegion);
  fixture.detectChanges();
  return { fixture, toasts };
}

function el(fixture: Fixture, testid: string): HTMLElement | null {
  return fixture.nativeElement.querySelector(`[data-testid="${testid}"]`);
}

function kaesten(fixture: Fixture): HTMLElement[] {
  return [...fixture.nativeElement.querySelectorAll('.toast')];
}

/** Stellt das Ende einer CSS-Animation an einem Element nach. */
function bewegungEnde(ziel: Element): void {
  ziel.dispatchEvent(new Event('animationend', { bubbles: true }));
}

/**
 * Stellt eine Wischgeste nach.
 *
 * Von Hand gebaut, weil jsdom kein `PointerEvent` kennt -- dieselbe Stelle
 * wie bei der Wischgeste der Fundstellen-Blase in `mobil.spec.ts`. Gewischt
 * wird in Schritten, nicht in einem Sprung: Ohne ein `pointermove` dazwischen
 * wuesste die Komponente am Ende nicht, wie weit es ging, und der Test
 * pruefte eine Rechnung, die es im Browser so nie gibt.
 */
function wischen(ziel: Element, dx: number, dy: number): void {
  const tupfer = (typ: string, x: number, y: number): void => {
    const e = new Event(typ, { bubbles: true });
    Object.defineProperties(e, {
      clientX: { value: x },
      clientY: { value: y },
      target: { value: ziel },
    });
    ziel.dispatchEvent(e);
  };
  tupfer('pointerdown', 0, 0);
  tupfer('pointermove', dx, dy);
  tupfer('pointerup', dx, dy);
}

describe('Toasts', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  describe('der Dienst', () => {
    it('zeigt einen gemeldeten Toast', () => {
      const toasts = dienst();
      toasts.zeigen('Notizbuch gelöscht');

      expect(toasts.alle()).toHaveLength(1);
      expect(toasts.alle()[0].titel).toBe('Notizbuch gelöscht');
      expect(toasts.alle()[0].art).toBe('neutral');
    });

    it('die Obergrenze ist drei', () => {
      expect(TOAST_MAX).toBe(3);
    });

    it('nur der Fehler bleibt ohne Zeitablauf stehen', () => {
      // Die Zahlen stehen so in der Referenz. Sie hier festzuhalten ist kein
      // Selbstzweck: Die Dauer ist der ganze Unterschied zwischen einer
      // Bestaetigung und einer Nachricht, die niemand verpassen darf.
      expect(TOAST_DAUER).toEqual({ erfolg: 4000, neutral: 4000, warnung: 6000, fehler: null });
    });

    it('stapelt bis zur Obergrenze', () => {
      const toasts = dienst();
      toasts.zeigen('eins');
      toasts.zeigen('zwei');
      toasts.zeigen('drei');

      expect(
        toasts
          .alle()
          .filter((t) => !t.verlaesst)
          .map((t) => t.titel),
      ).toEqual(['eins', 'zwei', 'drei']);
    });

    it('der vierte verdraengt den aeltesten, nicht den neuesten', () => {
      const toasts = dienst();
      for (const titel of ['eins', 'zwei', 'drei', 'vier']) {
        toasts.zeigen(titel);
      }

      expect(
        toasts
          .alle()
          .filter((t) => !t.verlaesst)
          .map((t) => t.titel),
      ).toEqual(['zwei', 'drei', 'vier']);
      // Verdraengt heisst nicht sofort weg: Der aelteste blendet aus wie ein
      // weggeklickter, sonst verschwaende er mitten in der Bewegung.
      expect(toasts.alle().find((t) => t.titel === 'eins')?.verlaesst).toBe(true);
    });

    it('auch nach vielen Meldungen bleiben es drei', () => {
      const toasts = dienst();
      for (let i = 0; i < 20; i++) {
        const lebend = toasts.alle().filter((t) => !t.verlaesst);
        expect(lebend.length).toBeLessThanOrEqual(TOAST_MAX);
        toasts.zeigen(`Nummer ${i}`);
      }

      expect(toasts.alle().filter((t) => !t.verlaesst)).toHaveLength(TOAST_MAX);
    });

    it('dieselbe Herkunft meldet nicht zweimal', () => {
      // Sonst fuellt eine Abfrageschleife die Obergrenze mit derselben Zeile.
      const toasts = dienst();
      toasts.zeigen('erster Versuch', { herkunft: 'quelle-1' });
      toasts.zeigen('zweiter Versuch', { herkunft: 'quelle-1' });

      expect(toasts.alle()).toHaveLength(1);
      expect(toasts.alle()[0].titel).toBe('zweiter Versuch');
    });

    it('verschiedene Herkuenfte stapeln sich sehr wohl', () => {
      const toasts = dienst();
      toasts.zeigen('eins', { herkunft: 'quelle-1' });
      toasts.zeigen('zwei', { herkunft: 'quelle-2' });

      expect(toasts.alle()).toHaveLength(2);
    });

    it('ohne Herkunft wird nichts zusammengefasst', () => {
      const toasts = dienst();
      toasts.zeigen('derselbe Text');
      toasts.zeigen('derselbe Text');

      expect(toasts.alle()).toHaveLength(2);
    });

    it('schliessen blendet aus, entfernen raeumt weg', () => {
      // Zwei Schritte, und der erste darf den Toast nicht schon wegnehmen:
      // Sonst gaebe es nichts mehr, woran die Ausblendbewegung laufen koennte.
      const toasts = dienst();
      const id = toasts.zeigen('eins');

      toasts.schliessen(id);
      expect(toasts.alle()).toHaveLength(1);
      expect(toasts.alle()[0].verlaesst).toBe(true);

      toasts.entfernen(id);
      expect(toasts.alle()).toHaveLength(0);
    });

    it('schliessenNach raeumt alles einer Herkunft weg', () => {
      // Fuer den gelungenen zweiten Versuch: Ein Fehler-Toast bleibt sonst
      // stehen, obwohl dieselbe Handlung inzwischen geklappt hat.
      const toasts = dienst();
      toasts.zeigen('erster Fehlschlag', { art: 'fehler', herkunft: 'frage' });
      toasts.zeigen('etwas anderes', { herkunft: 'upload' });

      toasts.schliessenNach('frage');

      expect(toasts.alle().map((x) => [x.herkunft, x.verlaesst])).toEqual([
        ['frage', true],
        ['upload', false],
      ]);
    });

    it('schliessenNach ohne Treffer tut nichts', () => {
      const toasts = dienst();
      toasts.zeigen('eins', { herkunft: 'frage' });

      toasts.schliessenNach('etwas-anderes');

      expect(toasts.alle()[0].verlaesst).toBe(false);
    });

    it('eine unbekannte Kennung entfernt nichts', () => {
      const toasts = dienst();
      toasts.zeigen('eins');

      toasts.entfernen(999);

      expect(toasts.alle()).toHaveLength(1);
    });

    it('leeren raeumt alles weg', () => {
      const toasts = dienst();
      toasts.zeigen('eins');
      toasts.zeigen('zwei');

      toasts.leeren();

      expect(toasts.alle()).toHaveLength(0);
    });
  });

  describe('die Region', () => {
    it('steht auch leer im DOM und ist eine Live-Region', () => {
      // Eine Live-Region muss da sein, **bevor** sich ihr Inhalt aendert.
      // Haengt sie an einem @if, bekommt eine Vorlesehilfe den ersten Toast
      // nicht mit -- dann waere die Region fuer genau den Fall nutzlos, fuer
      // den es sie gibt.
      const { fixture } = aufbauen();

      const region = el(fixture, 'toasts');
      expect(region).not.toBeNull();
      expect(region!.getAttribute('aria-live')).toBe('polite');
      expect(kaesten(fixture)).toHaveLength(0);
    });

    it('zeigt Titel und Zusatz', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('Quelle entfernt', { text: 'bericht.pdf' });
      fixture.detectChanges();

      const kasten = kaesten(fixture)[0];
      expect(kasten.querySelector('.toast__title')!.textContent!.trim()).toBe('Quelle entfernt');
      expect(kasten.querySelector('.toast__text')!.textContent!.trim()).toBe('bericht.pdf');
    });

    it('laesst den Zusatz weg, wenn es keinen gibt', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('Link kopiert');
      fixture.detectChanges();

      expect(kaesten(fixture)[0].querySelector('.toast__text')).toBeNull();
    });

    it('traegt die Klasse der Art, neutral keine', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('a', { art: 'erfolg' });
      toasts.zeigen('b', { art: 'warnung' });
      toasts.zeigen('c', { art: 'neutral' });
      fixture.detectChanges();

      const klassen = kaesten(fixture).map((k) =>
        [...k.classList].filter((c) => c.startsWith('toast--')),
      );
      expect(klassen).toEqual([['toast--success'], ['toast--warning'], []]);
    });

    it('der Fehler meldet sich als alert, alles andere als status', () => {
      // Der Unterschied ist nicht kosmetisch: `alert` unterbricht die
      // Vorlesehilfe, `status` wartet. Eine Bestaetigung, die jemandem ins
      // Wort faellt, waere genauso falsch wie ein Fehler, der wartet.
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('a', { art: 'fehler' });
      toasts.zeigen('b', { art: 'erfolg' });
      fixture.detectChanges();

      expect(kaesten(fixture).map((k) => k.getAttribute('role'))).toEqual(['alert', 'status']);
    });

    it('der Fehler bekommt keine Restzeit-Leiste', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('Speichern fehlgeschlagen', { art: 'fehler' });
      fixture.detectChanges();

      expect(kaesten(fixture)[0].querySelector('.toast__timer')).toBeNull();
    });

    it('die Dauer steht als CSS-Variable am Toast', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('Achtung', { art: 'warnung' });
      fixture.detectChanges();

      expect(kaesten(fixture)[0].style.getPropertyValue('--toast-duration')).toBe('6000ms');
    });

    it('die abgelaufene Restzeit schliesst den Toast', () => {
      const { fixture, toasts } = aufbauen();
      const id = toasts.zeigen('Notizbuch gespeichert', { art: 'erfolg' });
      fixture.detectChanges();

      bewegungEnde(kaesten(fixture)[0].querySelector('.toast__timer > i')!);
      fixture.detectChanges();

      expect(toasts.alle().find((t) => t.id === id)!.verlaesst).toBe(true);
      expect(kaesten(fixture)[0].classList.contains('is-leaving')).toBe(true);
    });

    it('erst das Ende der Ausblendbewegung nimmt ihn aus dem DOM', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('eins');
      fixture.detectChanges();

      toasts.schliessen(toasts.alle()[0].id);
      fixture.detectChanges();
      expect(kaesten(fixture)).toHaveLength(1);

      bewegungEnde(kaesten(fixture)[0]);
      fixture.detectChanges();
      expect(kaesten(fixture)).toHaveLength(0);
    });

    it('das Ende des Einschwebens raeumt ihn nicht weg', () => {
      // Beide Bewegungen enden mit demselben Ereignis. Wer sie nicht
      // auseinanderhaelt, loescht den Toast direkt nach seinem Auftritt.
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('eins');
      fixture.detectChanges();

      bewegungEnde(kaesten(fixture)[0]);
      fixture.detectChanges();

      expect(kaesten(fixture)).toHaveLength(1);
      expect(kaesten(fixture)[0].classList.contains('is-entering')).toBe(false);
    });

    it('der Schliessen-Knopf blendet aus', () => {
      const { fixture, toasts } = aufbauen();
      const id = toasts.zeigen('eins');
      fixture.detectChanges();

      el(fixture, `toast-schliessen-${id}`)!.click();
      fixture.detectChanges();

      expect(toasts.alle()[0].verlaesst).toBe(true);
    });

    it('die Aktion tut etwas und schliesst danach', () => {
      const { fixture, toasts } = aufbauen();
      const tun = vi.fn();
      const id = toasts.zeigen('Upload abgebrochen', {
        art: 'fehler',
        aktion: { text: 'Erneut', tun },
      });
      fixture.detectChanges();

      el(fixture, `toast-aktion-${id}`)!.click();
      fixture.detectChanges();

      expect(tun).toHaveBeenCalledOnce();
      expect(toasts.alle()[0].verlaesst).toBe(true);
    });

    it('ohne Aktion steht dort kein Knopf', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('Link kopiert');
      fixture.detectChanges();

      expect(kaesten(fixture)[0].querySelector('.toast__action')).toBeNull();
      // Der Schliesser bleibt -- er ist der Weg fuer Tastatur und Vorlesehilfe.
      expect(kaesten(fixture)[0].querySelector('.toast__close')).not.toBeNull();
    });

    it('traegt den gemessenen Abstand als CSS-Variable', () => {
      // Auf schmalen Geraeten sitzt der Toast ueber dem, was unten liegt.
      // Welche Zahl das ist, misst die Anwendung -- fest verdrahtete 65 px
      // waeren falsch, sobald eine Tastatur aufgeht oder ein Text umbricht.
      const { fixture } = aufbauen();
      const abstand = TestBed.inject(Toastabstand);
      const id = abstand.anmelden(UNTERKANTE_RANG.eingabe);
      abstand.messen(id, 88);
      fixture.detectChanges();

      expect(el(fixture, 'toasts')!.style.getPropertyValue('--toast-offset')).toBe('88px');
    });

    it('der neueste steht unten', () => {
      const { fixture, toasts } = aufbauen();
      toasts.zeigen('zuerst');
      toasts.zeigen('zuletzt');
      fixture.detectChanges();

      const titel = kaesten(fixture).map((k) =>
        k.querySelector('.toast__title')!.textContent!.trim(),
      );
      expect(titel).toEqual(['zuerst', 'zuletzt']);
    });
  });

  describe('auf schmalen Geraeten', () => {
    it('liegen hoechstens zwei uebereinander', () => {
      // Drei Toasts ueber einem Telefonbildschirm verdecken die Unterhaltung,
      // um die es geht.
      const toasts = dienst(true);
      for (const titel of ['eins', 'zwei', 'drei']) {
        toasts.zeigen(titel);
      }

      expect(
        toasts
          .alle()
          .filter((t) => !t.verlaesst)
          .map((t) => t.titel),
      ).toEqual(['zwei', 'drei']);
    });

    it('breit bleiben es drei', () => {
      // Die Gegenrichtung desselben Falls: Die Grenze haengt an der Breite
      // und nicht daran, dass irgendwo zwei steht.
      const toasts = dienst(false);
      for (const titel of ['eins', 'zwei', 'drei']) {
        toasts.zeigen(titel);
      }

      expect(toasts.alle().filter((t) => !t.verlaesst)).toHaveLength(TOAST_MAX);
      expect(TOAST_MAX_SCHMAL).toBe(2);
    });

    it('ein Wischen nach unten schliesst', () => {
      const { fixture, toasts } = aufbauen(true);
      toasts.zeigen('eins');
      fixture.detectChanges();

      wischen(kaesten(fixture)[0], 0, 60);
      fixture.detectChanges();

      expect(toasts.alle()[0].verlaesst).toBe(true);
    });

    it('ein Wischen zur Seite schliesst', () => {
      const { fixture, toasts } = aufbauen(true);
      toasts.zeigen('eins');
      fixture.detectChanges();

      wischen(kaesten(fixture)[0], -120, 0);
      fixture.detectChanges();

      expect(toasts.alle()[0].verlaesst).toBe(true);
    });

    it('ein zu kurzes Wischen federt zurueck', () => {
      // Nach oben abgegrenzt, nicht nur nach unten: Ein Toast, der schon bei
      // zehn Pixeln verschwindet, waere beim Scrollen nicht zu halten.
      const { fixture, toasts } = aufbauen(true);
      toasts.zeigen('eins');
      fixture.detectChanges();

      wischen(kaesten(fixture)[0], 10, 20);
      fixture.detectChanges();

      expect(toasts.alle()[0].verlaesst).toBe(false);
      expect(kaesten(fixture)[0].classList.contains('is-settling')).toBe(true);
    });

    it('breit wischt gar nichts', () => {
      const { fixture, toasts } = aufbauen(false);
      toasts.zeigen('eins');
      fixture.detectChanges();

      wischen(kaesten(fixture)[0], 0, 200);
      fixture.detectChanges();

      expect(toasts.alle()[0].verlaesst).toBe(false);
    });

    it('auf einem Knopf faengt kein Zug an', () => {
      // Sonst waere der Schliesser nicht mehr zu treffen -- ausgerechnet der
      // Weg, den Tastatur und Vorlesehilfe nehmen.
      const { fixture, toasts } = aufbauen(true);
      const id = toasts.zeigen('eins');
      fixture.detectChanges();

      const knopf = el(fixture, `toast-schliessen-${id}`)!;
      wischen(knopf, 0, 200);
      fixture.detectChanges();

      // Gemessen wird das Ergebnis, nicht `is-dragging`: Nach der Geste ist
      // der Zug ohnehin beendet, die Klasse also in beiden Faellen weg. Eine
      // Zusicherung, die nicht fehlschlagen kann, sichert nichts zu (F-49).
      // Ohne die Sperre wuerde dieser Wischer den Toast schliessen.
      expect(toasts.alle()[0].verlaesst).toBe(false);
    });
  });
});

describe('Toastabstand', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('ohne Stelle ist der Abstand null', () => {
    expect(new Toastabstand().hoehe()).toBe(0);
  });

  it('nimmt die Hoehe der einen Stelle', () => {
    const a = new Toastabstand();
    a.messen(a.anmelden(UNTERKANTE_RANG.eingabe), 65);

    expect(a.hoehe()).toBe(65);
  });

  it('der hoehere Rang gewinnt, auch wenn er niedriger ist', () => {
    // Der Kern dieses Dienstes: Bei offener Blase sind Eingabefeld und
    // Blasenfuss beide sichtbar. Unten liegt der Fuss -- er deckt das
    // Eingabefeld ab, auch wenn er der flachere von beiden ist. Wer hier die
    // groesste Hoehe naehme, schoebe die Toasts ueber eine Leiste, die gar
    // nicht mehr zu sehen ist.
    const a = new Toastabstand();
    a.messen(a.anmelden(UNTERKANTE_RANG.eingabe), 65);
    a.messen(a.anmelden(UNTERKANTE_RANG.blasenfuss), 48);

    expect(a.hoehe()).toBe(48);
  });

  it('eine ausgeblendete Stelle verdeckt die darunter nicht', () => {
    // Der Fall, den der Nullfilter traegt: "Zurueck zur Antwort" steht im
    // Markup, ist aber ausserhalb des Vollbilds auf `display: none` -- es
    // misst sich als 0. Ohne den Filter gewaenne es trotzdem mit seinem
    // hoeheren Rang, und die Toasts klebten am Rand, obwohl das Eingabefeld
    // darunter liegt. Ein einzelner Eintrag mit Hoehe 0 beweist das nicht:
    // Dort kaeme auch ohne Filter 0 heraus.
    const a = new Toastabstand();
    a.messen(a.anmelden(UNTERKANTE_RANG.eingabe), 65);
    a.messen(a.anmelden(UNTERKANTE_RANG.zurueck), 0);

    expect(a.hoehe()).toBe(65);
  });

  it('ohne sichtbare Stelle bleibt es bei null', () => {
    // Die Quellen-Ansicht: Dort steht `display: none` am Chat.
    const a = new Toastabstand();
    a.messen(a.anmelden(UNTERKANTE_RANG.eingabe), 0);

    expect(a.hoehe()).toBe(0);
  });

  it('eine abgemeldete Stelle zaehlt nicht mehr', () => {
    const a = new Toastabstand();
    const eingabe = a.anmelden(UNTERKANTE_RANG.eingabe);
    a.messen(eingabe, 65);
    const fuss = a.anmelden(UNTERKANTE_RANG.blasenfuss);
    a.messen(fuss, 48);

    a.abmelden(fuss);

    expect(a.hoehe()).toBe(65);
  });
});
