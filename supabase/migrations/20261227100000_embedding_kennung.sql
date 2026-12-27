-- Herkunft der Vektoren festhalten.
--
-- `chunks.embedding` war ein nacktes vector(1536): Der Zeile war nicht
-- anzusehen, aus welchem Vektorraum ihr Inhalt stammt. Ein Hash-Vektor aus
-- `LLM_PROVIDER=fake` und ein OpenAI-Vektor lagen damit im selben Index, und
-- `match_chunks` rechnete zwischen ihnen eine Kosinus-Aehnlichkeit aus, die
-- wie ein Treffer aussieht und keiner ist. Kein Fehler, keine Meldung, nur
-- falsche Belege -- und der Zitatvertrag aus ADR 0003 sichert zu, dass eine
-- Markierung auf eine Stelle zeigt, die dem Modell vorlag.
--
-- Die Kennung traegt die Chunk-Zeile selbst, nicht `sources`: Sie haelt den
-- Vektor, also beschreibt sie sich selbst. Auf `sources` gaebe es ein
-- Zeitfenster zwischen gesetztem Status und ersetzten Chunks, in dem die
-- Quelle etwas anderes behauptet als ihre eigenen Zeilen.

alter table public.chunks add column embedding_model text;

-- Bestandszeilen: Welches Modell sie erzeugt hat, laesst sich nachtraeglich
-- nicht feststellen -- die Information gibt es schlicht nicht. 'unbekannt'
-- sagt das, statt ein plausibles Etikett zu erfinden. Solche Zeilen matchen
-- nie; ihre Quelle verlangt einmal "Erneut verarbeiten".
update public.chunks set embedding_model = 'unbekannt' where embedding_model is null;

-- Kein Default: Ein Insert, der die Kennung vergisst, soll scheitern, statt
-- still einen Wert anzunehmen. Ein Default waere genau die stille Annahme,
-- die diese Migration abstellt.
alter table public.chunks alter column embedding_model set not null;


-- Suche: nur Chunks aus demselben Vektorraum ------------------------------
--
-- Die alte Signatur wird entfernt, nicht nur ueberschrieben. Bliebe sie
-- stehen, waere sie weiterhin fuer `authenticated` ausfuehrbar und der Filter
-- damit optional -- eine Schranke, an der man vorbeigehen kann, ist keine.

drop function if exists public.match_chunks(
    uuid, extensions.vector(1536), integer, double precision
);

create function public.match_chunks(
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
      and c.embedding is not null
      -- Nur derselbe Vektorraum. Ein Abstand zwischen zwei Modellen ist eine
      -- Zahl ohne Bedeutung.
      and c.embedding_model = p_embedding_model
      -- Kosinus-Aehnlichkeit: 1 bedeutet gleiche Richtung, 0 orthogonal.
      and 1 - (c.embedding <=> p_query_embedding) >= p_min_similarity
    order by c.embedding <=> p_query_embedding
    limit greatest(coalesce(p_match_count, 0), 0)
$$;

revoke all on function public.match_chunks(
    uuid, extensions.vector(1536), text, integer, double precision
) from public, anon;

grant execute on function public.match_chunks(
    uuid, extensions.vector(1536), text, integer, double precision
) to authenticated;
