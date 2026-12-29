-- MIGRASI V19 — MUBA Generation League: umur dihitung dari BULAN + tahun lahir, pada hari event.
--   umur = tahun event − tahun lahir, dikurangi 1 kalau bulan lahir sesudah bulan event (bulan sama = sudah ulang tahun).
-- 1) Kolom profiles.bulan_lahir (1–12). Sama seperti tahun lahir: diisi sekali oleh pemain, setelah itu hanya admin.
-- 2) rpc_rsvp: pemain (bukan kiper) wajib punya bulan & tahun lahir. Selain itu sama dengan v18.
-- Tidak mengubah data yang ada; pemain yang sudah di list tetap di timnya.
alter table public.profiles add column if not exists bulan_lahir int;
alter table public.profiles drop constraint if exists profiles_bulan_lahir_check;
alter table public.profiles add constraint profiles_bulan_lahir_check check (bulan_lahir is null or bulan_lahir between 1 and 12);
create or replace function public.tg_kunci_tahun_lahir() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and (
       (old.tahun_lahir is not null and new.tahun_lahir is distinct from old.tahun_lahir)
    or (old.bulan_lahir is not null and new.bulan_lahir is distinct from old.bulan_lahir)) then
    raise exception 'Bulan/tahun lahir sudah diisi. Hubungi admin untuk mengubah.';
  end if;
  return new;
end;
$$;

create or replace function public.rpc_rsvp(p_schedule uuid, p_posisi text, p_metode text, p_kelompok text default null)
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
    -- Generation League: pemain masuk tim angkatan dari umur pada hari event (bulan + tahun lahir);
    -- kiper bebas memilih tim (p_kelompok) karena jumlah kiper terbatas. Tiap tim 1 GK + 2 Belakang + 2 Tengah + 2 Depan.
    if p_posisi = 'GK' then
      if p_kelompok is null or p_kelompok not in ('40+','35-39','30-34','U30') then
        return jsonb_build_object('ok', false, 'msg', 'Kiper: pilih tim dulu'); end if;
      v_kel := p_kelompok;
    else
      if v_prof.tahun_lahir is null or v_prof.bulan_lahir is null then
        return jsonb_build_object('ok', false, 'msg', 'Isi bulan & tahun lahir dulu'); end if;
      -- Umur pada hari event: belum ulang tahun kalau bulan lahir sesudah bulan event (bulan yang sama dianggap sudah).
      v_umur := extract(year from v_sch.tanggal::date)::int - v_prof.tahun_lahir
        - (case when v_prof.bulan_lahir > extract(month from v_sch.tanggal::date)::int then 1 else 0 end);
      v_kel := case when v_umur >= 40 then '40+' when v_umur >= 35 then '35-39' when v_umur >= 30 then '30-34' else 'U30' end;
    end if;
    -- Slot per tim per posisi: GK 1, Belakang 2, Tengah 2, Depan 2.
    select count(*) into v_isikel from public.rsvps
      where schedule_id = p_schedule and kelompok = v_kel and status <> 'cancelled' and posisi = p_posisi;
    if v_isikel >= (case when p_posisi = 'GK' then 1 else 2 end) then
      return jsonb_build_object('ok', false, 'msg', 'Slot ' || p_posisi || ' tim ' || v_kel || ' penuh');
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

NOTIFY pgrst, 'reload schema';
