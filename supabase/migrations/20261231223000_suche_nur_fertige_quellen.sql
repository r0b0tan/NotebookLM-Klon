-- Die Suche findet nur noch Quellen, die fertig eingelesen sind.
--
-- Bisher schrieb das Einlesen alle Chunks einer Quelle in einem Insert: Es lag
-- alles da oder nichts. Bei grossen Dokumenten bricht die Datenbank diesen
-- Insert ab, deshalb wird jetzt in Paketen gespeichert (F-62). Damit liegt
-- waehrend des Speicherns ein halbes Dokument in `chunks`, und nach einem
-- Absturz bleibt es liegen. Ohne den Filter kaeme eine Antwort daraus, der man
-- das nicht ansieht.
--
-- Der Filter steht hier und nicht im Backend, weil hier auch der auf den
-- Vektorraum steht: Was die Suche nicht finden darf, entscheidet eine Stelle.
--
-- Signatur, Rueckgabe und Rechte bleiben gleich, die laufende Anwendung merkt
-- nichts. Deshalb kommt die Migration zuerst und danach die neue Fassung, die in
-- Paketen speichert -- andersherum fehlte dazwischen der Schutz.

create or replace function public.match_chunks(
    p_notebook_id     uuid,
    p_query_embedding extensions.vector(1536),
    -- Ohne Default, damit kein Aufrufer die Kennung weglassen kann.
    p_embedding_model text,
    p_match_count     integer          default 8,
    p_min_similarity  double precision default 0.0
)
returns table (
    id          uuid,
    source_id   uuid,
    filename    text,
    page_number integer,
    chunk_index integer,
    content     text,
    char_start  integer,
    char_end    integer,
    rects       jsonb,
    similarity  double precision
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
    select
        c.id,
        c.source_id,
        s.filename,
        c.page_number,
        c.chunk_index,
        c.content,
        c.char_start,
        c.char_end,
        c.rects,
        1 - (c.embedding <=> p_query_embedding) as similarity
    from public.chunks c
    join public.sources s on s.id = c.source_id
    where c.notebook_id = p_notebook_id
      -- Kein halbes Dokument.
      and s.status = 'ready'
      and c.embedding is not null
      -- Nur derselbe Vektorraum. Ein Abstand zwischen zwei Modellen ist eine
      -- Zahl ohne Bedeutung.
      and c.embedding_model = p_embedding_model
      -- Kosinus-Aehnlichkeit: 1 bedeutet gleiche Richtung, 0 orthogonal.
      and 1 - (c.embedding <=> p_query_embedding) >= p_min_similarity
    order by c.embedding <=> p_query_embedding
    limit greatest(coalesce(p_match_count, 0), 0)
$$;


-- Loeschen von Chunks ------------------------------------------------------
--
-- `citations.chunk_id` steht auf `on delete set null`. Fuer jeden geloeschten
-- Chunk sucht die Datenbank also die Zitate, die auf ihn zeigen -- ohne Index
-- jedes Mal durch die ganze Tabelle. Beim erneuten Verarbeiten und beim
-- Entfernen einer grossen Quelle sind das Tausende Durchlaeufe in *einer*
-- Anweisung, und fuer die gilt dasselbe Zeitlimit wie fuer den Insert.

create index citations_chunk_idx on public.citations (chunk_id);
