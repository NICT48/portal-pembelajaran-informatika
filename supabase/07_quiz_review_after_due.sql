-- ============================================================================
-- MIGRASI TAHAP 7: KUNCI JAWABAN KUIS BARU TERBUKA SETELAH TENGGAT (IDEMPOTEN)
-- Jalankan satu kali di Supabase SQL Editor.
-- ============================================================================

begin;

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
declare
  v_quiz public.quizzes;
begin
  if auth.uid() is null then
    raise exception 'Silakan masuk terlebih dahulu.';
  end if;

  -- Guru selalu dapat melihat seluruh soal & kunci jawaban
  if public.is_teacher() then
    return query
    select qq.id, qq.quiz_id, qq.question_text, qq.options, qq.correct_index, qq.order_index
    from public.quiz_questions qq
    where qq.quiz_id = p_quiz_id
    order by qq.order_index asc;
    return;
  end if;

  -- Santri wajib sudah mengerjakan kuis terlebih dahulu
  if not exists (
    select 1 from public.quiz_attempts qa
    where qa.quiz_id = p_quiz_id and qa.student_id = auth.uid()
  ) then
    raise exception 'Kunci jawaban hanya dapat dilihat setelah Anda menyelesaikan kuis.';
  end if;

  select * into v_quiz
  from public.quizzes q
  where q.id = p_quiz_id;

  if not found then
    raise exception 'Kuis tidak ditemukan.';
  end if;

  -- Jika kuis memiliki tenggat waktu (due_at), pembahasan baru dibuka setelah tenggat berakhir
  if v_quiz.due_at is not null and now() <= v_quiz.due_at then
    raise exception 'Pembahasan dan kunci jawaban baru dapat dilihat setelah tenggat waktu kuis berakhir.';
  end if;

  return query
  select qq.id, qq.quiz_id, qq.question_text, qq.options, qq.correct_index, qq.order_index
  from public.quiz_questions qq
  where qq.quiz_id = p_quiz_id
  order by qq.order_index asc;
end;
$$;

revoke execute on function public.get_quiz_review_for_student(uuid) from public, anon;
grant execute on function public.get_quiz_review_for_student(uuid) to authenticated;

commit;
