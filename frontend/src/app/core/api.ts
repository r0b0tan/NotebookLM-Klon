import { Injectable, inject } from '@angular/core';

import type {
  Answer,
  Message,
  Notebook,
  NotebookListItem,
  PublicConfig,
  SignedUrl,
  Source,
} from './api-model';
import { Auth } from './auth';
import { ApiError, fehlerAusAntwort, istBackendWeg } from './fehler';
import type { LaufenderUpload, Sendestand } from './hochladen';
import { UploadAbgebrochen, dateiSenden } from './hochladen';
import { Verbindung } from './verbindung';

/**
 * Zugriff auf die eigene API.
 *
 * Jede Anfrage traegt das Zugriffstoken des angemeldeten Nutzers. Dahinter
 * entscheidet Row Level Security in der Datenbank, was sichtbar ist - die
 * Oberflaeche filtert nichts selbst, weil eine Filterung im Browser keine
 * Zugriffspruefung ist.
 */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly auth = inject(Auth);
  private readonly verbindung = inject(Verbindung);

  private async anfrage<T>(pfad: string, init: RequestInit = {}, erwarteInhalt = true): Promise<T> {
    const token = await this.auth.token();
    if (!token) {
      throw new ApiError(401, 'not_authenticated', 'Nicht angemeldet.');
    }

    const kopf = new Headers(init.headers);
    kopf.set('Authorization', `Bearer ${token}`);
    if (init.body && !(init.body instanceof FormData)) {
      kopf.set('Content-Type', 'application/json');
    }

    // Die einzige Stelle, an der diese Anwendung das Netz anfasst - und
    // deshalb die einzige, an der sich ablesen laesst, ob der Server erreichbar
    // ist. Kein Health-Endpunkt, kein Polling: gemessen wird an den Aufrufen,
    // die ohnehin stattfinden.
    let response: Response;
    try {
      response = await fetch(`/api${pfad}`, { ...init, headers: kopf });
    } catch {
      // `fetch` wirft nur, wenn gar keine Antwort zustande kam: DNS, Abbruch,
      // kein Netz. Ein 500 ist kein Wurf, sondern eine Antwort.
      throw this.ausfall();
    }
    if (istBackendWeg(response.status, response.headers.get('Content-Type'))) {
      throw this.ausfall();
    }

    // Das Backend hat geantwortet. Damit steht die Strecke - auch wenn der
    // Status ein Fehler ist. Was es inhaltlich meldet, wird darunter behandelt.
    this.verbindung.erfolg();

    if (!response.ok) {
      throw await fehlerAusAntwort(response);
    }
    return erwarteInhalt ? ((await response.json()) as T) : (undefined as T);
  }

  /** Meldet den Ausfall an das Verbindungsbanner und liefert den Fehler dazu. */
  private ausfall(): ApiError {
    this.verbindung.netzwerkfehler();
    const meldung = this.verbindung.meldung();
    return new ApiError(
      0,
      'network_error',
      meldung ? `${meldung.titel} ${meldung.text}` : 'Verbindung zum Server nicht möglich.',
    );
  }

  // --- Notizbuecher --------------------------------------------------------

  notebooks(): Promise<NotebookListItem[]> {
    return this.anfrage<NotebookListItem[]>('/notebooks');
  }

  notebook(id: string): Promise<Notebook> {
    return this.anfrage<Notebook>(`/notebooks/${id}`);
  }

  notebookAnlegen(title: string): Promise<Notebook> {
    return this.anfrage<Notebook>('/notebooks', {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
  }

  notebookUmbenennen(id: string, title: string): Promise<Notebook> {
    return this.anfrage<Notebook>(`/notebooks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
  }

  notebookLoeschen(id: string): Promise<void> {
    return this.anfrage<void>(`/notebooks/${id}`, { method: 'DELETE' }, false);
  }

  // --- Quellen -------------------------------------------------------------

  sources(notebookId: string): Promise<Source[]> {
    return this.anfrage<Source[]>(`/notebooks/${notebookId}/sources`);
  }

  source(id: string): Promise<Source> {
    return this.anfrage<Source>(`/sources/${id}`);
  }

  /** Stoesst das erneute Einlesen einer gescheiterten Quelle an. */
  quelleErneutVerarbeiten(id: string): Promise<Source> {
    return this.anfrage<Source>(`/sources/${id}/reingest`, { method: 'POST' });
  }

  /** Benennt eine Quelle um. Geaendert wird nur der angezeigte Name. */
  quelleUmbenennen(id: string, filename: string): Promise<Source> {
    return this.anfrage<Source>(`/sources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ filename }),
    });
  }

  /** Entfernt eine Quelle samt Datei. Der bisherige Verlauf bleibt. */
  quelleEntfernen(id: string): Promise<void> {
    return this.anfrage<void>(`/sources/${id}`, { method: 'DELETE' }, false);
  }

  /**
   * Laedt ein PDF hoch und meldet dabei den Sendefortschritt.
   *
   * Gibt den laufenden Upload zurueck und nicht nur ein Versprechen: Ohne den
   * Griff zum Abbrechen liesse sich eine versehentlich gewaehlte 24-MB-Datei
   * nur durch Neuladen der Seite stoppen.
   *
   * Hier und nicht in `anfrage()`, weil nur dieser eine Aufruf ein XHR
   * braucht - die Begruendung steht in `hochladen.ts`. Die Rueckmeldung an das
   * Verbindungsbanner ist dieselbe wie dort: Eine Antwort, auch eine
   * ablehnende, beweist die Strecke; ein Netzfehler widerlegt sie.
   */
  quelleHochladen(
    notebookId: string,
    datei: File,
    fortschritt?: (stand: Sendestand) => void,
  ): LaufenderUpload<Source> {
    const lauf = dateiSenden<Source>({
      url: `/api/notebooks/${notebookId}/sources`,
      datei,
      token: this.auth.token(),
      fortschritt,
    });

    return {
      ergebnis: this.mitVerbindungsmeldung(lauf.ergebnis),
      abbrechen: lauf.abbrechen,
    };
  }

  /** Meldet Erfolg oder Netzfehler an das Verbindungsbanner weiter. */
  private async mitVerbindungsmeldung<T>(ergebnis: Promise<T>): Promise<T> {
    try {
      const wert = await ergebnis;
      this.verbindung.erfolg();
      return wert;
    } catch (fehler) {
      if (fehler instanceof ApiError && fehler.status === 0) {
        this.verbindung.netzwerkfehler();
      } else if (!(fehler instanceof UploadAbgebrochen)) {
        // Eine Antwort ist gekommen, nur eine ablehnende. Die Strecke steht.
        this.verbindung.erfolg();
      }
      throw fehler;
    }
  }

  /**
   * Kurzlebige Signed URL auf das PDF.
   *
   * Mit `download` traegt die URL den Dateinamen als `Content-Disposition`.
   * Ohne das zeigt der Browser die Datei an, statt sie zu speichern: Das
   * `download`-Attribut eines Links gilt bei fremder Herkunft nicht, und die
   * Signed URL zeigt auf Supabase.
   */
  dateiUrl(sourceId: string, download = false): Promise<SignedUrl> {
    const pfad = `/sources/${sourceId}/file${download ? '?download=1' : ''}`;
    return this.anfrage<SignedUrl>(pfad);
  }

  // --- Grenzen -------------------------------------------------------------

  private grenzenPromise: Promise<PublicConfig> | null = null;

  /**
   * Die Obergrenzen des Uploads, wie das Backend sie nennt.
   *
   * Gefragt statt gewusst: Stuenden die Zahlen im Bundle, waeren es zwei
   * Wahrheiten, von denen eine veraltet, ohne dass es auffaellt (F-38).
   *
   * Einmal je Sitzung, danach aus dem Puffer. Dass `Auth` denselben Endpunkt
   * beim Start schon einmal abruft, bleibt so: Die beiden teilen sich keinen
   * Zustand, und ein zweiter Abruf einer winzigen Antwort ist der kleinere
   * Preis gegenueber einem Dienst, der Anmeldung und Uploadgrenzen zugleich
   * verwaltet.
   */
  grenzen(): Promise<PublicConfig> {
    this.grenzenPromise ??= this.anfrage<PublicConfig>('/config');
    return this.grenzenPromise;
  }

  // --- Unterhaltung --------------------------------------------------------

  messages(notebookId: string): Promise<Message[]> {
    return this.anfrage<Message[]>(`/notebooks/${notebookId}/messages`);
  }

  fragen(notebookId: string, content: string): Promise<Answer> {
    return this.anfrage<Answer>(`/notebooks/${notebookId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  }
}
