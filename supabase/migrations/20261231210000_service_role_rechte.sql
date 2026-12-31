-- Rechte des Service-Clients ausdruecklich vergeben.
--
-- `service_role` umgeht Row Level Security, aber nicht die Tabellenrechte.
-- Bis hierher kamen die aus den Voreinstellungen von Supabase, die neuen
-- Tabellen in `public` lokal alle Rechte mitgeben. Die Produktivinstanz tut das
-- nicht: Dort koennte der Service-Client keine Quelle registrieren, keine
-- Chunks und keine Antwort schreiben. Siehe F-61.
--
-- An den Rechten von `authenticated` und `anon` aendert sich nichts; die stehen
-- schon ausdruecklich in 20261222120100_rls_policies.sql.

grant select, insert, update, delete
    on public.notebooks, public.sources, public.chunks,
       public.messages, public.citations
    to service_role;
