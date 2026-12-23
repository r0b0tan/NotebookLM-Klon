-- Vektorsuche als Datenbankfunktion.
--
-- Warum ueberhaupt eine Funktion: PostgREST kann nicht nach dem
-- Abstandsoperator <=> sortieren. Ohne diese Funktion muesste das Backend alle
-- Chunks laden und im Speicher sortieren - bei jedem Frageaufruf.
--
-- Warum `security invoker` und nicht `security definer`:
-- Die Funktion laeuft unter der Identitaet des Aufrufers, damit Row Level
-- Security auf `chunks` und `sources` auch hier greift. Ein `security definer`
-- waere bequemer - er wuerde den Parameter p_notebook_id zur einzigen
-- Zugriffspruefung machen. Dann haette ein vertippter oder manipulierter
-- Parameter fremde Textstellen in die Antwort geholt. So entscheidet
-- weiterhin die Datenbank, nicht das Argument.
--
-- Der Filter auf notebook_id bleibt trotzdem drin: Er grenzt die Suche auf das
-- gefragte Notebook ein. RLS verhindert Fremdzugriff, der Filter verhindert,
-- dass Treffer aus den *eigenen* anderen Notebooks hineinrutschen.

create or replace function public.match_chunks(
    p_notebook_id     uuid,
    p_query_embedding extensions.vector(1536),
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
      and c.embedding is not null
      -- Kosinus-Aehnlichkeit: 1 bedeutet gleiche Richtung, 0 orthogonal.
      and 1 - (c.embedding <=> p_query_embedding) >= p_min_similarity
    order by c.embedding <=> p_query_embedding
    limit greatest(coalesce(p_match_count, 0), 0)
$$;

revoke all on function public.match_chunks(
    uuid, extensions.vector(1536), integer, double precision
) from public, anon;

grant execute on function public.match_chunks(
    uuid, extensions.vector(1536), integer, double precision
) to authenticated;
