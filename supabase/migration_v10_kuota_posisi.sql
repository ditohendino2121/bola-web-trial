-- MIGRASI V10 — kuota posisi per jadwal. Aditif, aman di-run ulang.
-- Admin menentukan kuota GK / Belakang / Tengah / Depan saat membuat jadwal (reguler maupun liga).
-- Kolom kosong (jadwal lama) = bawaan: reguler GK 4, lainnya 8 (total 28); liga dibaca aplikasi sebagai 6/10/12/12 (40).
-- Kolom kuota tetap dipakai sebagai total (aplikasi mengisinya = jumlah keempat kuota posisi).
alter table public.schedules add column if not exists kuota_gk int;
alter table public.schedules add column if not exists kuota_belakang int;
alter table public.schedules add column if not exists kuota_tengah int;
alter table public.schedules add column if not exists kuota_depan int;
alter table public.schedules drop constraint if exists schedules_kuota_posisi_check;
alter table public.schedules add constraint schedules_kuota_posisi_check check (
  coalesce(kuota_gk, 0) >= 0 and coalesce(kuota_belakang, 0) >= 0 and coalesce(kuota_tengah, 0) >= 0 and coalesce(kuota_depan, 0) >= 0);

-- Jadwal liga lama yang masih kuota 28 -> 40 (6/10/12/12), supaya roster liga bisa diisi 40 orang.
update public.schedules set kuota = 40, kuota_gk = 6, kuota_belakang = 10, kuota_tengah = 12, kuota_depan = 12
  where coalesce(is_liga, false) and kuota_gk is null;

-- RSVP reguler: sama persis dengan versi v8, hanya kuota posisi yang dibaca dari jadwal.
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

  v_kuota := case when v_sch.status = 'sparing' then 14 else coalesce(v_sch.kuota, 28) end;
  select count(*) into v_isi from public.rsvps where schedule_id = p_schedule and status <> 'cancelled';
  if v_isi >= v_kuota then return jsonb_build_object('ok', false, 'msg', 'Kuota penuh'); end if;
  if now()::date >= v_sch.tanggal::date then return jsonb_build_object('ok', false, 'msg', 'Sudah lewat H-day — tidak bisa tarik list'); end if;

  -- Kuota posisi per jadwal (kolom kuota_*); kosong = bawaan lama (GK 4, lainnya 8). Sparing tetap 2/4/4/4.
  v_qpos := case when v_sch.status = 'sparing'
    then (case p_posisi when 'GK' then 2 else 4 end)
    else (case p_posisi
      when 'GK' then coalesce(v_sch.kuota_gk, 4)
      when 'Belakang' then coalesce(v_sch.kuota_belakang, 8)
      when 'Tengah' then coalesce(v_sch.kuota_tengah, 8)
      else coalesce(v_sch.kuota_depan, 8) end) end;
  select count(*) into v_isipos from public.rsvps
    where schedule_id = p_schedule and posisi = p_posisi and status <> 'cancelled';
  if v_isipos >= v_qpos then return jsonb_build_object('ok', false, 'msg', 'Slot ' || p_posisi || ' penuh'); end if;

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
    insert into public.rsvps (schedule_id, user_id, status, posisi, metode, pakai_gk)
      values (p_schedule, v_uid, 'confirmed_lunas', p_posisi, 'deposit', coalesce(v_pakai_gk, false)) returning id into v_rid;
    insert into public.txs (user_id, label, metode, status)
      values (v_uid, 'Main ' || v_sch.tanggal || ' ' || p_posisi || ' (potong 1 kredit)', 'potong_deposit', 'success');
  elsif p_metode = 'utang' then
    insert into public.rsvps (schedule_id, user_id, status, posisi, metode)
      values (p_schedule, v_uid, 'confirmed_utang', p_posisi, 'utang') returning id into v_rid;
    insert into public.txs (user_id, label, rupiah, metode, status)
      values (v_uid, 'Main ' || v_sch.tanggal || ' ' || p_posisi || ' (utang 25K)', 25000, 'utang', 'success');
  else
    insert into public.rsvps (schedule_id, user_id, status, posisi, metode)
      values (p_schedule, v_uid, 'confirmed_langsung', p_posisi, 'langsung') returning id into v_rid;
    insert into public.txs (user_id, label, metode, status)
      values (v_uid, 'Main ' || v_sch.tanggal || ' ' || p_posisi || ' (bayar cash di tempat)', 'langsung', 'success');
  end if;
  return jsonb_build_object('ok', true, 'rsvp_id', v_rid);
end;
$$;

NOTIFY pgrst, 'reload schema';
