-- MIGRASI V13 — turnamen terpisah dari liga (mis. Five Team League 27 Des 2026). Aditif, aman di-run ulang.
-- Satu baris per turnamen; tim, pemain (nama bebas, tanpa akun), laga, dan gol disimpan di kolom data (jsonb):
--   data = { tim: [{kode, nama, logo, warna, pemain: [nama], gk: [nama]}],
--            laga: [{id, no, home, away, selesai, gol: [{tim, pemain}]}],
--            aturan: {menang, seri, kalah} }
-- Skor laga dihitung dari daftar gol. Semua orang boleh melihat (termasuk tanpa login); hanya admin yang boleh mengubah.
create table if not exists public.turnamen (
  id text primary key,
  nama text not null,
  tanggal date,
  jam text,
  lokasi text,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.turnamen enable row level security;
drop policy if exists p_turnamen_select on public.turnamen;
create policy p_turnamen_select on public.turnamen for select to anon, authenticated using (true);
drop policy if exists p_turnamen_admin on public.turnamen;
create policy p_turnamen_admin on public.turnamen for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.turnamen to anon, authenticated;
grant insert, update, delete on public.turnamen to authenticated;

insert into public.turnamen (id, nama, tanggal, jam, lokasi, data) values (
  'five-team-league', 'Five Team League', '2026-12-27', '06.00-09.00', 'Ark Sport',
  '{"tim": [{"kode": "ME", "nama": "MB Elite", "logo": "/ftl/me.svg", "warna": "#D6A230", "pemain": ["Irfan / Abdurrohman", "Muhammad Ade Mulyawan", "Fauzi", "Adib Purwanto", "Ilman Sakhi Setyawan", "Danu Setyawan", "Dito"], "gk": ["Irfan / Abdurrohman"]}, {"kode": "MU", "nama": "MB Ultra", "logo": "/ftl/mu.svg", "warna": "#1E4FD8", "pemain": ["Irfan / Abdurrohman", "Tunjung GP", "Fathur Rahman", "Rangga", "Hijrah", "Wahyu Abu Umar", "Ramdana"], "gk": ["Irfan / Abdurrohman"]}, {"kode": "MP", "nama": "MB Prime", "logo": "/ftl/mp.svg", "warna": "#B3202A", "pemain": ["Irfan / Abdurrohman", "Arfath Brilliant", "Muhamad Risky Fadillah", "Mister El", "Dimas Tri Handoyo", "Mario", "Aji Sanjaya Lukintara"], "gk": ["Irfan / Abdurrohman"]}, {"kode": "QL", "nama": "QL FC", "logo": "/ftl/ql.svg", "warna": "#138A4C", "pemain": ["Habib", "Satrio", "Afrizal", "Najwan", "Yori", "Faisal", "Andre", "Amin", "Huzaifah", "Yusuf"], "gk": ["Habib"]}, {"kode": "KL", "nama": "Kembang Larangan", "logo": "/ftl/kl.svg", "warna": "#E0417F", "pemain": ["Iboy", "Rio KL", "Bagas", "Danang", "Okto", "Munir", "Yoga"], "gk": ["Iboy"]}], "laga": [{"id": "L1", "no": 1, "home": "ME", "away": "MU", "selesai": false, "gol": []}, {"id": "L2", "no": 2, "home": "MP", "away": "QL", "selesai": false, "gol": []}, {"id": "L3", "no": 3, "home": "ME", "away": "KL", "selesai": false, "gol": []}, {"id": "L4", "no": 4, "home": "MU", "away": "MP", "selesai": false, "gol": []}, {"id": "L5", "no": 5, "home": "QL", "away": "KL", "selesai": false, "gol": []}, {"id": "L6", "no": 6, "home": "ME", "away": "MP", "selesai": false, "gol": []}, {"id": "L7", "no": 7, "home": "MU", "away": "QL", "selesai": false, "gol": []}, {"id": "L8", "no": 8, "home": "MP", "away": "KL", "selesai": false, "gol": []}, {"id": "L9", "no": 9, "home": "ME", "away": "QL", "selesai": false, "gol": []}, {"id": "L10", "no": 10, "home": "MU", "away": "KL", "selesai": false, "gol": []}], "aturan": {"menang": 3, "seri": 1, "kalah": 0}}'::jsonb
) on conflict (id) do nothing;

NOTIFY pgrst, 'reload schema';
