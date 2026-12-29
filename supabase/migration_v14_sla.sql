-- MIGRASI V14 — Sparing Lintas Angkatan (SLA) + hapus Five Team League. Aman di-run ulang.
-- 1) Tahun lahir pemain: diisi sekali oleh pemain (saat list SLA), setelah itu hanya admin yang bisa mengubah.
alter table public.profiles add column if not exists tahun_lahir int;
alter table public.profiles drop constraint if exists profiles_tahun_lahir_check;
alter table public.profiles add constraint profiles_tahun_lahir_check check (tahun_lahir is null or tahun_lahir between 1930 and 2025);
create or replace function public.tg_kunci_tahun_lahir() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.tahun_lahir is not null and new.tahun_lahir is distinct from old.tahun_lahir and not public.is_admin() then
    raise exception 'Tahun lahir sudah diisi. Hubungi admin untuk mengubah.';
  end if;
  return new;
end;
$$;
drop trigger if exists kunci_tahun_lahir on public.profiles;
create trigger kunci_tahun_lahir before update on public.profiles for each row execute function public.tg_kunci_tahun_lahir();

-- 2) Mode jadwal (sla = tim per angkatan) dan angkatan tiap pendaftaran.
alter table public.schedules add column if not exists mode text;
alter table public.schedules drop constraint if exists schedules_mode_check;
alter table public.schedules add constraint schedules_mode_check check (mode is null or mode in ('sla'));
alter table public.rsvps add column if not exists kelompok text;

-- 3) RSVP: sama dengan v12, ditambah cabang SLA (kuota per angkatan: 1 GK + 6 pemain) dan kolom kelompok.
create or replace function public.rpc_rsvp(p_schedule uuid, p_posisi text, p_metode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_prof record;
  v_sch record;
  v_kuota int;
  v_qpos int;
  v_isi int;
  v_isipos int;
  v_w record;
  v_rid uuid;
  v_pakai_gk boolean := false;
  v_umur int;
  v_kel text;
  v_isikel int;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'msg', 'Belum login'); end if;
  select * into v_prof from public.profiles where id = v_uid;
  if v_prof.status <> 'approved' then return jsonb_build_object('ok', false, 'msg', 'Akun belum di-approve admin'); end if;
  select * into v_sch from public.schedules where id = p_schedule;
  if coalesce(v_sch.is_liga, false) then return jsonb_build_object('ok', false, 'msg', 'Jadwal liga: konfirmasi lewat menu Jadwal liga'); end if;
  if v_sch.status in ('tutup','full_booked') then return jsonb_build_object('ok', false, 'msg', 'Jadwal tutup/full booked'); end if;
  if exists (select 1 from public.rsvps where schedule_id = p_schedule and user_id = v_uid and status <> 'cancelled')
    then return jsonb_build_object('ok', false, 'msg', 'Sudah isi list jadwal ini'); end if;
  if exists (select 1 from public.rsvps where user_id = v_uid and status in ('confirmed_utang','wajib_bayar','confirmed_langsung'))
    then return jsonb_build_object('ok', false, 'msg', 'Masih ada pembayaran belum beres — lunasi dulu'); end if;

  -- Jadwal dengan isian kuota posisi: pakai isian (juga saat sparing). Jadwal lama tanpa isian: aturan lama.
  v_kuota := case when v_sch.kuota_gk is null and v_sch.status = 'sparing' then 14 else coalesce(v_sch.kuota, 28) end;
  select count(*) into v_isi from public.rsvps where schedule_id = p_schedule and status <> 'cancelled';
  if v_isi >= v_kuota then return jsonb_build_object('ok', false, 'msg', 'Kuota penuh'); end if;
  if now()::date >= v_sch.tanggal::date then return jsonb_build_object('ok', false, 'msg', 'Sudah lewat H-day — tidak bisa tarik list'); end if;

  if v_sch.mode = 'sla' then
    -- SLA: tim per angkatan dari tahun lahir (umur = tahun jadwal - tahun lahir); tiap tim 1 GK + 6 pemain.
    if v_prof.tahun_lahir is null then return jsonb_build_object('ok', false, 'msg', 'Isi tahun lahir dulu'); end if;
    v_umur := extract(year from v_sch.tanggal::date)::int - v_prof.tahun_lahir;
    v_kel := case when v_umur >= 40 then '40+' when v_umur >= 35 then '35-39' when v_umur >= 30 then '30-34' else 'U30' end;
    select count(*) into v_isikel from public.rsvps
      where schedule_id = p_schedule and kelompok = v_kel and status <> 'cancelled'
        and (case when p_posisi = 'GK' then posisi = 'GK' else posisi <> 'GK' end);
    if v_isikel >= (case when p_posisi = 'GK' then 1 else 6 end) then
      return jsonb_build_object('ok', false, 'msg', 'Slot ' || (case when p_posisi = 'GK' then 'GK' else 'pemain' end) || ' angkatan ' || v_kel || ' penuh');
    end if;
  else
  -- Kuota posisi per jadwal (kolom kuota_*); kosong = bawaan lama (GK 4, lainnya 8). Sparing tetap 2/4/4/4.
  v_qpos := case when v_sch.kuota_gk is null and v_sch.status = 'sparing'
    then (case p_posisi when 'GK' then 2 else 4 end)
    else (case p_posisi
      when 'GK' then coalesce(v_sch.kuota_gk, 4)
      when 'Belakang' then coalesce(v_sch.kuota_belakang, 8)
      when 'Tengah' then coalesce(v_sch.kuota_tengah, 8)
      else coalesce(v_sch.kuota_depan, 8) end) end;
  select count(*) into v_isipos from public.rsvps
    where schedule_id = p_schedule and posisi = p_posisi and status <> 'cancelled';
  if v_isipos >= v_qpos then return jsonb_build_object('ok', false, 'msg', 'Slot ' || p_posisi || ' penuh'); end if;
  end if;

  if p_metode = 'deposit' then
    select * into v_w from public.wallets where user_id = v_uid for update;
    if p_posisi = 'GK' then
      if coalesce(v_w.paket_gk,0) > 0 then
        update public.wallets set paket_gk = paket_gk - 1 where user_id = v_uid; v_pakai_gk := true;
      elsif coalesce(v_w.reguler_gk,0) > 0 then
        update public.wallets set reguler_gk = reguler_gk - 1 where user_id = v_uid; v_pakai_gk := true;
      elsif coalesce(v_w.paket,0) > 0 then
        update public.wallets set paket = paket - 1 where user_id = v_uid;
      elsif coalesce(v_w.reguler,0) > 0 then
        update public.wallets set reguler = reguler - 1 where user_id = v_uid;
      else return jsonb_build_object('ok', false, 'msg', 'Kredit habis'); end if;
    else
      if coalesce(v_w.paket,0) > 0 then update public.wallets set paket = paket - 1 where user_id = v_uid;
      elsif coalesce(v_w.reguler,0) > 0 then update public.wallets set reguler = reguler - 1 where user_id = v_uid;
      else return jsonb_build_object('ok', false, 'msg', 'Kredit habis'); end if;
    end if;
    insert into public.rsvps (schedule_id, user_id, status, posisi, metode, pakai_gk, kelompok)
      values (p_schedule, v_uid, 'confirmed_lunas', p_posisi, 'deposit', coalesce(v_pakai_gk, false), v_kel) returning id into v_rid;
    insert into public.txs (user_id, label, metode, status)
      values (v_uid, 'Main ' || v_sch.tanggal || ' ' || p_posisi || ' (potong 1 kredit)', 'potong_deposit', 'success');
  elsif p_metode = 'utang' then
    insert into public.rsvps (schedule_id, user_id, status, posisi, metode, kelompok)
      values (p_schedule, v_uid, 'confirmed_utang', p_posisi, 'utang', v_kel) returning id into v_rid;
    insert into public.txs (user_id, label, rupiah, metode, status)
      values (v_uid, 'Main ' || v_sch.tanggal || ' ' || p_posisi || ' (utang 25K)', 25000, 'utang', 'success');
  else
    insert into public.rsvps (schedule_id, user_id, status, posisi, metode, kelompok)
      values (p_schedule, v_uid, 'confirmed_langsung', p_posisi, 'langsung', v_kel) returning id into v_rid;
    insert into public.txs (user_id, label, metode, status)
      values (v_uid, 'Main ' || v_sch.tanggal || ' ' || p_posisi || ' (bayar cash di tempat)', 'langsung', 'success');
  end if;
  return jsonb_build_object('ok', true, 'rsvp_id', v_rid);
