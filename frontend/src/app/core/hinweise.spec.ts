import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { HINWEISE_MAX, Hinweise } from './hinweise';
import { HinweiseLeiste } from './hinweise-leiste';

/**
 * Hinweisstreifen: hoechstens drei, bleiben bis zum Wegklicken.
 *
 * Der Anlass steht in F-33s Nachbarschaft: Nach siebzig Sekunden Wartezeit
 * wechselte in der Quellenliste ein Wort von "wird verarbeitet" auf "Zu viele
 * Seiten." -- und niemand bemerkte es. Ein Streifen, der nach fuenf Sekunden
 * von allein verschwindet, haette dasselbe Problem. Deshalb gibt es hier
 * keinen Zeitablauf, und deshalb wird das auch zugesichert.
 */
describe('Hinweise', () => {
  let h: Hinweise;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), Hinweise] });
    h = TestBed.inject(Hinweise);
  });

  const texte = () => h.alle().map((x) => x.text);

  it('zeigt einen gemeldeten Hinweis', () => {
    h.melden('Zu viele Seiten.');
    expect(texte()).toEqual(['Zu viele Seiten.']);
  });

  it('die Obergrenze ist drei', () => {
    expect(HINWEISE_MAX).toBe(3);
  });

  it('stapelt bis zur Obergrenze', () => {
    h.melden('eins');
    h.melden('zwei');
    h.melden('drei');
    expect(texte()).toEqual(['eins', 'zwei', 'drei']);
  });

  it('der vierte verdraengt den aeltesten, nicht den neuesten', () => {
    h.melden('eins');
    h.melden('zwei');
    h.melden('drei');
    h.melden('vier');
    expect(texte()).toEqual(['zwei', 'drei', 'vier']);
    expect(h.anzahl()).toBe(3);
  });

  it('auch nach vielen Meldungen bleiben es drei', () => {
    for (let i = 1; i <= 10; i++) {
      h.melden(`nr ${i}`);
    }
    expect(texte()).toEqual(['nr 8', 'nr 9', 'nr 10']);
  });

  it('wegklicken entfernt genau einen', () => {
    const a = h.melden('eins');
    h.melden('zwei');
    h.schliessen(a);
    expect(texte()).toEqual(['zwei']);
  });

  it('eine unbekannte Kennung entfernt nichts', () => {
    h.melden('eins');
    h.schliessen(9999);
    expect(texte()).toEqual(['eins']);
  });

  it('dieselbe Quelle meldet nicht zweimal', () => {
    h.melden('wird verarbeitet', 'quelle-1');
    h.melden('Zu viele Seiten.', 'quelle-1');
    expect(texte()).toEqual(['Zu viele Seiten.']);
  });

  it('verschiedene Quellen stapeln sich sehr wohl', () => {
    h.melden('A kaputt', 'quelle-1');
    h.melden('B kaputt', 'quelle-2');
    expect(texte()).toEqual(['A kaputt', 'B kaputt']);
  });

  it('ohne Quelle wird nichts zusammengefasst', () => {
    h.melden('derselbe Text');
    h.melden('derselbe Text');
    expect(h.anzahl()).toBe(2);
  });

  it('leeren raeumt alles weg', () => {
    h.melden('eins');
    h.melden('zwei');
    h.leeren();
    expect(h.anzahl()).toBe(0);
  });
});

describe('HinweiseLeiste', () => {
  let h: Hinweise;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), Hinweise] });
    h = TestBed.inject(Hinweise);
  });

  function aufbauen() {
    const fixture = TestBed.createComponent(HinweiseLeiste);
    fixture.detectChanges();
    return fixture;
  }

  it('ohne Hinweis steht nichts im Weg', () => {
    const f = aufbauen();
    expect(f.nativeElement.querySelector('[data-testid="hinweise"]')).toBeNull();
  });

  it('zeigt den Text und meldet ihn als Warnung', () => {
    h.melden('Zu viele Seiten.');
    const f = aufbauen();
    const streifen = f.nativeElement.querySelector('.streifen');
    expect(streifen.textContent).toContain('Zu viele Seiten.');
    expect(streifen.getAttribute('role')).toBe('alert');
  });

  it('rendert hoechstens drei Streifen', () => {
    for (let i = 1; i <= 5; i++) {
      h.melden(`nr ${i}`);
    }
    const f = aufbauen();
    expect(f.nativeElement.querySelectorAll('.streifen').length).toBe(3);
  });

  it('der Schliessen-Knopf entfernt den Streifen', () => {
    const id = h.melden('Zu viele Seiten.');
    const f = aufbauen();
    const knopf = f.nativeElement.querySelector(`[data-testid="hinweis-schliessen-${id}"]`);
    expect(knopf.getAttribute('aria-label')).toContain('Zu viele Seiten.');
    knopf.click();
    f.detectChanges();
    expect(h.anzahl()).toBe(0);
    expect(f.nativeElement.querySelector('[data-testid="hinweise"]')).toBeNull();
  });

  it('der neueste steht unten', () => {
    h.melden('zuerst');
    h.melden('zuletzt');
    const f = aufbauen();
    const texte = Array.from(
      f.nativeElement.querySelectorAll('.streifen .text') as NodeListOf<Element>,
    ).map((e) => e.textContent?.trim());
    expect(texte).toEqual(['zuerst', 'zuletzt']);
  });
});
