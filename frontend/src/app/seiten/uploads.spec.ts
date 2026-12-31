import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from '../core/api';
import type { Source } from '../core/api-model';
import { ApiError } from '../core/fehler';
import { UploadAbgebrochen } from '../core/hochladen';
import { Uploads } from './uploads';

/**
 * Die Warteschlange der Uploads.
 *
 * Die beiden Zusagen, auf die es ankommt:
 *
 * 1. **Nacheinander.** Der Endpunkt nimmt eine Datei je Anfrage, und das
 *    Backend liest jede vollstaendig in den Speicher. Liefen fuenf
 *    gleichzeitig, laegen 125 MB im Server, weil jemand fuenf Dateien auf
 *    einmal gewaehlt hat.
 * 2. **Was offensichtlich nicht geht, geht gar nicht erst los.** Eine
 *    Textdatei oder ein zu grosses PDF wird benannt, statt erst durch die
 *    Leitung geschickt und dann abgewiesen zu werden.
 */

const GRENZE = 1000;

function quelle(id: string): Source {
  return {
    id,
    notebook_id: 'nb-1',
    filename: `${id}.pdf`,
    status: 'pending',
    error_code: null,
    page_count: null,
    byte_size: 10,
    phase: null,
    phase_fertig: null,
    phase_gesamt: null,
    created_at: '2026-12-30T10:00:00Z',
  };
}

function datei(name: string, groesse = 10, typ = 'application/pdf'): File {
  return new File([new Uint8Array(groesse)], name, { type: typ });
}

/** Haelt jeden Upload offen, bis der Test ihn auflöst. */
class ApiDouble {
  readonly laufend: {
    datei: File;
    aufloesen: (q: Source) => void;
    ablehnen: (f: unknown) => void;
    abgebrochen: boolean;
  }[] = [];

  quelleHochladen(_notebookId: string, datei: File, fortschritt?: (s: unknown) => void) {
    const eintrag: {
      datei: File;
      aufloesen: (q: Source) => void;
      ablehnen: (f: unknown) => void;
      abgebrochen: boolean;
    } = {
      datei,
      aufloesen: () => undefined,
      ablehnen: () => undefined,
      abgebrochen: false,
    };
    const ergebnis = new Promise<Source>((aufloesen, ablehnen) => {
      eintrag.aufloesen = aufloesen;
      eintrag.ablehnen = ablehnen;
    });
    this.laufend.push(eintrag);
    // Ein erstes Fortschrittsereignis, wie es ein Browser schickt.
    fortschritt?.({ fertig: 0, gesamt: datei.size });
    return {
      ergebnis,
      abbrechen: () => {
        eintrag.abgebrochen = true;
        eintrag.ablehnen(new UploadAbgebrochen());
      },
    };
  }
}

/** Mikrotasks durchlaufen lassen. */
const gleich = () => new Promise((fertig) => setTimeout(fertig, 0));

