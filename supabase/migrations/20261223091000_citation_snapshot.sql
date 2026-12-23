-- Zitate tragen ihre Fundstelle selbst.
--
-- Bisher zeigte ein Zitat nur ueber chunk_id auf die Textstelle. Weil diese
-- Referenz beim Loeschen der Quelle auf null gesetzt wird (bewusst: der
-- Verlauf soll seine Antworten behalten), haette ein nachgeladener Verlauf
-- danach keine Seitenzahl und keine Rechtecke mehr gehabt - der Sprung ins PDF
-- waere stillschweigend ins Leere gelaufen.
--
-- Die Angaben werden deshalb beim Anlegen des Zitats festgeschrieben. Das ist
-- eine bewusste Dopplung: Ein Zitat ist ein historischer Beleg, kein Zeiger auf
-- den jeweils aktuellen Stand. Wird das PDF ersetzt, soll die alte Antwort
-- weiterhin zeigen, worauf sie sich damals gestuetzt hat.

alter table public.citations
    add column source_id   uuid references public.sources (id) on delete set null,
    add column filename    text,
    add column page_number integer check (page_number > 0),
    -- Normalisierte Rechtecke, genau wie in chunks.rects.
    add column rects       jsonb not null default '[]'::jsonb;

create index citations_source_idx on public.citations (source_id);
