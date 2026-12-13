create extension if not exists pgcrypto;

create table if not exists public.grade_levels (
  id text primary key,
  name text not null unique,
  sort_order integer not null unique
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  level_id text not null references public.grade_levels(id),
  subject text not null default 'Informatika',
  description text not null default '',
  teacher_id uuid references auth.users(id) on delete set null,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  role text not null default 'student' check (role in ('teacher','student')),
  status text not null default 'pending' check (status in ('pending','active','inactive')),
  class_id uuid references public.classes(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  chapter text not null default '',
  description text not null default '',
  file_path text,
  file_name text,
  file_size bigint,
  teacher_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.material_targets (
  material_id uuid not null references public.materials(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  primary key(material_id,class_id)
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  due_at timestamptz not null,
  maximum_score integer not null default 100 check(maximum_score between 1 and 100),
  status text not null default 'active' check(status in ('draft','active','closed','archived')),
  teacher_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.assignment_targets (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  primary key(assignment_id,class_id)
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  file_path text not null,
  file_name text not null,
  file_size bigint not null,
  note text not null default '',
  submitted_at timestamptz not null default now(),
  status text not null check(status in ('submitted','updated','late','graded')),
  score numeric,
  feedback text,
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(assignment_id,student_id)
);

create index if not exists idx_profiles_class on profiles(class_id);
create index if not exists idx_material_targets_class on material_targets(class_id);
create index if not exists idx_assignment_targets_class on assignment_targets(class_id);
create index if not exists idx_submissions_student on submissions(student_id);
create index if not exists idx_submissions_assignment on submissions(assignment_id);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end $$;
do $$ begin
  create trigger classes_touch before update on classes for each row execute function touch_updated_at();
exception when duplicate_object then null; end $$;
do $$ begin create trigger profiles_touch before update on profiles for each row execute function touch_updated_at(); exception when duplicate_object then null; end $$;
do $$ begin create trigger materials_touch before update on materials for each row execute function touch_updated_at(); exception when duplicate_object then null; end $$;
do $$ begin create trigger assignments_touch before update on assignments for each row execute function touch_updated_at(); exception when duplicate_object then null; end $$;
do $$ begin create trigger submissions_touch before update on submissions for each row execute function touch_updated_at(); exception when duplicate_object then null; end $$;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name,email,role,status,class_id)
  values(new.id,coalesce(new.raw_user_meta_data->>'full_name','Pengguna'),new.email,'student','pending',nullif(new.raw_user_meta_data->>'class_id','')::uuid);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.is_teacher() returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from profiles where id=auth.uid() and role='teacher' and status='active') $$;
create or replace function public.my_class_id() returns uuid language sql stable security definer set search_path=public as $$ select class_id from profiles where id=auth.uid() and status='active' $$;



insert into grade_levels(id,name,sort_order) values ('VII','VII',7),('VIII','VIII',8),('IX','IX',9),('X','X',10),('XI','XI',11),('XII','XII',12) on conflict do nothing;
insert into classes(name,code,level_id,description) values
('Informatika VII A','VII A','VII','Kelas Informatika VII A'),('Informatika VII B','VII B','VII','Kelas Informatika VII B'),
('Informatika VIII A','VIII A','VIII','Kelas Informatika VIII A'),('Informatika VIII B','VIII B','VIII','Kelas Informatika VIII B'),
('Informatika IX A','IX A','IX','Kelas Informatika IX A'),('Informatika IX B','IX B','IX','Kelas Informatika IX B'),
('Informatika X A','X A','X','Kelas Informatika X A'),('Informatika X B','X B','X','Kelas Informatika X B'),
('Informatika XI A','XI A','XI','Kelas Informatika XI A'),('Informatika XI B','XI B','XI','Kelas Informatika XI B'),
('Informatika XII A','XII A','XII','Kelas Informatika XII A'),('Informatika XII B','XII B','XII','Kelas Informatika XII B') on conflict(code) do nothing;

alter table grade_levels enable row level security; alter table classes enable row level security; alter table profiles enable row level security;
alter table materials enable row level security; alter table material_targets enable row level security; alter table assignments enable row level security;
alter table assignment_targets enable row level security; alter table submissions enable row level security;

create policy "levels readable" on grade_levels for select to anon,authenticated using(true);
create policy "active classes public readable" on classes for select to anon using(status='active');
create policy "classes authenticated readable" on classes for select to authenticated using(true);
create policy "teachers manage classes" on classes for all to authenticated using(public.is_teacher()) with check(public.is_teacher());
create policy "profile self or teacher read" on profiles for select to authenticated using(id=auth.uid() or public.is_teacher());
create policy "teachers update students" on profiles for update to authenticated using(is_teacher() and role='student') with check(is_teacher() and role='student');

create policy "materials visible" on materials for select to authenticated using(is_teacher() or exists(select 1 from material_targets mt where mt.material_id=materials.id and mt.class_id=public.my_class_id()));
create policy "teachers manage materials" on materials for all to authenticated using(public.is_teacher()) with check(is_teacher() and teacher_id=auth.uid());
create policy "material targets visible" on material_targets for select to authenticated using(is_teacher() or class_id=public.my_class_id());
create policy "teachers manage material targets" on material_targets for all to authenticated using(public.is_teacher()) with check(public.is_teacher());

create policy "assignments visible" on assignments for select to authenticated using(is_teacher() or exists(select 1 from assignment_targets at where at.assignment_id=assignments.id and at.class_id=public.my_class_id()));
create policy "teachers manage assignments" on assignments for all to authenticated using(public.is_teacher()) with check(is_teacher() and teacher_id=auth.uid());
create policy "assignment targets visible" on assignment_targets for select to authenticated using(is_teacher() or class_id=public.my_class_id());
create policy "teachers manage assignment targets" on assignment_targets for all to authenticated using(public.is_teacher()) with check(public.is_teacher());
create policy "submissions visible" on submissions for select to authenticated using(is_teacher() or student_id=auth.uid());

revoke insert,update,delete on submissions from authenticated;
grant select on submissions to authenticated;

create or replace function public.submit_assignment(p_assignment_id uuid,p_file_path text,p_file_name text,p_file_size bigint,p_note text default '') returns jsonb
language plpgsql security definer set search_path=public as $$
declare a assignments; old submissions; new_status text;
begin
 if auth.uid() is null then raise exception 'Silakan masuk.'; end if;
 select * into a from assignments where id=p_assignment_id and status='active';
 if not found then raise exception 'Tugas tidak aktif.'; end if;
 if not exists(select 1 from assignment_targets where assignment_id=a.id and class_id=public.my_class_id()) then raise exception 'Tugas bukan untuk kelas Anda.'; end if;
 if p_file_size>2097152 then raise exception 'Ukuran maksimal 2 MB.'; end if;
 select * into old from submissions where assignment_id=a.id and student_id=auth.uid();
 new_status=case when now()>a.due_at then 'late' when old.id is not null then 'updated' else 'submitted' end;
 insert into submissions(assignment_id,student_id,file_path,file_name,file_size,note,submitted_at,status,score,feedback,graded_at)
 values(a.id,auth.uid(),p_file_path,p_file_name,p_file_size,coalesce(p_note,''),now(),new_status,null,null,null)
 on conflict(assignment_id,student_id) do update set file_path=excluded.file_path,file_name=excluded.file_name,file_size=excluded.file_size,note=excluded.note,submitted_at=now(),status=new_status,score=null,feedback=null,graded_at=null;
 return jsonb_build_object('ok',true,'old_path',old.file_path);
end $$;
grant execute on function submit_assignment(uuid,text,text,bigint,text) to authenticated;

create or replace function public.grade_submission(p_submission_id uuid,p_score numeric,p_feedback text) returns void
language plpgsql security definer set search_path=public as $$
declare max_score integer;
begin
 if not is_teacher() then raise exception 'Akses ditolak.'; end if;
 select a.maximum_score into max_score from submissions s join assignments a on a.id=s.assignment_id where s.id=p_submission_id;
 if max_score is null then raise exception 'Pengumpulan tidak ditemukan.'; end if;
 if p_score<0 or p_score>max_score then raise exception 'Nilai harus 0 sampai %.',max_score; end if;
 update submissions set score=p_score,feedback=coalesce(p_feedback,''),status='graded',graded_at=now() where id=p_submission_id;
end $$;
grant execute on function grade_submission(uuid,numeric,text) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
('materials','materials',false,10485760,array['application/pdf']),
('submissions','submissions',false,2097152,null)
on conflict(id) do update set public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create policy "teacher upload materials" on storage.objects for insert to authenticated with check(bucket_id='materials' and public.is_teacher());
create policy "teacher update materials" on storage.objects for update to authenticated using(bucket_id='materials' and public.is_teacher()) with check(bucket_id='materials' and public.is_teacher());
create policy "teacher delete materials" on storage.objects for delete to authenticated using(bucket_id='materials' and public.is_teacher());
create policy "authorized read materials" on storage.objects for select to authenticated using(bucket_id='materials' and (is_teacher() or exists(select 1 from materials m join material_targets mt on mt.material_id=m.id where m.id=((storage.foldername(name))[1])::uuid and mt.class_id=public.my_class_id())));

create policy "student upload own submission" on storage.objects for insert to authenticated with check(bucket_id='submissions' and (storage.foldername(name))[2]=auth.uid()::text and exists(select 1 from assignment_targets at where at.assignment_id=((storage.foldername(name))[1])::uuid and at.class_id=public.my_class_id()));
create policy "submission read owner or teacher" on storage.objects for select to authenticated using(bucket_id='submissions' and (is_teacher() or (storage.foldername(name))[2]=auth.uid()::text));
create policy "submission delete owner or teacher" on storage.objects for delete to authenticated using(bucket_id='submissions' and (is_teacher() or (storage.foldername(name))[2]=auth.uid()::text));