describe('Uploads', () => {
  let api: ApiDouble;
  let uploads: Uploads;

  beforeEach(() => {
    TestBed.resetTestingModule();
    api = new ApiDouble();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: Api, useValue: api }, Uploads],
    });
    uploads = TestBed.inject(Uploads);
  });

  describe('nacheinander, nicht parallel', () => {
    it('schickt zunaechst nur die erste Datei los', async () => {
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf'), datei('c.pdf')], GRENZE);
      await gleich();

      expect(api.laufend).toHaveLength(1);
      expect(api.laufend[0].datei.name).toBe('a.pdf');
      expect(uploads.zeilen().map((z) => z.zustand)).toEqual(['sendet', 'wartet', 'wartet']);
    });

    it('nimmt die naechste erst, wenn die vorige durch ist', async () => {
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();

      api.laufend[0].aufloesen(quelle('s-1'));
      await gleich();

      expect(api.laufend).toHaveLength(2);
      expect(api.laufend[1].datei.name).toBe('b.pdf');
      expect(uploads.zeilen()[0].quelleId).toBe('s-1');
    });

    it('schickt auch bei einer zweiten Auswahl nur eine Datei zugleich', async () => {
      // Der Fall, den die Sperre wirklich traegt: Die Reihenfolge innerhalb
      // *einer* Auswahl ergibt sich schon aus der Rekursion -- ein zweiter
      // Aufruf von `annehmen`, waehrend noch gesendet wird, startet dagegen
      // eine zweite Kette. Dann liefen zwei Uploads gleichzeitig, und bei
      // 25 MB je Datei liegt das doppelt im Server.
      //
      // Gemessen am 2026-12-30: Ohne diesen Fall blieb die Gegenprobe gruen,
      // obwohl die Sperre entfernt war.
      uploads.annehmen('nb-1', [datei('a.pdf')], GRENZE);
      await gleich();
      expect(api.laufend).toHaveLength(1);

      uploads.annehmen('nb-1', [datei('b.pdf')], GRENZE);
      await gleich();

      expect(api.laufend).toHaveLength(1);
      expect(uploads.zeilen().map((z) => z.zustand)).toEqual(['sendet', 'wartet']);

      // Und die zweite kommt, sobald die erste durch ist -- die Kette darf
      // nicht abreissen.
      api.laufend[0].aufloesen(quelle('s-1'));
      await gleich();
      expect(api.laufend.map((l) => l.datei.name)).toEqual(['a.pdf', 'b.pdf']);
    });

    it('startet auch beim erneuten Versuch keine zweite Kette', async () => {
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();
      api.laufend[0].ablehnen(new ApiError(502, 'upload_failed', 'Ging nicht.'));
      await gleich();
      // Jetzt sendet b.pdf.
      expect(api.laufend).toHaveLength(2);

      uploads.erneut('nb-1', uploads.zeilen()[0].id);
      await gleich();

      expect(api.laufend).toHaveLength(2);
      expect(uploads.zeilen()[0].zustand).toBe('wartet');
    });

    it('meldet jede angelegte Quelle genau einmal nach aussen', async () => {
      const gemeldet: string[] = [];
      uploads.beiNeuerQuelle = (q) => gemeldet.push(q.id);

      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();
      api.laufend[0].aufloesen(quelle('s-1'));
      await gleich();
      api.laufend[1].aufloesen(quelle('s-2'));
      await gleich();

      expect(gemeldet).toEqual(['s-1', 's-2']);
    });

    it('bleibt auch nach einem Fehlschlag in der Reihe', async () => {
      // Sonst bliebe die Schlange stehen, weil die naechste Datei nie
      // losgeschickt wird -- und der Nutzer saehe zwei Zeilen, von denen eine
      // fuer immer wartet.
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();

      api.laufend[0].ablehnen(new ApiError(502, 'upload_failed', 'Ging nicht.'));
      await gleich();

      expect(api.laufend).toHaveLength(2);
      expect(uploads.zeilen()[0].zustand).toBe('fehler');
      expect(uploads.zeilen()[0].meldung).toBe('Ging nicht.');
    });

    it('schickt nichts mehr los, wenn es das Notizbuch nicht mehr gibt', async () => {
      // Anders als bei einem Fehlschlag, der nur diese Datei betrifft: Hier
      // scheiterte jede weitere genauso, nur nach vollem Hochladen.
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf'), datei('c.pdf')], GRENZE);
      await gleich();

      api.laufend[0].ablehnen(new ApiError(404, 'not_found', 'Nicht gefunden.'));
      await gleich();

      expect(api.laufend).toHaveLength(1);
      // Keine Zeile darf weiter „wartet" sagen: Es kommt nichts mehr.
      expect(uploads.zeilen().map((z) => z.zustand)).toEqual(['fehler', 'fehler', 'fehler']);
      expect(uploads.laeuft()).toBe(false);
    });
  });

  describe('was gar nicht erst losgeht', () => {
    it('weist eine Datei ab, die kein PDF ist', async () => {
      uploads.annehmen('nb-1', [datei('notiz.txt', 10, 'text/plain')], GRENZE);
      await gleich();

      expect(api.laufend).toHaveLength(0);
      const zeile = uploads.zeilen()[0];
      expect(zeile.zustand).toBe('abgelehnt');
      expect(zeile.meldung).toContain('Keine PDF-Datei');
    });

    it('weist eine zu grosse Datei ab und nennt die Grenze', async () => {
      uploads.annehmen('nb-1', [datei('riesig.pdf', GRENZE + 1)], 2_000_000);
      await gleich();
      expect(api.laufend).toHaveLength(1); // unter der echten Grenze: geht los

      uploads.annehmen('nb-1', [datei('riesig2.pdf', 3_000_000)], 2_000_000);
      await gleich();

      const zeile = uploads.zeilen().at(-1)!;
      expect(zeile.zustand).toBe('abgelehnt');
      expect(zeile.meldung).toContain('zu groß');
      expect(zeile.meldung).toContain('2 MB');
    });

    it('weist eine leere Datei ab', async () => {
      uploads.annehmen('nb-1', [datei('leer.pdf', 0)], GRENZE);
      await gleich();

      expect(api.laufend).toHaveLength(0);
      expect(uploads.zeilen()[0].meldung).toContain('leer');
    });

    it('bietet fuer eine abgelehnte Datei keine Wiederholung an', async () => {
      // Ein zweiter Versuch mit derselben Datei endete zwangslaeufig wieder
      // hier. Ein Knopf, der nichts aendert, ist ein Versprechen, das die
      // Anwendung nicht halten kann.
      uploads.annehmen('nb-1', [datei('notiz.txt', 10, 'text/plain')], GRENZE);
      await gleich();

      expect(uploads.zeilen()[0].datei).toBeNull();
    });

    it('haelt die uebrigen Dateien nicht auf', async () => {
      uploads.annehmen('nb-1', [datei('notiz.txt', 10, 'text/plain'), datei('gut.pdf')], GRENZE);
      await gleich();

      expect(api.laufend).toHaveLength(1);
      expect(api.laufend[0].datei.name).toBe('gut.pdf');
    });
  });

  describe('abbrechen', () => {
    it('nimmt die Zeile weg, statt sie rot zu faerben', async () => {
      // Der Nutzer weiss, dass er abgebrochen hat. Eine Fehlermeldung waere
      // eine Meldung ueber seine eigene Entscheidung.
      uploads.annehmen('nb-1', [datei('a.pdf')], GRENZE);
      await gleich();

      uploads.abbrechen(uploads.zeilen()[0].id);
      await gleich();

      expect(api.laufend[0].abgebrochen).toBe(true);
      expect(uploads.zeilen()).toHaveLength(0);
    });

    it('nimmt eine wartende Datei aus der Schlange, ohne sie zu senden', async () => {
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();

      uploads.abbrechen(uploads.zeilen()[1].id);
      await gleich();

      expect(uploads.zeilen()).toHaveLength(1);
      expect(api.laufend).toHaveLength(1);
    });

    it('laesst die naechste Datei trotzdem folgen', async () => {
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();

      uploads.abbrechen(uploads.zeilen()[0].id);
      await gleich();

      expect(api.laufend).toHaveLength(2);
      expect(api.laufend[1].datei.name).toBe('b.pdf');
    });
  });

  describe('erneut versuchen', () => {
    it('schickt dieselbe Datei noch einmal los', async () => {
      uploads.annehmen('nb-1', [datei('a.pdf')], GRENZE);
      await gleich();
      api.laufend[0].ablehnen(new ApiError(502, 'upload_failed', 'Ging nicht.'));
      await gleich();

      uploads.erneut('nb-1', uploads.zeilen()[0].id);
      await gleich();

      expect(api.laufend).toHaveLength(2);
      expect(api.laufend[1].datei.name).toBe('a.pdf');
      expect(uploads.zeilen()[0].meldung).toBeNull();
    });
  });

  describe('leeren', () => {
    it('raeumt Erledigtes weg, laesst Laufendes stehen', async () => {
      // Sonst begaenne der Dialog beim naechsten Oeffnen mit dem Protokoll des
      // letzten Mals -- oder er risse eine laufende Zeile mit, deren Upload
      // weiterlaeuft, ohne dass man ihn noch sieht.
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();
      api.laufend[0].aufloesen(quelle('s-1'));
      await gleich();

      uploads.leeren();

      expect(uploads.zeilen()).toHaveLength(1);
      expect(uploads.zeilen()[0].zustand).toBe('sendet');
    });
  });

  describe('verwerfen', () => {
    it('bricht das Laufende ab und schickt nichts Wartendes nach', async () => {
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf'), datei('c.pdf')], GRENZE);
      await gleich();

      uploads.verwerfen();
      await gleich();

      expect(api.laufend).toHaveLength(1);
      expect(api.laufend[0].abgebrochen).toBe(true);
      expect(uploads.zeilen()).toHaveLength(0);
      expect(uploads.laeuft()).toBe(false);
    });

    it('laesst die Schlange danach wieder arbeiten', async () => {
      // Die Seite bleibt beim Wechsel in ein anderes Notizbuch dieselbe.
      uploads.annehmen('nb-1', [datei('a.pdf'), datei('b.pdf')], GRENZE);
      await gleich();
      uploads.verwerfen();
      await gleich();

      uploads.annehmen('nb-2', [datei('neu.pdf')], GRENZE);
      await gleich();

      expect(api.laufend.map((l) => l.datei.name)).toEqual(['a.pdf', 'neu.pdf']);
    });
  });

  describe('laeuft', () => {
    it('ist wahr, solange gesendet wird oder etwas wartet', async () => {
      expect(uploads.laeuft()).toBe(false);

      uploads.annehmen('nb-1', [datei('a.pdf')], GRENZE);
      await gleich();
      expect(uploads.laeuft()).toBe(true);

      api.laufend[0].aufloesen(quelle('s-1'));
      await gleich();
      expect(uploads.laeuft()).toBe(false);
    });
  });
});
