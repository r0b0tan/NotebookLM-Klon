-- Row Level Security.
--
-- Zwei unterschiedliche Schutzbeduerfnisse, zwei unterschiedliche Regelwerke:
--
-- 1. **Notebooks** legt der Nutzer selbst an, benennt sie um und loescht sie.
--    Hier gibt es volle Schreibrechte, und RLS prueft bei jedem Schreibzugriff
--    das Eigentum. Das Backend arbeitet dafuer mit dem Nutzer-JWT, nicht mit
--    dem Service-Role-Key - RLS greift also auch hinter der API.
--
-- 2. **Quellen, Chunks, Nachrichten und Zitate** entstehen ausschliesslich in
--    den Ablaeufen der Anwendung: Upload, Verarbeitung, Antwortgenerierung.
--    Fuer die Rolle `authenticated` gibt es hier bewusst *keine*
--    Schreib-Policy. Ein direkter Schreibzugriff ueber die Data API wird damit
--    von der Datenbank abgewiesen, nicht erst von der Anwendungslogik.
--    Geschrieben wird nur ueber den Service-Role-Key im Backend, das die
--    Zugehoerigkeit zuvor explizit prueft.
--
-- Lesen darf durchgaengig nur der Eigentuemer, transitiv ueber das Notebook.
-- `(select auth.uid())` statt `auth.uid()`: so wertet Postgres den Aufruf
-- einmal pro Anfrage aus statt einmal pro Zeile.

alter table public.notebooks enable row level security;
alter table public.sources   enable row level security;
alter table public.chunks    enable row level security;
alter table public.messages  enable row level security;
alter table public.citations enable row level security;

grant select on public.notebooks, public.sources, public.chunks,
                public.messages, public.citations to authenticated;
grant insert, update, delete on public.notebooks to authenticated;

-- Notebooks: der Eigentuemer darf alles -----------------------------------

create policy notebooks_select_own on public.notebooks
    for select to authenticated
    using (owner_id = (select auth.uid()));

create policy notebooks_insert_own on public.notebooks
    for insert to authenticated
    with check (owner_id = (select auth.uid()));

create policy notebooks_update_own on public.notebooks
    for update to authenticated
    using (owner_id = (select auth.uid()))
    with check (owner_id = (select auth.uid()));

create policy notebooks_delete_own on public.notebooks
    for delete to authenticated
    using (owner_id = (select auth.uid()));

-- Abgeleitete Tabellen: nur lesen, und nur das eigene ----------------------

create policy sources_select_own on public.sources
    for select to authenticated
    using (
        notebook_id in (
            select id from public.notebooks where owner_id = (select auth.uid())
        )
    );

create policy chunks_select_own on public.chunks
    for select to authenticated
    using (
        notebook_id in (
            select id from public.notebooks where owner_id = (select auth.uid())
        )
    );

create policy messages_select_own on public.messages
    for select to authenticated
    using (
        notebook_id in (
            select id from public.notebooks where owner_id = (select auth.uid())
        )
    );

create policy citations_select_own on public.citations
    for select to authenticated
    using (
        message_id in (
            select m.id
            from public.messages m
            join public.notebooks n on n.id = m.notebook_id
            where n.owner_id = (select auth.uid())
        )
    );

-- Fuer anon gibt es nichts.
revoke all on public.notebooks, public.sources, public.chunks,
               public.messages, public.citations from anon;
