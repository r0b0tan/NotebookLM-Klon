import type { Source, SourceStatus } from '../core/api-model';

/* Statustexte und Fortschritt einer Quelle.
 *
 * Eigene Datei, seit die Notizbuch-Ansicht aus mehreren Komponenten besteht:
 * Den Reiter einer Quelle zeichnet die Quellen-Karte, den Fortschrittsblock
 * weiterhin die Seite selbst (zwei bestehende Zusicherungen rufen
 * `phaseText` und `fortschritt` dort direkt auf). Beide brauchen dieselben
 * Texte. Zweimal gepflegt waeren es zwei Wahrheiten, von denen eine veraltet,
 * ohne dass es auffaellt.
 *
 * Reine Funktionen, kein Zustand -- deshalb Funktionen und keine Klasse.
 */

/** Zustandstexte der Quellen - dieselbe Sprache wie die Fehlermeldungen. */
const STATUS_TEXT: Record<string, string> = {
  pending: 'wartet',
  processing: 'wird verarbeitet …',
  ready: 'bereit',
  failed: 'fehlgeschlagen',
};

/** Was der Nutzer statt des Phasennamens liest.
 *
 * Die Namen aus dem Backend sind fachlich ('lesen'), nicht fuer Augen
 * bestimmt. Steht eine Phase hier nicht drin, faellt die Anzeige auf den
 * allgemeinen Statustext zurueck -- lieber "wird verarbeitet" als ein
 * technisches Wort aus der Datenbank.
 */
const PHASE_TEXT: Record<string, string> = {
  lesen: 'Text wird gelesen',
  einbetten: 'Textstellen werden eingebettet',
  speichern: 'Wird gespeichert',
};

/** Was die Zahlen am Balken zaehlen.
 *
 * Ohne Einheit stuende da "140 von 318" -- und in der naechsten Phase
 * "1280 von 2853", ohne dass erkennbar waere, dass jetzt etwas anderes
 * gezaehlt wird.
 */
const PHASE_EINHEIT: Record<string, string> = {
  lesen: 'Seiten',
  einbetten: 'Textstellen',
  speichern: 'Textstellen',
};

/**
 * Status, in denen ueberhaupt noch gearbeitet wird.
 *
 * Der Status entscheidet, ob ein Balken erscheint -- nicht die Frage, ob in
 * der Zeile noch Zahlen stehen. Nach einem harten Abbruch stehen dort naemlich
 * welche: Wird der Serverprozess waehrend des Einlesens erschlagen, etwa vom
 * OOM-Killer, laeuft kein `except` mehr, und `phase` samt Zaehlern bleibt so
 * stehen, wie es zuletzt geschrieben wurde. Das Backend raeumt das beim
 * naechsten Statusabruf mit weg (`ingestion_interrupted`), aber die
 * Oberflaeche darf sich darauf nicht verlassen -- sonst zeigt sie neben einer
 * gescheiterten Quelle einen Balken bei 60 Prozent.
 */
const IN_ARBEIT = new Set(['pending', 'processing']);

/** Fehler, an denen ein zweiter Versuch nichts aendert.
 *
 * Sie beschreiben eine Eigenschaft des Dokuments, keine Stoerung. Bei ihnen
 * waere "Erneut verarbeiten" ein Versprechen, das die Anwendung nicht halten
 * kann -- der Versuch endete zwangslaeufig mit demselben Code. Dieselbe Liste
 * steht im Backend als DAUERHAFTE_FEHLER und wird dort auch durchgesetzt;
 * hier geht es nur darum, den Knopf gar nicht erst anzubieten.
 */
const DAUERHAFT = new Set([
  'not_a_pdf',
  'file_too_large',
  'empty_file',
  'too_many_pages',
  'pdf_unreadable',
  'pdf_encrypted',
  'pdf_too_complex',
  'no_extractable_text',
]);

