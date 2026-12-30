import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Auth } from './auth';

/**
 * Geprueft wird, was `Auth` selbst entscheidet -- nicht, was der
 * Supabase-Client tut. Dass er Sitzungen im localStorage haelt und Token
 * erneuert, ist seine Zusage und hier nur als Option nachgewiesen
 * (`persistSession`, `autoRefreshToken`); das Verhalten dahinter gehoert nicht
 * in unsere Tests.
 *
 * Eigenes ist drei Dinge: die Verbindungsdaten kommen zur Laufzeit vom Backend
 * und nicht aus dem Bundle; `bereit()` laeuft genau einmal; und die
 * Fehlermeldung beim Anmelden verraet nichts ueber die Existenz einer Adresse
 * (E-17). Das letzte ist eine Sicherheitszusage und wird deshalb auch nach oben
 * abgegrenzt: Die Meldung darf die E-Mail und Supabases Originaltext *nicht*
 * enthalten.
 */

const { createClientDouble } = vi.hoisted(() => ({ createClientDouble: vi.fn() }));

vi.mock('@supabase/supabase-js', () => ({ createClient: createClientDouble }));

/** Sitzung-Double: so viel von `Session`, wie `Auth` anfasst. */
function sitzungMit(email: string, token = 'tok-1'): Session {
  return { access_token: token, user: { email } } as unknown as Session;
}

type Rueckruf = (ereignis: string, sitzung: Session | null) => void;

/**
 * Client-Double.
 *
 * `getSession` liest `this.sitzung` bei *jedem* Aufruf neu, statt den Wert
 * einmal einzufrieren -- sonst liesse sich nicht pruefen, dass `token()` eine
 * zwischenzeitlich erneuerte Sitzung uebernimmt.
 */
class ClientDouble {
  sitzung: Session | null = null;
  anmeldefehler: { message: string } | null = null;
  rueckruf: Rueckruf | null = null;
  readonly abgemeldet = vi.fn(async () => ({ error: null }));
  readonly angemeldetMit = vi.fn();

  readonly auth = {
    getSession: async () => ({ data: { session: this.sitzung } }),
    onAuthStateChange: (rueckruf: Rueckruf) => {
      this.rueckruf = rueckruf;
      return { data: { subscription: { unsubscribe: () => undefined } } };
    },
    signInWithPassword: async (anmeldedaten: { email: string; password: string }) => {
      this.angemeldetMit(anmeldedaten);
      if (this.anmeldefehler) {
        return { data: { session: null }, error: this.anmeldefehler };
      }
      this.sitzung = sitzungMit(anmeldedaten.email);
      return { data: { session: this.sitzung }, error: null };
    },
    signOut: this.abgemeldet,
  };
}

