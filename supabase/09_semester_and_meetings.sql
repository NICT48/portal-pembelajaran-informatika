-- FITUR SEMESTER GANJIL/GENAP & PROGRES PERTEMUAN (OPSI C - HYBRID)
-- Jalankan satu kali melalui Supabase SQL Editor.

begin;

alter table public.materials
  add column if not exists semester text not null default 'genap',
  add column if not exists academic_year text not null default '2026/2027',
  add column if not exists meeting_number integer not null default 1,
  add column if not exists unlock_override boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'materials_semester_check'
  ) then
    alter table public.materials
      add constraint materials_semester_check check (semester in ('ganjil', 'genap'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'materials_meeting_number_check'
  ) then
    alter table public.materials
      add constraint materials_meeting_number_check check (meeting_number between 1 and 30);
  end if;
end $$;

alter table public.classes
  add column if not exists active_semester text not null default 'genap',
  add column if not exists active_academic_year text not null default '2026/2027',
  add column if not exists active_meeting integer not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'classes_active_semester_check'
  ) then
    alter table public.classes
      add constraint classes_active_semester_check check (active_semester in ('ganjil', 'genap'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'classes_active_meeting_check'
  ) then
    alter table public.classes
      add constraint classes_active_meeting_check check (active_meeting between 1 and 30);
  end if;
end $$;

create index if not exists idx_materials_semester_meeting
  on public.materials(academic_year, semester, meeting_number);

commit;