/** Was statt des Knopfes dasteht: ein naechster Schritt, kein Vorwurf. */
const AUSWEG: Record<string, string> = {
  not_a_pdf: 'Bitte eine PDF-Datei hochladen.',
  file_too_large: 'Bitte eine kleinere Datei hochladen.',
  empty_file: 'Bitte eine Datei mit Inhalt hochladen.',
  too_many_pages: 'Bitte ein kürzeres Dokument hochladen.',
  pdf_unreadable: 'Bitte eine unbeschädigte Fassung hochladen.',
  pdf_encrypted: 'Bitte ein PDF ohne Passwortschutz hochladen.',
  pdf_too_complex: 'Bitte das Dokument aufteilen und einzeln hochladen.',
  no_extractable_text: 'Bitte ein PDF mit auslesbarem Text hochladen.',
};

const FEHLER_TEXT: Record<string, string> = {
  not_a_pdf: 'Keine PDF-Datei.',
  file_too_large: 'Datei zu groß.',
  empty_file: 'Datei ist leer.',
  too_many_pages: 'Zu viele Seiten.',
  pdf_unreadable: 'Datei konnte nicht gelesen werden.',
  pdf_encrypted: 'PDF ist passwortgeschützt.',
  pdf_too_complex: 'Dokument ist zu umfangreich.',
  no_extractable_text: 'Kein auslesbarer Text — gescannte PDFs werden nicht unterstützt.',
  embedding_failed: 'Konnte nicht durchsuchbar gemacht werden.',
  ingestion_failed: 'Verarbeitung fehlgeschlagen.',
  ingestion_interrupted: 'Verarbeitung wurde unterbrochen.',
  embeddings_outdated: 'Mit einem anderen Modell eingelesen — bitte erneut verarbeiten.',
  upload_failed: 'Datei konnte nicht gespeichert werden.',
};

export function fehlschlagText(quelle: Source): string {
  const code = quelle.error_code ?? '';
  const grund = FEHLER_TEXT[code] ?? 'Verarbeitung fehlgeschlagen.';
  const ausweg = AUSWEG[code];
  const name = quelle.filename;
  return ausweg ? `${name}: ${grund} ${ausweg}` : `${name}: ${grund}`;
}

/** Ob ein zweiter Versuch ueberhaupt etwas aendern kann. */
export function wiederholbar(quelle: Source): boolean {
  return quelle.status === 'failed' && !DAUERHAFT.has(quelle.error_code ?? '');
}

/** Was statt des Knopfes dasteht, wenn Wiederholen nichts braechte. */
export function ausweg(quelle: Source): string | null {
  return AUSWEG[quelle.error_code ?? ''] ?? null;
}

/**
 * Die Beschriftung ueber dem Balken, oder null wenn keine Phase laeuft.
 *
 * Faellt auf den Statustext zurueck, wenn das Backend eine Phase meldet,
 * die diese Oberflaeche noch nicht kennt -- nach einem Deploy, bei dem
 * Backend und Frontend kurz auseinanderstehen.
 */
export function phaseText(quelle: Source): string | null {
  if (!IN_ARBEIT.has(quelle.status) || !quelle.phase) {
    return null;
  }
  return PHASE_TEXT[quelle.phase] ?? STATUS_TEXT[quelle.status] ?? null;
}

/**
 * Die Zahlen fuer den Balken, oder null wenn es keine gibt.
 *
 * Null heisst: keinen Balken zeigen. Das ist der Normalfall vor dem Beginn
 * einer Phase und bei jedem Endstatus. Ein Balken ohne Nenner waere geraten,
 * und geraten wird hier nicht.
 *
 * `prozent` erreicht 100 ausschliesslich, wenn die Phase wirklich durch
 * ist. Sonst stuende bei 2852 von 2853 Chunks gerundet 100 Prozent, und der
 * Nutzer wartete vor einem vollen Balken.
 */