describe('Auth', () => {
  let client: ClientDouble;
  let holen: ReturnType<typeof vi.fn>;
  const echtesFetch = globalThis.fetch;

  function konfiguration(ok = true): unknown {
    return {
      ok,
      json: async () => ({
        supabase_url: 'https://instanz.example',
        supabase_anon_key: 'anon-schluessel',
        llm_provider: 'fake',
      }),
    };
  }

  function auth(): Auth {
    return TestBed.inject(Auth);
  }

  beforeEach(() => {
    client = new ClientDouble();
    createClientDouble.mockReset();
    createClientDouble.mockReturnValue(client);
    holen = vi.fn().mockResolvedValue(konfiguration());
    globalThis.fetch = holen as unknown as typeof fetch;
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  afterEach(() => {
    globalThis.fetch = echtesFetch;
    TestBed.resetTestingModule();
  });

  describe('bereit()', () => {
    it('baut den Client aus den Werten des Backends, nicht aus dem Bundle', async () => {
      await auth().bereit();
      expect(holen).toHaveBeenCalledWith('/api/config');
      expect(createClientDouble).toHaveBeenCalledTimes(1);
      expect(createClientDouble).toHaveBeenCalledWith(
        'https://instanz.example',
        'anon-schluessel',
        {
          auth: { persistSession: true, autoRefreshToken: true },
        },
      );
    });

    it('laeuft genau einmal, auch bei mehreren Aufrufen', async () => {
      const a = auth();
      await Promise.all([a.bereit(), a.bereit()]);
      await a.bereit();
      expect(holen).toHaveBeenCalledTimes(1);
      expect(createClientDouble).toHaveBeenCalledTimes(1);
    });

    it('bricht ab, wenn die Konfiguration nicht zu holen ist -- und baut keinen Client', async () => {
      holen.mockResolvedValue(konfiguration(false));
      await expect(auth().bereit()).rejects.toThrow('Konfiguration konnte nicht geladen werden');
      expect(createClientDouble).not.toHaveBeenCalled();
    });

    it('stellt eine vorhandene Sitzung wieder her', async () => {
      client.sitzung = sitzungMit('pruefer1@example.org');
      const a = auth();
      await a.bereit();
      expect(a.angemeldet()).toBe(true);
      expect(a.email()).toBe('pruefer1@example.org');
    });

    it('meldet niemanden an, wenn keine Sitzung da ist', async () => {
      const a = auth();
      await a.bereit();
      expect(a.angemeldet()).toBe(false);
      expect(a.email()).toBeNull();
    });

    it('folgt einer Abmeldung, die von aussen kommt', async () => {
      client.sitzung = sitzungMit('pruefer1@example.org');
      const a = auth();
      await a.bereit();
      expect(a.angemeldet()).toBe(true);

      // Das ist der Fall, fuer den `onAuthStateChange` da ist: ein abgelaufenes
      // Token oder eine Abmeldung in einem anderen Tab. Ohne die Anmeldung
      // bliebe die Oberflaeche angemeldet und liefe in 401 nach 401.
      client.rueckruf?.('SIGNED_OUT', null);
      expect(a.angemeldet()).toBe(false);
      expect(a.email()).toBeNull();
    });

    it('merkt sich auch einen Fehlschlag -- bis zum Neuladen der Seite', async () => {
      // Dokumentiert das heutige Verhalten, nicht das gewuenschte: `??=` haelt
      // auch ein abgelehntes Promise fest. Ein einmaliger Netzaussetzer beim
      // Start macht die Anmeldung dauerhaft unbenutzbar. Die Behebung ist
      // getrennt vorgeschlagen; faellt sie, faellt dieser Test und wird ersetzt.
      holen.mockResolvedValue(konfiguration(false));
      const a = auth();
      await expect(a.bereit()).rejects.toThrow();

      holen.mockResolvedValue(konfiguration(true));
      await expect(a.bereit()).rejects.toThrow();
      expect(holen).toHaveBeenCalledTimes(1);
    });
  });

  describe('anmelden()', () => {
    it('wartet bereit() ab und reicht E-Mail und Passwort durch', async () => {
      const a = auth();
      await a.anmelden('pruefer1@example.org', 'geheim');
      expect(createClientDouble).toHaveBeenCalledTimes(1);
      expect(client.angemeldetMit).toHaveBeenCalledWith({
        email: 'pruefer1@example.org',
        password: 'geheim',
      });
      expect(a.angemeldet()).toBe(true);
      expect(a.email()).toBe('pruefer1@example.org');
    });

    it('verraet im Fehlerfall nichts -- weder die Adresse noch Supabases Text', async () => {
      client.anmeldefehler = { message: 'Invalid login credentials' };
      const a = auth();
      const lauf = a.anmelden('gibtsnicht@example.org', 'falsch');

      await expect(lauf).rejects.toThrow('E-Mail oder Passwort stimmt nicht.');
      // Nicht noch einmal die Ueberschrift: Die steht im Banner (F-47).
      await expect(lauf).rejects.not.toThrow(/Anmeldung fehlgeschlagen/);
      // Nach oben abgegrenzt: Eine Meldung, die die Adresse oder den
      // Originaltext durchreicht, erlaubt das Abklappern von Adressen.
      await expect(lauf).rejects.not.toThrow(/gibtsnicht@example\.org/);
      await expect(lauf).rejects.not.toThrow(/Invalid login credentials/);
      expect(a.angemeldet()).toBe(false);
    });
  });

  describe('abmelden()', () => {
    it('stuerzt nicht ab, wenn nie ein Client gebaut wurde', async () => {
      // Erreichbar ueber einen Abmeldeknopf, der gedrueckt wird, waehrend
      // `/api/config` noch laeuft oder gescheitert ist.
      const a = auth();
      await expect(a.abmelden()).resolves.toBeUndefined();
      expect(client.abgemeldet).not.toHaveBeenCalled();
      expect(a.angemeldet()).toBe(false);
    });

    it('meldet den Client ab und leert die Sitzung', async () => {
      client.sitzung = sitzungMit('pruefer1@example.org');
      const a = auth();
      await a.bereit();
      await a.abmelden();
      expect(client.abgemeldet).toHaveBeenCalledTimes(1);
      expect(a.angemeldet()).toBe(false);
      expect(a.email()).toBeNull();
    });

    it('kennzeichnet die Abmeldung als gewollt', async () => {
      // Daran unterscheidet `Sitzungsende` einen Knopfdruck von einer
      // abgelaufenen Sitzung. Ohne das Zeichen bekaeme jeder, der sich
      // abmeldet, den Hinweis "Die Sitzung ist abgelaufen" -- und beim
      // naechsten Anmelden ein `weiter` zurueck ins alte Notizbuch.
      client.sitzung = sitzungMit('pruefer1@example.org');
      const a = auth();
      await a.bereit();
      expect(a.abmeldungAbsichtlich()).toBe(false);

      await a.abmelden();

      expect(a.abmeldungAbsichtlich()).toBe(true);
    });

    it('nimmt das Kennzeichen mit der naechsten Sitzung zurueck', async () => {
      // Sonst bliebe die naechste, wirklich abgelaufene Sitzung stumm.
      client.sitzung = sitzungMit('pruefer1@example.org');
      const a = auth();
      await a.bereit();
      await a.abmelden();
      expect(a.abmeldungAbsichtlich()).toBe(true);

      await a.anmelden('pruefer1@example.org', 'geheim');

      expect(a.abmeldungAbsichtlich()).toBe(false);
    });
  });

  describe('token()', () => {
    it('wartet bereit() ab und liefert das Zugriffstoken', async () => {
      client.sitzung = sitzungMit('pruefer1@example.org', 'tok-abc');
      const a = auth();
      await expect(a.token()).resolves.toBe('tok-abc');
      expect(createClientDouble).toHaveBeenCalledTimes(1);
    });

    it('liefert null, wenn niemand angemeldet ist', async () => {
      await expect(auth().token()).resolves.toBeNull();
    });

    it('uebernimmt dabei eine erneuerte Sitzung', async () => {
      // Der Client erneuert das Token selbst. Holt `token()` die Sitzung neu,
      // ohne das Signal nachzuziehen, zeigt die Oberflaeche eine veraltete
      // E-Mail an, obwohl die Anfrage mit dem neuen Token laeuft.
      const a = auth();
      await a.bereit();
      expect(a.angemeldet()).toBe(false);

      client.sitzung = sitzungMit('pruefer2@example.org', 'tok-neu');
      await expect(a.token()).resolves.toBe('tok-neu');
      expect(a.angemeldet()).toBe(true);
      expect(a.email()).toBe('pruefer2@example.org');
    });
  });
});
