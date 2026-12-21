-- ============================================================================
-- MIGRASI TAHAP 6: HARDENING RLS & RPC (IDEMPOTEN)
-- Jalankan satu kali di Supabase SQL Editor setelah 05_complete_schema_and_security.sql
-- ============================================================================

begin;

-- 1. KETATKAN POLICY QUIZZES (pastikan hanya Santri aktif yang dapat membaca)
drop policy if exists "quizzes visible" on public.quizzes;
create policy "quizzes visible"
on public.quizzes for select to authenticated
using (
  public.is_teacher()
  or (
    is_published = true
    and exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid()
        and pr.role = 'student'
        and pr.status = 'active'
    )
    and public.my_class_id() = any(class_ids)
  )
);

-- 2. HARDENING submit_assignment_v2
--    - Wajib role = 'student' dan status = 'active'
--    - Validasi prefix file_path harus milik user sendiri (auth.uid()/)
--    - Validasi batas panjang URL, teks/kode, dan catatan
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
  v_note text;
  v_file_path text;
  v_file_name text;
  v_file_size bigint;
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'student' and status = 'active'
  ) then
    raise exception 'Hanya Santri aktif yang dapat mengumpulkan tugas.';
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
  v_note := left(coalesce(p_note, ''), 2000);

  if v_type = 'file' then
    v_file_path := trim(coalesce(p_file_path, ''));
    if v_file_path = '' then
      raise exception 'Berkas jawaban wajib diunggah.';
    end if;
    if position('..' in v_file_path) > 0 then
      raise exception 'Path berkas tidak valid.';
    end if;
    -- Validasi ketat struktur path unggahan: <assignment_id>/<auth.uid()>/<filename>
    if split_part(v_file_path, '/', 1) <> p_assignment_id::text
       or split_part(v_file_path, '/', 2) <> auth.uid()::text then
      raise exception 'Path berkas tidak sesuai dengan tugas atau akun Anda.';
    end if;
    if coalesce(p_file_size, 0) < 0 or coalesce(p_file_size, 0) > 2097152 then
      raise exception 'Ukuran berkas maksimal 2 MB.';
    end if;
    v_file_name := left(coalesce(p_file_name, ''), 255);
    v_file_size := coalesce(p_file_size, 0);
    v_url := null;
    v_text := null;
  elsif v_type = 'link' then
    if v_url is null or v_url !~* '^https?://' then
      raise exception 'Tautan proyek harus diawali http:// atau https://.';
    end if;
    if length(v_url) > 2000 then
      raise exception 'Tautan terlalu panjang (maksimal 2000 karakter).';
    end if;
    v_file_path := '';
    v_file_name := left(v_url, 255);
    v_file_size := 0;
    v_text := null;
  else
    if v_text is null then
      raise exception 'Jawaban teks atau kode program tidak boleh kosong.';
    end if;
    if length(v_text) > 50000 then
      raise exception 'Jawaban teks/kode terlalu panjang (maksimal 50000 karakter).';
    end if;
    v_file_path := '';
    v_file_name := left(coalesce(nullif(trim(p_file_name), ''), 'Jawaban Teks/Kode'), 255);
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
    v_note, now(), v_status, null, null, null,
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

-- 3. HARDENING get_class_leaderboard (wajib akun aktif)
create or replace function public.get_class_leaderboard()
returns table (
  student_id uuid,
  full_name text,
  completed_materials bigint,
  submitted_assignments bigint,
  average_score numeric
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

  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active'
  ) then
    return;
  end if;

  return query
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
end;
$$;

-- 4. HARDENING get_quiz_questions_for_student (wajib Santri aktif / Guru)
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

  if not public.is_teacher() and not (
    exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid()
        and pr.role = 'student'
        and pr.status = 'active'
    )
    and exists (
      select 1
      from public.quizzes q
      where q.id = p_quiz_id
        and q.is_published = true
        and public.my_class_id() = any(q.class_ids)
    )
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

-- 5. HARDENING submit_quiz_attempt (validasi tipe JSONB p_answers)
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
  v_answers jsonb := coalesce(p_answers, '{}'::jsonb);
  v_total integer := 0;
  v_correct integer := 0;
  v_score integer := 0;
  v_result public.quiz_attempts;
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  if jsonb_typeof(v_answers) <> 'object' then
    raise exception 'Format jawaban tidak valid.';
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
        when (v_answers ->> qq.id::text) ~ '^[0-3]$'
         and (v_answers ->> qq.id::text)::integer = qq.correct_index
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
    p_quiz_id, auth.uid(), v_answers, v_score, v_correct, v_total, now()
  )
  returning * into v_result;

  return v_result;
end;
$$;

-- 6. REVOKE EXECUTE DARI PUBLIC & ANON (defense-in-depth untuk semua RPC SECURITY DEFINER)
revoke execute on function public.submit_assignment_v2(uuid, text, text, text, bigint, text, text, text) from public, anon;
revoke execute on function public.teacher_mark_submission_file_deleted(uuid, text) from public, anon;
revoke execute on function public.get_class_leaderboard() from public, anon;
revoke execute on function public.get_quiz_questions_for_student(uuid) from public, anon;
revoke execute on function public.submit_quiz_attempt(uuid, jsonb) from public, anon;
revoke execute on function public.get_quiz_review_for_student(uuid) from public, anon;
revoke execute on function public.get_teacher_storage_objects() from public, anon;
revoke execute on function public.teacher_update_student_name(uuid, text) from public, anon;
revoke execute on function public.teacher_reset_student_password(uuid, text) from public, anon;
revoke execute on function public.teacher_delete_student(uuid) from public, anon;

grant execute on function public.submit_assignment_v2(uuid, text, text, text, bigint, text, text, text) to authenticated;
grant execute on function public.teacher_mark_submission_file_deleted(uuid, text) to authenticated;
grant execute on function public.get_class_leaderboard() to authenticated;
grant execute on function public.get_quiz_questions_for_student(uuid) to authenticated;
grant execute on function public.submit_quiz_attempt(uuid, jsonb) to authenticated;
grant execute on function public.get_quiz_review_for_student(uuid) to authenticated;
grant execute on function public.get_teacher_storage_objects() to authenticated;
grant execute on function public.teacher_update_student_name(uuid, text) to authenticated;
grant execute on function public.teacher_reset_student_password(uuid, text) to authenticated;
grant execute on function public.teacher_delete_student(uuid) to authenticated;

commit;