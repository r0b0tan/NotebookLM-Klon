-- Privater Bucket fuer die hochgeladenen PDFs.
--
-- Pfadschema: {user_id}/{notebook_id}/{source_id}.pdf
-- Der erste Pfadbestandteil traegt die Zugriffspruefung: nur der Eigentuemer
-- sieht seine Dateien. Das gilt auch fuer das Erzeugen von Signed URLs - die
-- setzt eine Leseberechtigung auf das Objekt voraus.
--
-- Hochgeladen wird ausschliesslich ueber das Backend (Service-Role), damit
-- Groesse und Dateityp an genau einer Stelle geprueft werden, bevor etwas
-- gespeichert wird. Fuer `authenticated` gibt es daher keine Schreib-Policy.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sources', 'sources', false, 26214400, array['application/pdf'])
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

create policy sources_objects_select_own on storage.objects
    for select to authenticated
    using (
        bucket_id = 'sources'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );
