-- 1. Buat user guru@sekolah.id di Authentication > Users terlebih dahulu.
-- 2. Jalankan SQL berikut.
update public.profiles
set role='teacher',status='active',full_name='Nuzul Maruf',class_id=null
where email='guru@sekolah.id';
select id,full_name,email,role,status from profiles where email='guru@sekolah.id';

