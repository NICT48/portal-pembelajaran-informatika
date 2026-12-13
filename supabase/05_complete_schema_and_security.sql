-- ============================================================================
-- MIGRASI TAHAP 5: SKEMA LENGKAP, KEAMANAN KUIS SERVER-SIDE & HARDENING RPC
-- Jalankan satu kali di Supabase SQL Editor (aman dijalankan ulang / idempoten).
-- ============================================================================

begin;

create extension if not exists pgcrypto;

-- 1. KOLOM TAMBAHAN ASSIGNMENTS & SUBMISSIONS
alter table public.assignments
  add column if not exists file_path text,
  add column if not exists file_name text,
  add column if not exists file_size bigint,
  add column if not exists submission_mode text not null default 'file',
  add column if not exists allow_late boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'assignments_submission_mode_check'
  ) then
    alter table public.assignments
      add constraint assignments_submission_mode_check
      check (submission_mode in ('file', 'link', 'code', 'any'));
  end if;
end $$;

alter table public.submissions
  add column if not exists submission_type text not null default 'file',
  add column if not exists submission_url text,
  add column if not exists submission_text text,
  add column if not exists is_late boolean not null default false;

alter table public.submissions
  alter column file_path set default '',
  alter column file_name set default '',
  alter column file_size set default 0;

alter table public.submissions
  alter column file_size drop not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'submissions_submission_type_check'
  ) then
    alter table public.submissions
      add constraint submissions_submission_type_check
      check (submission_type in ('file', 'link', 'code'));
  end if;
end $$;

-- Pastikan penulisan langsung tabel submissions diblokir dari klien
revoke insert, update, delete on public.submissions from authenticated;
grant select on public.submissions to authenticated;