export function fortschritt(
  quelle: Source,
): { fertig: number; gesamt: number; prozent: number; einheit: string } | null {
  const gesamt = quelle.phase_gesamt;
  const fertig = quelle.phase_fertig;
  if (
    !IN_ARBEIT.has(quelle.status) ||
    !quelle.phase ||
    gesamt === null ||
    gesamt <= 0 ||
    fertig === null
  ) {
    return null;
  }
  const begrenzt = Math.max(0, Math.min(fertig, gesamt));
  const prozent = begrenzt >= gesamt ? 100 : Math.min(99, Math.floor((begrenzt / gesamt) * 100));
  return {
    fertig: begrenzt,
    gesamt,
    prozent,
    einheit: PHASE_EINHEIT[quelle.phase] ?? 'Schritte',
  };
}

export function statusText(quelle: Source): string {
  if (quelle.status === 'failed') {
    return FEHLER_TEXT[quelle.error_code ?? ''] ?? 'Verarbeitung fehlgeschlagen.';
  }
  const text = STATUS_TEXT[quelle.status] ?? quelle.status;
  return quelle.status === 'ready' && quelle.page_count
    ? `${text} · ${quelle.page_count} Seiten`
    : text;
}

/* --- Die Sprache der Design-Referenz ------------------------------------- */

/**
 * Der Statusname, den die Referenz in ihren Klassen fuehrt.
 *
 * Die Referenz kennt `queued` und `error`, die Datenbank `pending` und
 * `failed`. Abgebildet wird hier und nicht im Schema: Eine Enum-Migration
 * waere ein hoher Preis fuer zwei Woerter, und die Datenbanknamen stehen in
 * Tests, Migrationen und Backend-Code.
 */
export function statusKlasse(status: SourceStatus): 'queued' | 'processing' | 'ready' | 'error' {
  if (status === 'pending') {
    return 'queued';
  }
  if (status === 'failed') {
    return 'error';
  }
  return status;
}

/** Das kurze Etikett am Statuszeichen, woertlich wie in der Referenz. */
const ETIKETT: Record<string, string> = {
  queued: 'In Warteschlange',
  processing: 'Wird verarbeitet',
  ready: 'Bereit',
  error: 'Fehler',
};

export function statusEtikett(status: SourceStatus): string {
  return ETIKETT[statusKlasse(status)];
}

/**
 * Eine Dateigroesse, wie sie in der Referenz steht: "24,1 MB".
 *
 * Megabyte zu 1000 Kilobyte, nicht zu 1024 - dieselbe Rechnung wie im
 * Dateimanager des Betriebssystems. Wer 24,1 MB hochlaedt, soll nicht 23,0
 * lesen und sich fragen, welche Datei das sein soll.
 */
export function groesse(bytes: number | null): string {
  if (bytes === null) {
    return '';
  }
  if (bytes < 1000) {
    return `${bytes} B`;
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1000).toFixed(1).replace('.', ',')} kB`;
  }
  return `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`;
}

/**
 * Die Zusatzangabe unter dem Dateinamen in "Quellen verwalten".
 *
 * Sie sagt bei jedem Status etwas anderes, weil bei jedem Status etwas anderes
 * interessiert: fertig die Groesse des Dokuments, laufend wie weit es ist,
 * gescheitert warum. Steht nichts Genaueres fest, bleibt sie leer statt etwas
 * zu behaupten.
 */
export function zeilenangabe(quelle: Source): string {
  if (quelle.status === 'failed') {
    const code = quelle.error_code ?? '';
    const grund = FEHLER_TEXT[code] ?? 'Verarbeitung fehlgeschlagen.';
    const rat = AUSWEG[code];
    return rat ? `${grund} ${rat}` : grund;
  }
  if (quelle.status === 'ready') {
    const teile = [
      quelle.page_count ? `${quelle.page_count} Seiten` : '',
      groesse(quelle.byte_size),
    ].filter(Boolean);
    return teile.join(' · ');
  }
  if (quelle.status === 'pending') {
    return 'Wartet auf Verarbeitung';
  }
  const stand = fortschritt(quelle);
  if (stand) {
    return `${stand.einheit === 'Seiten' ? 'Seite' : 'Textstelle'} ${stand.fertig} von ${stand.gesamt}`;
  }
  return phaseText(quelle) ?? 'Wird verarbeitet';
}
