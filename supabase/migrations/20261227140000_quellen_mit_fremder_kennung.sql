-- Welche Quellen eines Notizbuchs tragen Einbettungen aus einem fremden
-- Vektorraum?
--
-- Gebraucht beim Lesen der Quellenliste, um eine Quelle freizugeben, die
-- zwar `ready` ist, deren Chunks die Suche aber nicht mehr erreicht
-- (F-23). Ohne diese Funktion muesste das Backend alle Chunk-Zeilen des
-- Notizbuchs laden, um auf die verschiedenen `source_id` zu kommen -- bei
-- einem Dokument mit 200 Seiten sind das Tausende Zeilen, und die Liste wird
-- waehrend des Einlesens im Sekundentakt abgerufen. Die Antwort hat hier
-- hoechstens so viele Zeilen, wie das Notizbuch Quellen hat.
--
-- `security invoker` wie bei `match_chunks` und aus demselben Grund: Die
-- Funktion laeuft unter der Identitaet des Aufrufers, damit Row Level
-- Security auf `chunks` entscheidet, was sichtbar ist -- nicht der
-- uebergebene Parameter. Der Filter auf notebook_id grenzt zusaetzlich auf
-- das gefragte Notizbuch ein.

create function public.sources_mit_fremder_kennung(
    p_notebook_id     uuid,
    -- Ohne Default, damit kein Aufrufer versehentlich gegen NULL vergleicht
    -- und eine leere Liste fuer "alles in Ordnung" haelt.
    p_embedding_model text
)
returns table (source_id uuid)
language sql
stable
security invoker
set search_path = public, extensions
as $$
    select distinct c.source_id
    from public.chunks c
    where c.notebook_id = p_notebook_id
      and c.embedding_model <> p_embedding_model
$$;

revoke all on function public.sources_mit_fremder_kennung(uuid, text)
    from public, anon;

grant execute on function public.sources_mit_fremder_kennung(uuid, text)
    to authenticated;
