import { Injectable, computed, signal } from '@angular/core';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@supabase/supabase-js';

import type { PublicConfig } from './api-model';

/** Was dem Nutzer zu einem gescheiterten Anmeldeversuch gesagt wird.
 *
 * Nur der Grund, ohne Ueberschrift: Die setzt das Banner im Formular. Stand
 * sie hier noch einmal, las der Nutzer „Anmeldung fehlgeschlagen." zweimal
 * untereinander -- siehe F-47.
 */
export const ANMELDUNG_FEHLGESCHLAGEN = 'E-Mail oder Passwort stimmt nicht.';

/**
 * Anmeldung ueber Supabase.
 *
 * Der Supabase-Client legt die Sitzung selbst im localStorage ab und erneuert
 * das Zugriffstoken. Genau deshalb ueberlebt eine Anmeldung das Neuladen der
 * Seite, ohne dass hier etwas eigenes dafuer gebaut wird.
 *
 * Registrierung gibt es bewusst nicht: Die Pruefkonten werden angelegt, eine
 * offene Registrierung waere Missbrauchsflaeche ohne Gegenwert (E-17).
 *
 * Die Verbindungsdaten kommen zur Laufzeit vom Backend (`/api/config`) und
 * nicht aus dem Bundle - so gibt es eine Quelle fuer beide Seiten und das
 * Frontend muss je Umgebung nicht neu gebaut werden.
 */
@Injectable({ providedIn: 'root' })
export class Auth {
  private client: SupabaseClient | null = null;
  private readonly sitzung = signal<Session | null>(null);
  private bereitPromise: Promise<void> | null = null;

  readonly angemeldet = computed(() => this.sitzung() !== null);
  readonly email = computed(() => this.sitzung()?.user.email ?? null);

  /** Laedt die Konfiguration und stellt eine vorhandene Sitzung wieder her. */
  bereit(): Promise<void> {
    this.bereitPromise ??= this.initialisieren();
    return this.bereitPromise;
  }

  private async initialisieren(): Promise<void> {
    const response = await fetch('/api/config');
    if (!response.ok) {
      throw new Error('Konfiguration konnte nicht geladen werden');
    }
    const config = (await response.json()) as PublicConfig;

    this.client = createClient(config.supabase_url, config.supabase_anon_key, {
      auth: { persistSession: true, autoRefreshToken: true },
    });

    const { data } = await this.client.auth.getSession();
    this.sitzung.set(data.session);
    this.client.auth.onAuthStateChange((_ereignis, sitzung) => {
      this.sitzung.set(sitzung);
    });
  }

  async anmelden(email: string, passwort: string): Promise<void> {
    await this.bereit();
    const { data, error } = await this.client!.auth.signInWithPassword({
      email,
      password: passwort,
    });
    if (error) {
      // Absichtlich unspezifisch: Ob die Adresse existiert, geht niemanden
      // etwas an, der sie nicht kennt.
      throw new Error(ANMELDUNG_FEHLGESCHLAGEN);
    }
    this.sitzung.set(data.session);
  }

  async abmelden(): Promise<void> {
    await this.client?.auth.signOut();
    this.sitzung.set(null);
  }

  /** Das aktuelle Zugriffstoken, bei Bedarf erneuert. */
  async token(): Promise<string | null> {
    await this.bereit();
    const { data } = await this.client!.auth.getSession();
    this.sitzung.set(data.session);
    return data.session?.access_token ?? null;
  }
}
