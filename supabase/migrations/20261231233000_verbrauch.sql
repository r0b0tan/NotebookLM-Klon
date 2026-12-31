-- Verbrauch je Nutzer, unabhaengig von dem, was er loescht.
--
-- Das Fragenkontingent zaehlte bisher die gespeicherten Nachrichten. Mit dem
-- Notizbuch verschwanden die, und der Zaehler stand wieder auf null. Ausserdem
-- lagen Zaehlen und Speichern Sekunden auseinander: Gleichzeitige Fragen sahen
-- alle denselben Stand. Siehe F-64.

create table public.verbrauch (
    id      bigint generated always as identity primary key,
    user_id uuid not null references auth.users (id) on delete cascade,
    art     text not null check (art in ('frage', 'upload')),
    am      timestamptz not null default now()
);

create index verbrauch_nutzer_idx on public.verbrauch (user_id, art, am);

-- Keine Policy und keine Rechte fuer Nutzer, auch nicht zum Lesen: Wer seinen
-- Zaehler aendern kann, hat keine Grenze.
alter table public.verbrauch enable row level security;
revoke all on public.verbrauch from anon, authenticated;
grant select, insert, update, delete on public.verbrauch to service_role;


-- Zaehlt und bucht in einem Schritt.
--
-- Liefert 0, wenn gebucht wurde, sonst die Sekunden, bis wieder etwas frei wird.
-- Das Fenster gleitet ueber 24 Stunden. Ab Mitternacht gezaehlt waere um 23:59
-- und 00:01 zusammen das Doppelte moeglich.

create function public.verbrauch_buchen(p_user_id uuid, p_art text, p_grenze integer)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
    v_anzahl   integer;
    v_aelteste timestamptz;
begin
    -- Eine Buchung nach der anderen, je Nutzer und Art. Ohne die Sperre zaehlen
    -- zwei gleichzeitige Aufrufe denselben Stand und buchen beide.
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || p_art, 0));

    delete from public.verbrauch
    where user_id = p_user_id and art = p_art and am <= now() - interval '1 day';

    select count(*), min(am) into v_anzahl, v_aelteste
    from public.verbrauch
    where user_id = p_user_id and art = p_art;

    if v_anzahl < p_grenze then
        insert into public.verbrauch (user_id, art) values (p_user_id, p_art);
        return 0;
    end if;

    return greatest(1, ceil(extract(epoch from v_aelteste + interval '1 day' - now())));
end
$$;

revoke execute on function public.verbrauch_buchen(uuid, text, integer)
    from public, anon, authenticated;
grant execute on function public.verbrauch_buchen(uuid, text, integer) to service_role;
