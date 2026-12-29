-- MIGRASI V15 — event angkatan 3 Jan 2027 berganti nama jadi "MUBA Generation Cup" dan formatnya sistem gugur:
--   Semifinal 1 (06.00), Semifinal 2 (06.30), Perebutan Juara 3 (07.00), Final (07.30); tiap laga 2 babak × 12 menit.
--   Pasangan semifinal diundi lewat WA lalu diisi admin di halaman /turnamen/sla. Tim juara 3 & final terisi otomatis.
--   Seri → adu penalti (dicatat admin). Tim, pemain, dan logo tidak berubah. Hanya berjalan kalau belum ada gol tercatat.
update public.turnamen
set nama = 'MUBA Generation Cup',
    jam = '06.00-08.00',
    data = jsonb_set(jsonb_set(jsonb_set(data, '{format}', '"cup"'),
             '{info}', '"Sistem gugur · 2 babak × 12 menit · seri langsung adu penalti"'),
             '{laga}', '[
               {"id": "SF1", "no": 1, "babak": "Semifinal 1", "jam": "06.00-06.26", "home": "", "away": "", "selesai": false, "gol": []},
               {"id": "SF2", "no": 2, "babak": "Semifinal 2", "jam": "06.30-06.56", "home": "", "away": "", "selesai": false, "gol": []},
               {"id": "J3", "no": 3, "babak": "Perebutan Juara 3", "jam": "07.00-07.26", "home": "", "away": "", "dari": {"home": "SF1:kalah", "away": "SF2:kalah"}, "selesai": false, "gol": []},
               {"id": "F", "no": 4, "babak": "Final", "jam": "07.30-07.56", "home": "", "away": "", "dari": {"home": "SF1:menang", "away": "SF2:menang"}, "selesai": false, "gol": []}
             ]'::jsonb),
    updated_at = now()
where id = 'sla'
  and not exists (select 1 from jsonb_array_elements(data->'laga') l where jsonb_array_length(coalesce(l->'gol', '[]'::jsonb)) > 0);

select id, nama, jam, data->>'format' as format, jsonb_array_length(data->'laga') as jumlah_laga from public.turnamen where id = 'sla';
