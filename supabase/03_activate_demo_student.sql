-- Jalankan setelah akun santri@sekolah.id dibuat melalui halaman Daftar.
update public.profiles p
set status='active',class_id=c.id,full_name='Ahmad Fadli'
from public.classes c
where p.email='santri@sekolah.id' and c.code='XI A';
select full_name,email,role,status,class_id from profiles where email='santri@sekolah.id';

