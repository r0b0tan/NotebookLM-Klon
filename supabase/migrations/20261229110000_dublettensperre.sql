-- Dieselbe Datei soll nicht zweimal im selben Notizbuch liegen.
--
-- Ohne diese Sperre war jeder Upload zwangslaeufig neu: `storage_path` traegt
-- eine frische UUID und ist damit zwar `unique`, aber auf einem Wert, der nie
-- kollidieren kann. Zweimal dasselbe PDF bedeutete doppelte Chunks, doppelte
-- Treffer in der Suche und eine Antwort, die dieselbe Textstelle aus zwei
-- scheinbar verschiedenen Quellen belegt.
--
-- Erkannt wird Byte-Gleichheit, nicht inhaltliche Aehnlichkeit: SHA-256 ueber
-- die hochgeladenen Bytes. Der Dateiname taugt dafuer nicht -- derselbe
-- Bericht heisst mal `bericht.pdf`, mal `bericht (1).pdf`, und zwei ganz
-- verschiedene Dokumente heissen beide `Jahresbericht.pdf`.
--
-- Die Grenze ist das Notizbuch, nicht das Konto: Dasselbe PDF in zwei
-- Recherchen ist gewollt. Innerhalb eines Notizbuchs ist eine zweite Kopie
-- sinnlos.

alter table public.sources
    add column content_hash text
        check (content_hash ~ '^[0-9a-f]{64}$');

comment on column public.sources.content_hash is
    'SHA-256 der hochgeladenen Bytes, hexadezimal in Kleinbuchstaben. '
    'Null bei Quellen, die vor der Dublettensperre angelegt wurden.';

-- Die Spalte bleibt bewusst nullable, und der Index ist deshalb kein
-- Constraint auf einer Pflichtspalte: Postgres laesst beliebig viele `null`
-- in einem Unique-Index zu. Der Altbestand ohne Hash blockiert damit nichts.
-- Der Preis ist, dass eine schon vorhandene Quelle einmal durchrutscht --
-- erst der Upload danach kollidiert, weil dann beide Zeilen einen Hash haben.
create unique index sources_dublette_idx
    on public.sources (notebook_id, content_hash);
