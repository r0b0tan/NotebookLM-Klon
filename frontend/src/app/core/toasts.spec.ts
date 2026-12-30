import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TOAST_DAUER, TOAST_MAX, ToastRegion, Toasts } from './toasts';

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

function aufbauen(): { fixture: Fixture; toasts: Toasts } {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const toasts = TestBed.inject(Toasts);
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

describe('Toasts', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  describe('der Dienst', () => {
    it('zeigt einen gemeldeten Toast', () => {
      const toasts = new Toasts();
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
      const toasts = new Toasts();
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
      const toasts = new Toasts();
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
      const toasts = new Toasts();
      for (let i = 0; i < 20; i++) {
        const lebend = toasts.alle().filter((t) => !t.verlaesst);
        expect(lebend.length).toBeLessThanOrEqual(TOAST_MAX);
        toasts.zeigen(`Nummer ${i}`);
      }

      expect(toasts.alle().filter((t) => !t.verlaesst)).toHaveLength(TOAST_MAX);
    });

    it('dieselbe Herkunft meldet nicht zweimal', () => {
      // Sonst fuellt eine Abfrageschleife die Obergrenze mit derselben Zeile.
      const toasts = new Toasts();
      toasts.zeigen('erster Versuch', { herkunft: 'quelle-1' });
      toasts.zeigen('zweiter Versuch', { herkunft: 'quelle-1' });

      expect(toasts.alle()).toHaveLength(1);
      expect(toasts.alle()[0].titel).toBe('zweiter Versuch');
    });

    it('verschiedene Herkuenfte stapeln sich sehr wohl', () => {
      const toasts = new Toasts();
      toasts.zeigen('eins', { herkunft: 'quelle-1' });
      toasts.zeigen('zwei', { herkunft: 'quelle-2' });

      expect(toasts.alle()).toHaveLength(2);
    });

    it('ohne Herkunft wird nichts zusammengefasst', () => {
      const toasts = new Toasts();
      toasts.zeigen('derselbe Text');
      toasts.zeigen('derselbe Text');

      expect(toasts.alle()).toHaveLength(2);
    });

    it('schliessen blendet aus, entfernen raeumt weg', () => {
      // Zwei Schritte, und der erste darf den Toast nicht schon wegnehmen:
      // Sonst gaebe es nichts mehr, woran die Ausblendbewegung laufen koennte.
      const toasts = new Toasts();
      const id = toasts.zeigen('eins');

      toasts.schliessen(id);
      expect(toasts.alle()).toHaveLength(1);
      expect(toasts.alle()[0].verlaesst).toBe(true);

      toasts.entfernen(id);
      expect(toasts.alle()).toHaveLength(0);
    });

    it('eine unbekannte Kennung entfernt nichts', () => {
      const toasts = new Toasts();
      toasts.zeigen('eins');

      toasts.entfernen(999);

      expect(toasts.alle()).toHaveLength(1);
    });

    it('leeren raeumt alles weg', () => {
      const toasts = new Toasts();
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
});
