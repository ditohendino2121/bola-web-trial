-- MIGRASI V17 — MUBA Generation Cup kembali ke format liga (permintaan pengguna 29 Des 2026):
--   4 tim semua ketemu semua = 6 laga, menang 3 / seri 1 / kalah 0, tanpa semifinal/final/adu penalti.
--   Tiap laga 1 babak 17 menit, jeda 3 menit, satu laga mulai tiap 20 menit, 06.00–07.57.
--   Klasemen: poin, selisih gol, gol memasukkan. Tim, pemain, logo tidak berubah. Hanya berjalan kalau belum ada gol tercatat.
update public.turnamen
set jam = '06.00-08.00',
    data = jsonb_set(jsonb_set(jsonb_set(data - 'format', '{info}', '"Liga · 1 babak 17 menit"'),
             '{aturan}', '{"menang": 3, "seri": 1, "kalah": 0}'),
             '{laga}', '[
               {"id": "L1", "no": 1, "babak": "Laga 1", "jam": "06.00-06.17", "home": "40+", "away": "35-39", "selesai": false, "gol": []},
               {"id": "L2", "no": 2, "babak": "Laga 2", "jam": "06.20-06.37", "home": "30-34", "away": "U30", "selesai": false, "gol": []},
               {"id": "L3", "no": 3, "babak": "Laga 3", "jam": "06.40-06.57", "home": "40+", "away": "30-34", "selesai": false, "gol": []},
               {"id": "L4", "no": 4, "babak": "Laga 4", "jam": "07.00-07.17", "home": "35-39", "away": "U30", "selesai": false, "gol": []},
               {"id": "L5", "no": 5, "babak": "Laga 5", "jam": "07.20-07.37", "home": "40+", "away": "U30", "selesai": false, "gol": []},
               {"id": "L6", "no": 6, "babak": "Laga 6", "jam": "07.40-07.57", "home": "35-39", "away": "30-34", "selesai": false, "gol": []}
             ]'::jsonb),
    updated_at = now()
where id = 'sla'
  and not exists (select 1 from jsonb_array_elements(data->'laga') l where jsonb_array_length(coalesce(l->'gol', '[]'::jsonb)) > 0);

select id, nama, jam, coalesce(data->>'format', 'liga') as format, jsonb_array_length(data->'laga') as jumlah_laga from public.turnamen where id = 'sla';