-- RPC Pengumpulan Tugas Terpadu (File / Link / Kode) dengan validasi server-side
drop function if exists public.submit_assignment_v2(
  uuid, text, text, text, bigint, text, text, text
);
create or replace function public.submit_assignment_v2(
  p_assignment_id uuid,
  p_submission_type text default 'file',
  p_file_path text default '',
  p_file_name text default '',
  p_file_size bigint default 0,
  p_submission_url text default null,
  p_submission_text text default null,
  p_note text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_asg public.assignments;
  v_old public.submissions;
  v_is_late boolean;
  v_status text;
  v_type text;
  v_url text;
  v_text text;
  v_file_path text;
  v_file_name text;
  v_file_size bigint;
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  select * into v_asg
  from public.assignments
  where id = p_assignment_id and status = 'active';

  if not found then
    raise exception 'Tugas tidak ditemukan atau sudah tidak aktif.';
  end if;

  if not exists (
    select 1
    from public.assignment_targets at
    where at.assignment_id = v_asg.id
      and at.class_id = public.my_class_id()
  ) then
    raise exception 'Tugas ini bukan untuk kelas Anda.';
  end if;

  v_is_late := now() > v_asg.due_at;
  if v_is_late and coalesce(v_asg.allow_late, true) = false then
    raise exception 'Maaf, tenggat pengumpulan tugas ini sudah ditutup oleh Guru.';
  end if;

  v_type := lower(trim(coalesce(p_submission_type, 'file')));
  if v_type not in ('file', 'link', 'code') then
    raise exception 'Jenis pengumpulan tidak valid.';
  end if;

  if coalesce(v_asg.submission_mode, 'file') <> 'any'
     and coalesce(v_asg.submission_mode, 'file') <> v_type then
    raise exception 'Jenis pengumpulan tidak sesuai pengaturan tugas ini.';
  end if;

  v_url := nullif(trim(coalesce(p_submission_url, '')), '');
  v_text := nullif(trim(coalesce(p_submission_text, '')), '');

  if v_type = 'file' then
    if coalesce(trim(p_file_path), '') = '' then
      raise exception 'Berkas jawaban wajib diunggah.';
    end if;
    if coalesce(p_file_size, 0) > 2097152 then
      raise exception 'Ukuran berkas maksimal 2 MB.';
    end if;
    v_file_path := p_file_path;
    v_file_name := coalesce(p_file_name, '');
    v_file_size := coalesce(p_file_size, 0);
    v_url := null;
    v_text := null;
  elsif v_type = 'link' then
    if v_url is null or v_url !~* '^https?://' then
      raise exception 'Tautan proyek harus diawali http:// atau https://.';
    end if;
    v_file_path := '';
    v_file_name := v_url;
    v_file_size := 0;
    v_text := null;
  else
    if v_text is null then
      raise exception 'Jawaban teks atau kode program tidak boleh kosong.';
    end if;
    v_file_path := '';
    v_file_name := coalesce(nullif(trim(p_file_name), ''), 'Jawaban Teks/Kode');
    v_file_size := 0;
    v_url := null;
  end if;

  select * into v_old
  from public.submissions
  where assignment_id = v_asg.id
    and student_id = auth.uid();

  v_status := case
    when v_is_late then 'late'
    when v_old.id is not null then 'updated'
    else 'submitted'
  end;

  insert into public.submissions (
    assignment_id, student_id, file_path, file_name, file_size,
    note, submitted_at, status, score, feedback, graded_at,
    submission_type, submission_url, submission_text, is_late
  ) values (
    v_asg.id, auth.uid(), v_file_path, v_file_name, v_file_size,
    coalesce(p_note, ''), now(), v_status, null, null, null,
    v_type, v_url, v_text, v_is_late
  )
  on conflict (assignment_id, student_id) do update set
    file_path = excluded.file_path,
    file_name = excluded.file_name,
    file_size = excluded.file_size,
    note = excluded.note,
    submitted_at = now(),
    status = excluded.status,
    score = null,
    feedback = null,
    graded_at = null,
    submission_type = excluded.submission_type,
    submission_url = excluded.submission_url,
    submission_text = excluded.submission_text,
    is_late = excluded.is_late;

  return jsonb_build_object('ok', true, 'old_path', v_old.file_path);
end;
$$;

grant execute on function public.submit_assignment_v2(
  uuid, text, text, text, bigint, text, text, text
) to authenticated;

-- RPC untuk Guru saat membersihkan berkas pengumpulan di Storage
drop function if exists public.teacher_mark_submission_file_deleted(uuid, text);
create or replace function public.teacher_mark_submission_file_deleted(
  p_submission_id uuid,
  p_new_file_name text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_teacher() then
    raise exception 'Akses ditolak.';
  end if;

  update public.submissions
  set file_path = '',
      file_name = coalesce(nullif(trim(p_new_file_name), ''), file_name || ' (berkas dihapus)')
  where id = p_submission_id;
end;
$$;

grant execute on function public.teacher_mark_submission_file_deleted(uuid, text) to authenticated;

-- 2. PAPAN PENGUMUMAN & LEADERBOARD KELAS
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content text not null,
  class_id uuid references public.classes(id) on delete cascade,
  pinned boolean not null default false,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_announcements_class on public.announcements(class_id);
alter table public.announcements enable row level security;

do $$
declare
  r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'announcements'
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

create policy "announcements visible"
on public.announcements for select to authenticated
using (
  public.is_teacher()
  or (
    exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid() and pr.status = 'active'
    )
    and (class_id is null or class_id = public.my_class_id())
  )
);

create policy "teachers manage announcements"
on public.announcements for all to authenticated
using (public.is_teacher())
with check (public.is_teacher() and created_by = auth.uid());

drop function if exists public.get_class_leaderboard();
create or replace function public.get_class_leaderboard()
returns table (
  student_id uuid,
  full_name text,
  completed_materials bigint,
  submitted_assignments bigint,
  average_score numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as student_id,
    p.full_name,
    coalesce((
      select count(*)
      from public.material_reading_progress mrp
      where mrp.student_id = p.id and mrp.status = 'completed'
    ), 0) as completed_materials,
    coalesce((
      select count(*)
      from public.submissions s
      where s.student_id = p.id
    ), 0) as submitted_assignments,
    coalesce((
      select round(avg(s.score)::numeric, 1)
      from public.submissions s
      where s.student_id = p.id and s.status = 'graded' and s.score is not null
    ), 0) as average_score
  from public.profiles p
  where p.role = 'student'
    and p.status = 'active'
    and p.class_id = public.my_class_id()
  order by completed_materials desc, submitted_assignments desc, average_score desc, p.full_name asc
  limit 5;
$$;

grant execute on function public.get_class_leaderboard() to authenticated;

-- 3. KUIS PILIHAN GANDA & PENILAIAN SERVER-SIDE
create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  class_ids uuid[] not null default '{}',
  duration_minutes integer not null default 30 check (duration_minutes >= 1),
  passing_score integer not null default 75 check (passing_score between 0 and 100),
  due_at timestamptz,
  is_published boolean not null default false,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  question_text text not null,
  options jsonb not null,
  correct_index integer not null check (correct_index between 0 and 3),
  order_index integer not null default 1
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  answers jsonb not null default '{}'::jsonb,
  score integer not null default 0 check (score between 0 and 100),
  correct_count integer not null default 0,
  total_questions integer not null default 0,
  submitted_at timestamptz not null default now(),
  unique(quiz_id, student_id)
);

create index if not exists idx_quiz_questions_quiz on public.quiz_questions(quiz_id, order_index);
create index if not exists idx_quiz_attempts_quiz on public.quiz_attempts(quiz_id);
create index if not exists idx_quiz_attempts_student on public.quiz_attempts(student_id);

alter table public.quizzes enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_attempts enable row level security;

-- Bersihkan seluruh policy lama pada tabel kuis & pengumuman agar tidak ada celah policy sisa
do $$
declare
  r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('quizzes', 'quiz_questions', 'quiz_attempts')
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

create policy "quizzes visible"
on public.quizzes for select to authenticated
using (
  public.is_teacher()
  or (is_published = true and public.my_class_id() = any(class_ids))
);

create policy "teachers manage quizzes"
on public.quizzes for all to authenticated
using (public.is_teacher())
with check (public.is_teacher());

-- Ketatkan quiz_questions: hanya Guru yang dapat SELECT langsung (agar correct_index tidak bocor ke Santri)
create policy "teachers manage quiz questions"
on public.quiz_questions for all to authenticated
using (public.is_teacher())
with check (public.is_teacher());

-- Ketatkan quiz_attempts: Santri hanya bisa membaca hasil miliknya, insert/update lewat RPC server-side
create policy "quiz attempts visible"
on public.quiz_attempts for select to authenticated
using (public.is_teacher() or student_id = auth.uid());

revoke insert, update, delete on public.quiz_attempts from authenticated;
grant select on public.quiz_attempts to authenticated;

-- RPC Soal Kuis untuk Santri (TANPA correct_index)
drop function if exists public.get_quiz_questions_for_student(uuid);
create or replace function public.get_quiz_questions_for_student(p_quiz_id uuid)
returns table (
  id uuid,
  quiz_id uuid,
  question_text text,
  options jsonb,
  order_index integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  if not public.is_teacher() and not exists (
    select 1
    from public.quizzes q
    where q.id = p_quiz_id
      and q.is_published = true
      and public.my_class_id() = any(q.class_ids)
  ) then
    raise exception 'Kuis tidak tersedia untuk kelas Anda.';
  end if;

  return query
  select qq.id, qq.quiz_id, qq.question_text, qq.options, qq.order_index
  from public.quiz_questions qq
  where qq.quiz_id = p_quiz_id
  order by qq.order_index asc;
end;
$$;

grant execute on function public.get_quiz_questions_for_student(uuid) to authenticated;

-- RPC Kirim & Hitung Nilai Kuis di Server (anti-curang)
drop function if exists public.submit_quiz_attempt(uuid, jsonb);
create or replace function public.submit_quiz_attempt(
  p_quiz_id uuid,
  p_answers jsonb
) returns public.quiz_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quiz public.quizzes;
  v_total integer := 0;
  v_correct integer := 0;
  v_score integer := 0;
  v_result public.quiz_attempts;
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'student' and status = 'active'
  ) then
    raise exception 'Hanya Santri aktif yang dapat mengerjakan kuis.';
  end if;

  select * into v_quiz
  from public.quizzes
  where id = p_quiz_id
    and is_published = true
    and public.my_class_id() = any(class_ids);

  if not found then
    raise exception 'Kuis tidak ditemukan atau belum diterbitkan untuk kelas Anda.';
  end if;

  if v_quiz.due_at is not null and now() > (v_quiz.due_at + interval '60 seconds') then
    raise exception 'Maaf, batas waktu pengerjaan kuis ini sudah berakhir.';
  end if;

  if exists (
    select 1 from public.quiz_attempts
    where quiz_id = p_quiz_id and student_id = auth.uid()
  ) then
    raise exception 'Anda sudah mengumpulkan jawaban untuk kuis ini.';
  end if;

  select
    count(*)::integer,
    coalesce(sum(
      case
        when (p_answers ->> qq.id::text) ~ '^[0-3]$'
         and (p_answers ->> qq.id::text)::integer = qq.correct_index
        then 1 else 0
      end
    ), 0)::integer
  into v_total, v_correct
  from public.quiz_questions qq
  where qq.quiz_id = p_quiz_id;

  if v_total = 0 then
    raise exception 'Kuis ini belum memiliki butir soal.';
  end if;

  v_score := round((v_correct::numeric / v_total::numeric) * 100)::integer;

  insert into public.quiz_attempts (
    quiz_id, student_id, answers, score, correct_count, total_questions, submitted_at
  ) values (
    p_quiz_id, auth.uid(), coalesce(p_answers, '{}'::jsonb), v_score, v_correct, v_total, now()
  )
  returning * into v_result;

  return v_result;
end;
$$;

grant execute on function public.submit_quiz_attempt(uuid, jsonb) to authenticated;

-- RPC Pembahasan Kuis untuk Santri (kunci jawaban hanya dibuka setelah santri submit)
drop function if exists public.get_quiz_review_for_student(uuid);
create or replace function public.get_quiz_review_for_student(p_quiz_id uuid)
returns table (
  id uuid,
  quiz_id uuid,
  question_text text,
  options jsonb,
  correct_index integer,
  order_index integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  if not public.is_teacher() and not exists (
    select 1 from public.quiz_attempts qa
    where qa.quiz_id = p_quiz_id and qa.student_id = auth.uid()
  ) then
    raise exception 'Kunci jawaban hanya dapat dilihat setelah Anda menyelesaikan kuis.';
  end if;

  return query
  select qq.id, qq.quiz_id, qq.question_text, qq.options, qq.correct_index, qq.order_index
  from public.quiz_questions qq
  where qq.quiz_id = p_quiz_id
  order by qq.order_index asc;
end;
$$;

grant execute on function public.get_quiz_review_for_student(uuid) to authenticated;

-- 4. RPC MANAJEMEN STORAGE & AKUN SANTRI (GURU)
drop function if exists public.get_teacher_storage_objects();
create or replace function public.get_teacher_storage_objects()
returns table (
  id uuid,
  bucket_id text,
  file_path text,
  size_bytes bigint,
  mimetype text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, storage
as $$
begin
  if not public.is_teacher() then
    raise exception 'Akses ditolak.';
  end if;

  return query
  select
    o.id,
    o.bucket_id,
    o.name as file_path,
    coalesce((o.metadata->>'size')::bigint, 0) as size_bytes,
    o.metadata->>'mimetype' as mimetype,
    o.created_at
  from storage.objects o
  where o.bucket_id in ('materials', 'submissions')
  order by o.created_at desc;
end;
$$;

grant execute on function public.get_teacher_storage_objects() to authenticated;

drop function if exists public.teacher_update_student_name(uuid, text);
create or replace function public.teacher_update_student_name(
  p_student_id uuid,
  p_full_name text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(coalesce(p_full_name, ''));
begin
  if not public.is_teacher() then
    raise exception 'Akses ditolak.';
  end if;
  if length(v_name) < 2 then
    raise exception 'Nama santri terlalu pendek.';
  end if;

  update public.profiles
  set full_name = v_name
  where id = p_student_id and role = 'student';
end;
$$;

grant execute on function public.teacher_update_student_name(uuid, text) to authenticated;

drop function if exists public.teacher_reset_student_password(uuid, text);
create or replace function public.teacher_reset_student_password(
  p_student_id uuid,
  p_new_password text
) returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_pw text := trim(coalesce(p_new_password, ''));
begin
  if not public.is_teacher() then
    raise exception 'Akses ditolak.';
  end if;
  if length(v_pw) < 8 then
    raise exception 'Kata sandi baru minimal harus 8 karakter.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_student_id and role = 'student'
  ) then
    raise exception 'Akun santri tidak ditemukan.';
  end if;

  update auth.users
  set encrypted_password = crypt(v_pw, gen_salt('bf')),
      updated_at = now()
  where id = p_student_id;
end;
$$;

grant execute on function public.teacher_reset_student_password(uuid, text) to authenticated;

drop function if exists public.teacher_delete_student(uuid);
create or replace function public.teacher_delete_student(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_teacher() then
    raise exception 'Akses ditolak.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_student_id and role = 'student'
  ) then
    raise exception 'Akun santri tidak ditemukan.';
  end if;

  delete from auth.users where id = p_student_id;
end;
$$;

grant execute on function public.teacher_delete_student(uuid) to authenticated;

commit;

