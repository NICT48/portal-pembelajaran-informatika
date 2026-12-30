-- ============================================================================
-- MIGRASI TAHAP 8: DUKUNGAN VIDEO YOUTUBE 16:9 PADA MATERI (IDEMPOTEN)
-- Jalankan satu kali di Supabase SQL Editor.
-- Kolom file_path, file_name, dan file_size sudah nullable sejak migrasi 01,
-- sehingga satu materi kini dapat berupa: PDF saja, Video saja, atau PDF + Video.
-- ============================================================================

begin;

alter table public.materials
  add column if not exists video_url text;

commit;
