import { Injectable, inject } from '@angular/core';

import type { Answer, Message, Notebook, NotebookListItem, SignedUrl, Source } from './api-model';
import { Auth } from './auth';
import { ApiError, fehlerAusAntwort } from './fehler';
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
      this.verbindung.netzwerkfehler();
      const meldung = this.verbindung.meldung();
      throw new ApiError(
        0,
        'network_error',
        meldung ? `${meldung.titel} ${meldung.text}` : 'Verbindung zum Server nicht möglich.',
      );
    }

    // Eine Antwort ist da. Damit steht die Strecke - auch wenn der Status ein
    // Fehler ist. Was der Server inhaltlich meldet, wird darunter behandelt.
    this.verbindung.erfolg();

    if (!response.ok) {
      throw await fehlerAusAntwort(response);
    }
    return erwarteInhalt ? ((await response.json()) as T) : (undefined as T);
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

  quelleHochladen(notebookId: string, datei: File): Promise<Source> {
    const formular = new FormData();
    formular.append('file', datei, datei.name);
    return this.anfrage<Source>(`/notebooks/${notebookId}/sources`, {
      method: 'POST',
      body: formular,
    });
  }

  /** Kurzlebige Signed URL auf das PDF. */
  dateiUrl(sourceId: string): Promise<SignedUrl> {
    return this.anfrage<SignedUrl>(`/sources/${sourceId}/file`);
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
