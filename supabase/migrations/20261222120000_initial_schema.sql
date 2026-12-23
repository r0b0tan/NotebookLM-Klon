-- Grundschema fuer Notebooks, Quellen, Chunks und Chatverlauf.
--
-- chunks.notebook_id ist bewusst denormalisiert: Retrieval-Filter und
-- RLS-Policy kommen damit ohne Join ueber sources aus.

create extension if not exists vector with schema extensions;

-- Notebooks ---------------------------------------------------------------

create table public.notebooks (
    id         uuid primary key default gen_random_uuid(),
    owner_id   uuid not null references auth.users (id) on delete cascade,
    title      text not null check (length(btrim(title)) between 1 and 200),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index notebooks_owner_idx on public.notebooks (owner_id, updated_at desc);

-- Quellen -----------------------------------------------------------------

create type public.source_status as enum ('pending', 'processing', 'ready', 'failed');

create table public.sources (
    id           uuid primary key default gen_random_uuid(),
    notebook_id  uuid not null references public.notebooks (id) on delete cascade,
    filename     text not null check (length(btrim(filename)) between 1 and 300),
    storage_path text not null unique,
    status       public.source_status not null default 'pending',
    -- Fachlicher Fehlercode, kein Bibliotheksdetail. Wird in der Oberflaeche
    -- in eine verstaendliche Meldung uebersetzt.
    error_code   text,
    page_count   integer check (page_count > 0),
    byte_size    bigint  check (byte_size > 0),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

create index sources_notebook_idx on public.sources (notebook_id, created_at);

-- Chunks ------------------------------------------------------------------

create table public.chunks (
    id           uuid primary key default gen_random_uuid(),
    source_id    uuid not null references public.sources (id) on delete cascade,
    notebook_id  uuid not null references public.notebooks (id) on delete cascade,
    page_number  integer not null check (page_number > 0),
    chunk_index  integer not null check (chunk_index >= 0),
    content      text    not null,
    char_start   integer not null check (char_start >= 0),
    char_end     integer not null check (char_end > char_start),
    -- Normalisierte Rechtecke (0..1, Ursprung oben links, CropBox-relativ).
    rects        jsonb   not null default '[]'::jsonb,
    embedding    extensions.vector(1536),
    created_at   timestamptz not null default now(),
    unique (source_id, chunk_index)
);

-- Kein HNSW-Index: bei dieser Datenmenge ist die exakte Suche schneller und
-- genauer. Siehe E-16 im Entscheidungs-Logbuch.
create index chunks_notebook_idx on public.chunks (notebook_id);
create index chunks_source_idx on public.chunks (source_id);

-- Chatverlauf -------------------------------------------------------------

create type public.message_role as enum ('user', 'assistant');

create table public.messages (
    id          uuid primary key default gen_random_uuid(),
    notebook_id uuid not null references public.notebooks (id) on delete cascade,
    role        public.message_role not null,
    content     text not null,
    created_at  timestamptz not null default now()
);

create index messages_notebook_idx on public.messages (notebook_id, created_at);

create table public.citations (
    id         uuid primary key default gen_random_uuid(),
    message_id uuid not null references public.messages (id) on delete cascade,
    -- Bleibt erhalten, wenn die Quelle geloescht wird: die Antwort im Verlauf
    -- soll nicht nachtraeglich ihre Belege verlieren.
    chunk_id   uuid references public.chunks (id) on delete set null,
    marker     integer not null check (marker > 0),
    quote      text,
    unique (message_id, marker)
);

create index citations_message_idx on public.citations (message_id);

-- updated_at pflegen ------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

create trigger notebooks_touch_updated_at
    before update on public.notebooks
    for each row execute function public.touch_updated_at();

create trigger sources_touch_updated_at
    before update on public.sources
    for each row execute function public.touch_updated_at();
