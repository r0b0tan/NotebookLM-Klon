-- Fortschritt beim Einlesen, damit die Oberflaeche einen Balken zeigen kann.
--
-- Bewusst drei generische Spalten statt je zwei pro Phase: Eine weitere Phase
-- kostet dann keine Migration mehr, und die Oberflaeche rendert immer
-- dieselben zwei Zahlen mit wechselnder Beschriftung.
--
-- Nur gezaehlte Werte. `phase_gesamt` steht erst fest, wenn es feststeht --
-- die Seitenzahl nach dem Oeffnen des Dokuments, die Chunkzahl nach dem
-- Zerlegen. Vorher bleiben die Spalten null, und die Oberflaeche zeigt
-- keinen Balken statt eines geschaetzten.

alter table public.sources
    add column phase        text,
    add column phase_fertig integer,
    add column phase_gesamt integer;

-- Die Phasennamen sind fachlich, nicht technisch: Sie werden in der
-- Oberflaeche uebersetzt, nicht angezeigt.
alter table public.sources
    add constraint sources_phase_bekannt
        check (phase is null or phase in ('lesen', 'einbetten', 'speichern'));

alter table public.sources
    add constraint sources_fortschritt_plausibel
        check (
            (phase_fertig is null or phase_fertig >= 0)
            and (phase_gesamt is null or phase_gesamt > 0)
            and (
                phase_fertig is null
                or phase_gesamt is null
                or phase_fertig <= phase_gesamt
            )
        );

comment on column public.sources.phase is
    'Welcher Arbeitsschritt gerade laeuft. Null, sobald die Quelle ready oder failed ist.';
comment on column public.sources.phase_fertig is
    'Erledigte Einheiten der laufenden Phase. Gezaehlt, nicht geschaetzt.';
comment on column public.sources.phase_gesamt is
    'Einheiten der laufenden Phase insgesamt. Null, solange die Zahl nicht feststeht.';
