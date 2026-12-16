# SMART EDU CLASS — Exam Portal

Repository ini khusus portal ujian. Tidak mengubah repository aplikasi utama.

## Isi paket
- `index.html`, `style.css`, `app.js`: tampilan portal dan login dasar.
- `config.js`: konfigurasi URL + anon key Supabase (public key).
- `supabase/functions/exam-student`: endpoint awal login peserta.
- GitHub Actions untuk GitHub Pages dan deploy Edge Function.

## Langkah pemasangan
1. Unggah seluruh isi ZIP ini ke root repository `Smart-EduClass-exam-project` (bukan folder ZIP).
2. Di `config.js`, isi `SUPABASE_URL` dan `SUPABASE_ANON_KEY` dari Supabase Project Settings → API.
3. Di GitHub repository → Settings → Pages, pilih **GitHub Actions** sebagai Build and deployment source.
4. Tambahkan Repository Secrets:
   - `SUPABASE_ACCESS_TOKEN`: token personal dari Supabase Dashboard → Account → Access Tokens.
   - `SUPABASE_PROJECT_REF`: Project Reference dari Supabase Project Settings → General.
5. Di Supabase Dashboard → Edge Functions → Secrets, tambahkan:
   - `EXAM_PORTAL_TICKET_SECRET`: string acak rahasia minimal 32 karakter.
   - `SUPABASE_SERVICE_ROLE_KEY`: service role key dari Project Settings → API. Simpan hanya di Edge Function secrets, jangan di GitHub file atau `config.js`.
6. Push/commit file. Workflow akan menerbitkan website dan deploy function.

## Status
Ini adalah starter integrasi, belum versi produksi penuh. Login pengelola membaca `exam_portal_managers`. Login siswa memanggil Edge Function. Modul CRUD soal/ujian, timer, penyimpanan jawaban, penilaian esai, dan rilis hasil perlu diselesaikan serta diuji terhadap skema tabel aktual sebelum dipakai ujian sungguhan.

## Keamanan
Jangan pernah membagikan `service_role key`, password, atau token rahasia melalui chat atau commit ke GitHub. Jangan gunakan data siswa sungguhan saat uji awal.