end;
$$;

-- 4) Turnamen: Five Team League selesai dan dihapus (permintaan pengguna); halaman skor SLA 3 Jan 2027 (4 tim, 6 laga).
delete from public.turnamen where id = 'five-team-league';
insert into public.turnamen (id, nama, tanggal, jam, lokasi, data) values (
  'sla', 'Sparing Lintas Angkatan', '2027-01-03', null, null, '{"tim": [{"kode": "40+", "nama": "Angkatan 40+", "logo": "/sla/40.svg", "warna": "#000000", "pemain": [], "gk": []}, {"kode": "35-39", "nama": "Angkatan 35-39", "logo": "/sla/35-39.svg", "warna": "#7A570B", "pemain": [], "gk": []}, {"kode": "30-34", "nama": "Angkatan 30-34", "logo": "/sla/30-34.svg", "warna": "#D6A230", "pemain": [], "gk": []}, {"kode": "U30", "nama": "Angkatan U30", "logo": "/sla/u30.svg", "warna": "#4F4B43", "pemain": [], "gk": []}], "laga": [{"id": "L1", "no": 1, "home": "40+", "away": "35-39", "selesai": false, "gol": []}, {"id": "L2", "no": 2, "home": "30-34", "away": "U30", "selesai": false, "gol": []}, {"id": "L3", "no": 3, "home": "40+", "away": "30-34", "selesai": false, "gol": []}, {"id": "L4", "no": 4, "home": "35-39", "away": "U30", "selesai": false, "gol": []}, {"id": "L5", "no": 5, "home": "40+", "away": "U30", "selesai": false, "gol": []}, {"id": "L6", "no": 6, "home": "35-39", "away": "30-34", "selesai": false, "gol": []}], "aturan": {"menang": 3, "seri": 1, "kalah": 0}}'::jsonb
) on conflict (id) do nothing;

NOTIFY pgrst, 'reload schema';
