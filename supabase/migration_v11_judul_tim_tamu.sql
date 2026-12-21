-- MIGRASI V11 — judul game dan tim tamu per jadwal. Aditif, aman di-run ulang.
-- judul: judul di template Salin ke WA (menggantikan "FUN MINI SOCCER"), mis. "EDISI FORFEO QL VS MUBA".
--        Kosong = judul bawaan (reguler: FUN MINI SOCCER, liga: KIM x DnA HEALTH LEAGUE).
-- tim_tamu: tim eksternal (mis. lawan sparing) yang diisi admin, tanpa kuota dan tanpa akun:
--        [{"nama": "QL FC", "pemain": ["Andi", "Budi"]}, ...]. Hanya untuk ditampilkan dan Salin ke WA.
alter table public.schedules add column if not exists judul text;
alter table public.schedules add column if not exists tim_tamu jsonb not null default '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
