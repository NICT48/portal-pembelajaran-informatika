-- FITUR STATUS SELESAI MEMBACA MATERI
-- Jalankan satu kali melalui Supabase SQL Editor.

begin;

create table if not exists public.material_reading_progress (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  current_page integer not null default 1 check (current_page >= 1),
  total_pages integer check (total_pages is null or total_pages >= 1),
  progress_percent numeric(5,2) not null default 0 check (progress_percent between 0 and 100),
  status text not null default 'not_started' check (status in ('not_started','reading','completed')),
  started_at timestamptz,
  last_read_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(material_id, student_id)
);

create index if not exists idx_reading_progress_student
  on public.material_reading_progress(student_id);
create index if not exists idx_reading_progress_material
  on public.material_reading_progress(material_id);
create index if not exists idx_reading_progress_status
  on public.material_reading_progress(status);

alter table public.material_reading_progress enable row level security;

-- Santri hanya dapat membaca progresnya sendiri. Guru dapat membaca semua progres.
drop policy if exists "reading progress visible" on public.material_reading_progress;
create policy "reading progress visible"
on public.material_reading_progress for select to authenticated
using (student_id = auth.uid() or public.is_teacher());

-- Penulisan langsung diblokir. Semua perubahan harus melalui RPC aman.
revoke insert, update, delete on public.material_reading_progress from authenticated;
grant select on public.material_reading_progress to authenticated;

create or replace function public.update_material_reading_progress(
  p_material_id uuid,
  p_current_page integer,
  p_total_pages integer,
  p_force_complete boolean default false
) returns public.material_reading_progress
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.profiles;
  v_percent numeric(5,2);
  v_status text;
  v_result public.material_reading_progress;
begin
  select * into v_user
  from public.profiles
  where id = auth.uid() and role = 'student' and status = 'active';

  if not found then
    raise exception 'Hanya Santri aktif yang dapat menyimpan progres membaca.';
  end if;

  if not exists (
    select 1
    from public.material_targets mt
    where mt.material_id = p_material_id
      and mt.class_id = v_user.class_id
  ) then
    raise exception 'Materi tidak tersedia untuk kelas Anda.';
  end if;

  if p_total_pages is null or p_total_pages < 1 then
    raise exception 'Jumlah halaman PDF tidak valid.';
  end if;

  if p_current_page < 1 or p_current_page > p_total_pages then
    raise exception 'Nomor halaman tidak valid.';
  end if;

  v_percent := round((p_current_page::numeric / p_total_pages::numeric) * 100, 2);

  -- Selesai otomatis ketika halaman terakhir sudah dibuka.
  -- Tombol Selesai juga boleh dipakai, tetapi hanya jika sudah mencapai >= 90%.
  if p_current_page = p_total_pages or (p_force_complete and v_percent >= 90) then
    v_status := 'completed';
    v_percent := 100;
  elsif p_current_page > 1 then
    v_status := 'reading';
  else
    v_status := 'not_started';
  end if;

  insert into public.material_reading_progress (
    material_id, student_id, current_page, total_pages,
    progress_percent, status, started_at, last_read_at, completed_at
  ) values (
    p_material_id, auth.uid(), p_current_page, p_total_pages,
    v_percent, v_status,
    case when p_current_page >= 1 then now() else null end,
    now(),
    case when v_status = 'completed' then now() else null end
  )
  on conflict (material_id, student_id) do update set
    current_page = greatest(material_reading_progress.current_page, excluded.current_page),
    total_pages = excluded.total_pages,
    progress_percent = greatest(material_reading_progress.progress_percent, excluded.progress_percent),
    status = case
      when material_reading_progress.status = 'completed' then 'completed'
      else excluded.status
    end,
    started_at = coalesce(material_reading_progress.started_at, excluded.started_at),
    last_read_at = now(),
    completed_at = case
      when material_reading_progress.completed_at is not null then material_reading_progress.completed_at
      when excluded.status = 'completed' then now()
      else null
    end,
    updated_at = now()
  returning * into v_result;

  return v_result;
end;
$$;

grant execute on function public.update_material_reading_progress(uuid, integer, integer, boolean)
to authenticated;

-- Ringkasan progres yang dapat dipakai Guru.
create or replace view public.material_reading_summary as
select
  m.id as material_id,
  m.title,
  mt.class_id,
  c.name as class_name,
  count(p.id) filter (where p.status = 'completed') as completed_students,
  count(p.id) filter (where p.status = 'reading') as reading_students,
  count(distinct pr.id) filter (where pr.role = 'student' and pr.status = 'active') as target_students
from public.materials m
join public.material_targets mt on mt.material_id = m.id
join public.classes c on c.id = mt.class_id
left join public.profiles pr on pr.class_id = mt.class_id
left join public.material_reading_progress p
  on p.material_id = m.id and p.student_id = pr.id
where public.is_teacher()
group by m.id, m.title, mt.class_id, c.name;

grant select on public.material_reading_summary to authenticated;

commit;

