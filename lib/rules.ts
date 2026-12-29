// Aturan bisnis murni (tanpa I/O): harga, kuota, klasemen, kredit, refund, kas.
// Tidak ada perubahan nilai dari versi lama — hanya dipindah dari lib/store.ts.
import type { DB, Schedule, PosisiMain, Wallet, Match, PlayerStat } from "./data";

/** Admin = role admin atau superadmin. Super admin tambahan: bisa ganti password akun lain. */
export function isAdmin(u?: { role?: string } | null) { return u?.role === "admin" || u?.role === "superadmin"; }
export function isSuperAdmin(u?: { role?: string } | null) { return u?.role === "superadmin"; }

export function walletOf(db: DB, userId: string): Wallet {
  return db.wallets[userId] || { paket: 0, reguler: 0, paket_gk: 0, reguler_gk: 0 };
}
export function totalKredit(w: Wallet) { return (w.paket || 0) + (w.reguler || 0) + (w.paket_gk || 0) + (w.reguler_gk || 0); }
export function kreditGK(w: Wallet) { return (w.paket_gk || 0) + (w.reguler_gk || 0); }

/** Harga main per posisi: GK 15rb, lainnya 25rb. Paket: GK 50rb/4x, pemain 90rb/4x. */
export const HARGA = {
  sekali: { GK: 15000, pemain: 25000 },
  paket4: { GK: 50000, pemain: 90000 },
};
export function hargaSekali(posisi: string) { return posisi === "GK" ? HARGA.sekali.GK : HARGA.sekali.pemain; }
export function rupiah(n: number) { return "Rp" + (n || 0).toLocaleString("id-ID"); }
/** Nominal tunggakan 1 RSVP berdasarkan posisi */
export function nominalTunggakan(r: { posisi?: string }) { return hargaSekali(r.posisi || ""); }
export function totalTunggakanRp(db: DB, userId: string) {
  return tunggakanOf(db, userId).reduce((a, r) => a + nominalTunggakan(r), 0);
}

export function tunggakanOf(db: DB, userId: string) {
  return db.rsvps.filter((r) => r.userId === userId && (r.status === "confirmed_utang" || r.status === "wajib_bayar"));
}
export function hasUtang(db: DB, userId: string) { return tunggakanOf(db, userId).length > 0; }

/** Bayar-di-tempat yang belum dikonfirmasi lunas oleh admin */
export function langsungBelumLunas(db: DB, userId: string) {
  return db.rsvps.filter((r) => r.userId === userId && r.status === "confirmed_langsung");
}
/** Kunci RSVP baru: ada tunggakan ATAU ada bayar-di-tempat belum lunas */
export function dikunciRSVP(db: DB, userId: string) {
  return hasUtang(db, userId) || langsungBelumLunas(db, userId).length > 0;
}

export function kickoff(s: Schedule): Date {
  const m = (s.jam || "").match(/(\d{1,2}):(\d{2})/);
  const d = new Date(s.tanggal + "T00:00:00");
  if (m) d.setHours(parseInt(m[1]), parseInt(m[2]), 0, 0);
  return d;
}
/** Batas tarik list jadwal reguler: H-2 (tidak berubah dari versi lama). */
export function batasBatal(s: Schedule): Date {
  const k = kickoff(s); k.setDate(k.getDate() - 2); return k;
}
export function lewatH2(s: Schedule): boolean { return new Date() > batasBatal(s); }
export function fmtBatas(s: Schedule): string {
  const b = batasBatal(s);
  return b.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
/** Batas tarik list jadwal LIGA: boleh s.d. H-1, ditutup pas hari-H (beda dari jadwal reguler). */
export function lewatHariHLiga(s: Schedule): boolean {
  const todayISO = new Date().toISOString().slice(0, 10);
  return todayISO >= s.tanggal;
}

/** Status laga: belum mulai (belum ada skor), berlangsung (ada skor, belum ditutup admin), selesai. */
export type StatusLaga = "belum" | "live" | "selesai";
export function statusLaga(m: Match): StatusLaga {
  if (m.selesai) return "selesai";
  return m.sh !== null || m.sa !== null ? "live" : "belum";
}

/** Pemenang laga yang SUDAH SELESAI: skor lebih besar, atau pemenang adu penalti kalau imbang. */
export function pemenangLaga(m: Match): { menang: string; kalah: string; penalti: boolean } | null {
  if (!m.selesai || m.sh === null || m.sa === null) return null;
  if (m.sh > m.sa) return { menang: m.home, kalah: m.away, penalti: false };
  if (m.sa > m.sh) return { menang: m.away, kalah: m.home, penalti: false };
  if (m.penalti_pemenang === m.home) return { menang: m.home, kalah: m.away, penalti: true };
  if (m.penalti_pemenang === m.away) return { menang: m.away, kalah: m.home, penalti: true };
  return null; // imbang tapi adu penalti belum diisi
}

/** Poin fair play (makin kecil makin baik): kuning 1, 2x kuning di 1 laga 3, merah langsung 4. */
export const FAIRPLAY_POIN: Record<string, number> = { tidak: 0, kuning: 1, kuning2: 3, merah: 4 };

/**
 * Klasemen ala J-League: menang 3, menang adu penalti 2, kalah adu penalti 1, kalah 0 (tidak ada seri).
 * Urutan: poin, selisih gol, gol dimasukkan (produktivitas), fair play (kartu lebih sedikit di atas).
 */
export function klasemen(matches: Match[], playerStats: PlayerStat[] = []) {
  const t: Record<string, { M: number; W: number; WP: number; LP: number; L: number; GM: number; GA: number; P: number; FP: number }> = {};
  TEAM_CODES.forEach((k) => (t[k] = { M: 0, W: 0, WP: 0, LP: 0, L: 0, GM: 0, GA: 0, P: 0, FP: 0 }));
  matches.forEach((m) => {
    const hasil = pemenangLaga(m);
    if (!hasil) return;
    t[m.home].M++; t[m.away].M++;
    t[m.home].GM += m.sh!; t[m.home].GA += m.sa!;
    t[m.away].GM += m.sa!; t[m.away].GA += m.sh!;
    if (hasil.penalti) { t[hasil.menang].WP++; t[hasil.menang].P += 2; t[hasil.kalah].LP++; t[hasil.kalah].P += 1; }
    else { t[hasil.menang].W++; t[hasil.menang].P += 3; t[hasil.kalah].L++; }
  });
  const ids = new Set(matches.filter((m) => m.selesai).map((m) => m.id));
  playerStats.forEach((ps) => {
    if (!ids.has(ps.match_id) || !t[ps.team]) return;
    t[ps.team].FP += FAIRPLAY_POIN[ps.kartu] || 0;
  });
  return Object.entries(t)
    .map(([tim, s]) => ({ tim, ...s, GD: s.GM - s.GA }))
    .sort((a, b) => b.P - a.P || b.GD - a.GD || b.GM - a.GM || a.FP - b.FP);
}

/** 5 hasil terakhir tiap tim (W/L, adu penalti dihitung sesuai pemenangnya), urut tanggal+jam. */
export function formGuide(matches: Match[], tim: string): ("W" | "D" | "L")[] {
  const ms = matches
    .filter((m) => (m.home === tim || m.away === tim) && pemenangLaga(m))
    .slice()
    .sort((a, b) => `${a.tanggal || ""}${a.jam || ""}`.localeCompare(`${b.tanggal || ""}${b.jam || ""}`));
  return ms.slice(-5).map((m) => (pemenangLaga(m)!.menang === tim ? "W" : "L"));
}

/**
 * Sisa skorsing tiap pemain (jumlah laga tim yang masih harus absen), dihitung dari laga yang sudah berskor:
 * - 2 kartu kuning dari 2 laga berbeda -> skors 1 laga (akumulasi direset setelahnya)
 * - 2 kartu kuning di 1 laga (kuning2) -> skors 1 laga
 * - merah langsung -> skors 2 laga
 * Skorsing berkurang 1 tiap tim pemain itu main, terlepas pemainnya tercatat main atau tidak.
 */
export function hitungSkorsing(matches: Match[], playerStats: PlayerStat[], teams: Record<string, { userId: string }[]>): Record<string, number> {
  const sisa: Record<string, number> = {};
  const akumulasi: Record<string, number> = {};
  for (const team of TEAM_CODES) {
    const squad = new Set((teams[team] || []).map((m) => m.userId));
    const played = matches
      .filter((m) => (m.home === team || m.away === team) && m.selesai)
      .slice()
      .sort((a, b) => `${a.tanggal || ""}${a.jam || ""}`.localeCompare(`${b.tanggal || ""}${b.jam || ""}`));
    for (const m of played) {
      squad.forEach((uid) => { if ((sisa[uid] || 0) > 0) sisa[uid] -= 1; });
      playerStats.filter((p) => p.match_id === m.id && squad.has(p.user_id)).forEach((ps) => {
        const uid = ps.user_id;
        if (ps.kartu === "kuning") {
          akumulasi[uid] = (akumulasi[uid] || 0) + 1;
          if (akumulasi[uid] >= 2) { sisa[uid] = Math.max(sisa[uid] || 0, 1); akumulasi[uid] = 0; }
        } else if (ps.kartu === "kuning2") {
          sisa[uid] = Math.max(sisa[uid] || 0, 1); akumulasi[uid] = 0;
        } else if (ps.kartu === "merah") {
          sisa[uid] = Math.max(sisa[uid] || 0, 2); akumulasi[uid] = 0;
        }
      });
    }
  }
  return sisa;
}

/**
 * Poin penghargaan pemain, mengacu pola fantasy football (gol pemain belakang paling mahal karena paling
 * jarang, clean sheet paling berharga untuk kiper & bek). Kartu memakai angka yang sama dengan fair play.
 * Kiper tidak dapat poin gol, assist kiper +1, tiap gol kebobolan saat jaga gawang -1.
 * Pemain depan tidak dapat poin clean sheet.
 */
export const POIN_PEMAIN = {
  hadir: 2,          // tiap laga yang dihadiri
  hadirPenuh: 5,     // bonus kalau hadir di semua laga tim
  menang: 2,         // tim menang di laga yang dihadiri
  menangPenalti: 1,  // tim menang lewat adu penalti
  gol: { GK: 0, Belakang: 6, Tengah: 5, Depan: 4 } as Record<string, number>,
  assist: { GK: 1, Belakang: 3, Tengah: 3, Depan: 3 } as Record<string, number>,
  cleanSheet: { GK: 5, Belakang: 4, Tengah: 2, Depan: 0 } as Record<string, number>,
  kebobolanGK: -1,   // tiap gol kebobolan saat jaga gawang (dari catatan kebobolan kiper itu)
};
/** Syarat masuk peringkat penghargaan (Overall). */
export const MIN_LAGA_PENGHARGAAN = 4;
/** Bonus hadir penuh untuk kiper terbaik: rata-rata kebobolan dikurangi angka ini. */
export const KIPER_BONUS_PENUH = 0.5;

export interface RekapPemain {
  userId: string; team: string;
  posisi: string;            // kategori penghargaan: posisi yang paling sering dimainkan
  posisiTerdaftar: string;   // posisi di daftar tim
  main: number; lagaTim: number; penuh: boolean; menang: number; menangPk: number;
  gol: number; assist: number; cs: number; kartu: number; poin: number;
  mainGk: number; kebobolan: number; csGk: number; // hanya laga saat jaga gawang
}

/**
 * Rekap tiap pemain di tim dari laga yang sudah selesai (matches = cakupan: overall atau satu edisi).
 * Posisi diambil per laga (admin bisa mengganti, mis. kiper dimainkan sebagai bek), jadi poin gol/assist/
 * clean sheet tiap laga mengikuti posisi di laga itu. Kategori penghargaan = posisi paling sering dimainkan
 * (seri -> posisi terdaftar).
 * Clean sheet: kiper, bek, dan tengah = timnya tidak kebobolan di laga itu.
 * Hadir penuh = hadir di semua laga selesai timnya (minimal 1 laga), apa pun posisinya.
 */
export function rekapPemain(matches: Match[], playerStats: PlayerStat[], teams: Record<string, { userId: string; posisi: string }[]>): RekapPemain[] {
  const selesai = matches.filter((m) => m.selesai && m.sh !== null && m.sa !== null);
  const byId = new Map(selesai.map((m) => [m.id, m]));
  const P = POIN_PEMAIN;
  return TEAM_CODES.flatMap((team) => (teams[team] || []).map((mem) => {
    const lagaTim = selesai.filter((m) => m.home === team || m.away === team).length;
    const rows = playerStats.filter((p) => p.user_id === mem.userId && p.hadir && byId.has(p.match_id));
    let gol = 0, assist = 0, cs = 0, kartu = 0, menang = 0, menangPk = 0, poin = 0;
    let mainGk = 0, kebobolan = 0, csGk = 0;
    const jumlahPosisi: Record<string, number> = {};
    rows.forEach((p) => {
      const m = byId.get(p.match_id)!;
      const pos = p.posisi || mem.posisi;
      jumlahPosisi[pos] = (jumlahPosisi[pos] || 0) + 1;
      gol += p.gol || 0; assist += p.assist || 0; kartu += FAIRPLAY_POIN[p.kartu] || 0;
      poin += P.hadir + (p.gol || 0) * (P.gol[pos] || 0) + (p.assist || 0) * (P.assist[pos] || 0) - (FAIRPLAY_POIN[p.kartu] || 0);
      const hasil = pemenangLaga(m);
      if (hasil?.menang === team) { if (hasil.penalti) { menangPk++; poin += P.menangPenalti; } else { menang++; poin += P.menang; } }
      const bersih = (p.team === m.home ? m.sa : m.sh) === 0;
      if (bersih && P.cleanSheet[pos]) { cs++; poin += P.cleanSheet[pos]; }
      if (pos === "GK") { mainGk++; kebobolan += p.kebobolan || 0; poin += (p.kebobolan || 0) * P.kebobolanGK; if (bersih) csGk++; }
    });
    const main = rows.length;
    const penuh = lagaTim > 0 && main >= lagaTim;
    if (penuh) poin += P.hadirPenuh;
    const terbanyak = Math.max(0, ...Object.values(jumlahPosisi));
    const posisi = !main || jumlahPosisi[mem.posisi] === terbanyak ? mem.posisi
      : POSISI_MAIN.find((k) => jumlahPosisi[k] === terbanyak) || mem.posisi;
    return { userId: mem.userId, team, posisi, posisiTerdaftar: mem.posisi, main, lagaTim, penuh, menang, menangPk, gol, assist, cs, kartu, poin, mainGk, kebobolan, csGk };
  }));
}

/** Urut penghargaan: poin, lalu gol+assist, lalu laga dihadiri, lalu kartu paling sedikit. */
export function urutPoin(a: RekapPemain, b: RekapPemain) {
  return b.poin - a.poin || (b.gol + b.assist) - (a.gol + a.assist) || b.main - a.main || a.kartu - b.kartu;
}

export const TEAM_CODES = ["A", "B", "C", "D"] as const;
export const TEAM_DISPLAY: Record<string, string> = {
  A: "Ampicilin FC",
  B: "Gentamycin FC",
  C: "Ibuprofen FC",
  D: "Paracetamol FC",
};
export const TEAM_SHORT: Record<string, string> = { A: "AMC", B: "GEN", C: "IBU", D: "PCM" };
export const TEAM_COLOR: Record<string, string> = { A: "#D6A230", B: "#0EA5E9", C: "#F59E0B", D: "#7C3AED" };
export const TEAM_INK: Record<string, string> = { A: "#000000", B: "#000000", C: "#000000", D: "#FFFFFF" };
export function teamNama(kode: string) { return TEAM_DISPLAY[kode] || kode; }

// Kuota total pool (6 GK, 10 Belakang, 12 Tengah, 12 Depan = 40). Informasional saja — admin
// bebas menentukan komposisi tiap tim (lihat app/liga), tidak ada penguncian otomatis per posisi.
export const QUOTA_POSISI: Record<string, number> = { GK: 6, Belakang: 10, Tengah: 12, Depan: 12 };
export const QUOTA_MAIN: Record<PosisiMain, number> = { GK: 4, Belakang: 8, Tengah: 8, Depan: 8 };
export const QUOTA_SPARING: Record<PosisiMain, number> = { GK: 2, Belakang: 4, Tengah: 4, Depan: 4 };
export const POSISI_MAIN: PosisiMain[] = ["GK", "Belakang", "Tengah", "Depan"];
const POSISI_ORDER: Record<string, number> = { GK: 0, Belakang: 1, Tengah: 2, Depan: 3 };
/** Urutkan daftar pemain GK -> Belakang -> Tengah -> Depan. Dipakai untuk daftar roster/penilaian,
    BUKAN untuk Top Skor atau Player Stats (itu tetap urut gol/avg). */
export function urutkanPosisi<T extends { posisi: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (POSISI_ORDER[a.posisi] ?? 99) - (POSISI_ORDER[b.posisi] ?? 99));
}

export function isSparing(s: Schedule) { return s.status === "sparing"; }
/** Kuota bawaan saat membuat jadwal: reguler 4/8/8/8 (28), liga 6/10/12/12 (40). */
export function kuotaBawaan(isLiga: boolean): Record<PosisiMain, number> {
  return isLiga ? { GK: QUOTA_POSISI.GK, Belakang: QUOTA_POSISI.Belakang, Tengah: QUOTA_POSISI.Tengah, Depan: QUOTA_POSISI.Depan } : { ...QUOTA_MAIN };
}
const KOLOM_KUOTA: Record<PosisiMain, "kuota_gk" | "kuota_belakang" | "kuota_tengah" | "kuota_depan"> =
  { GK: "kuota_gk", Belakang: "kuota_belakang", Tengah: "kuota_tengah", Depan: "kuota_depan" };
/** Kolom database untuk kuota posisi (dipakai saat insert/update jadwal). Kolom kuota = total. */
export function kolomKuota(k: Record<PosisiMain, number>) {
  return { kuota: POSISI_MAIN.reduce((n, p) => n + (k[p] || 0), 0), kuota_gk: k.GK, kuota_belakang: k.Belakang, kuota_tengah: k.Tengah, kuota_depan: k.Depan };
}
/** Kuota sparing bawaan (dipakai saat status diubah ke sparing): GK 2, lainnya 4 = 14. */
export const KUOTA_SPARING_BAWAAN: Record<PosisiMain, number> = { GK: 2, Belakang: 4, Tengah: 4, Depan: 4 };
/** Kuota posisi jadwal: isian admin per jadwal (berlaku juga saat sparing).
 *  Jadwal lama tanpa isian = bawaan lama: sparing 2/4/4/4, reguler 4/8/8/8, liga 6/10/12/12. */
export function quotaPosisi(s: Schedule, p: PosisiMain) {
  if (isSLA(s)) return p === "GK" ? SLA_GK * KELOMPOK_SLA.length : SLA_PEMAIN * KELOMPOK_SLA.length; // batas sebenarnya per kelompok
  const isian = s[KOLOM_KUOTA[p]];
  if (isian !== null && isian !== undefined) return isian;
  if (isSparing(s)) return QUOTA_SPARING[p];
  return kuotaBawaan(!!s.is_liga)[p];
}
export function kuotaAktif(s: Schedule) {
  if (isSLA(s)) return (SLA_GK + SLA_PEMAIN) * KELOMPOK_SLA.length;
  return POSISI_MAIN.reduce((n, p) => n + quotaPosisi(s, p), 0);
}

// ---- Sparing Lintas Angkatan (SLA): 4 tim per kelompok umur, tiap tim 1 GK + 6 pemain ----
export const SLA_GK = 1;
export const SLA_PEMAIN = 6;
/** Generation League: posisi hanya "GK" atau "Pemain" (6 pemain per tim, posisi lapangan bebas). */
export const SLA_POSISI = ["GK", "Pemain"] as const;
export const KELOMPOK_SLA = [
  { kode: "40+", nama: "Angkatan 40+", min: 40, max: 200 },
  { kode: "35-39", nama: "Angkatan 35-39", min: 35, max: 39 },
  { kode: "30-34", nama: "Angkatan 30-34", min: 30, max: 34 },
  { kode: "U30", nama: "Angkatan U30", min: 0, max: 29 },
] as const;
export function isSLA(s: Schedule | null | undefined) { return s?.mode === "sla"; }
export const NAMA_BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
/** Umur pada tanggal jadwal dari bulan + tahun lahir (sama dengan perhitungan di database, migrasi v19):
 *  tahun jadwal − tahun lahir, dikurangi 1 kalau bulan lahir sesudah bulan jadwal (bulan yang sama dianggap sudah ulang tahun).
 *  Tanpa bulan lahir: hanya tahun (dipakai untuk tampilan admin saja). */
export function umurPada(tahunLahir: number | null | undefined, bulanLahir: number | null | undefined, tanggalISO: string) {
  if (!tahunLahir) return null;
  let umur = Number(tanggalISO.slice(0, 4)) - tahunLahir;
  if (bulanLahir && bulanLahir > Number(tanggalISO.slice(5, 7))) umur -= 1;
  return umur;
}
export function kelompokUmur(tahunLahir: number | null | undefined, tanggalISO: string, bulanLahir?: number | null) {
  const umur = umurPada(tahunLahir, bulanLahir, tanggalISO);
  if (umur === null) return null;
  return KELOMPOK_SLA.find((k) => umur >= k.min && umur <= k.max) || null;
}
export function namaKelompok(kode: string | null | undefined) { return KELOMPOK_SLA.find((k) => k.kode === kode)?.nama || "Tanpa angkatan"; }
/** Isi satu kelompok di jadwal SLA: jumlah GK, pemain (non-GK), dan per posisi. */
export function isiKelompok(rsvps: { kelompok?: string | null; posisi?: string; status?: string }[], kode: string) {
  const r = rsvps.filter((x) => x.kelompok === kode && x.status !== "cancelled");
  const pos: Record<string, number> = { GK: 0, Belakang: 0, Tengah: 0, Depan: 0 };
  r.forEach((x) => { const p = x.posisi || "Depan"; pos[p] = (pos[p] || 0) + 1; });
  return { gk: pos.GK, pemain: r.length - pos.GK, pos };
}
/** Sisa slot di satu tim SLA: GK 1; selain GK ("Pemain", juga posisi lama Belakang/Tengah/Depan) 6 bersama. */
export function sisaSlotSLA(isi: { gk: number; pemain: number }, posisi: string) {
  return posisi === "GK" ? SLA_GK - isi.gk : SLA_PEMAIN - isi.pemain;
}

export function countPosisi(db: DB, scheduleId: string, posisi: PosisiMain) {
  return db.rsvps.filter((r) => r.scheduleId === scheduleId && (r as any).posisi === posisi && r.status !== "cancelled").length;
}
export function listAktif(db: DB, scheduleId: string) {
  return db.rsvps.filter((r) => r.scheduleId === scheduleId && r.status !== "cancelled");
}

export const STATUS_LABEL: Record<string, string> = {
  buka: "Buka",
  tutup: "Tutup",
  full_booked: "Full booked",
  sparing: "Sparing (14)",
};

/** Arus kas bersih semua bulan SEBELUM monthKey (carry-forward saldo awal) */
export function netSebelumBulan(db: DB, monthKey: string) {
  let net = 0;
  db.txs.forEach((t) => { if (t.status === "success" && (t.tanggal || "").slice(0, 7) < monthKey) net += t.rupiah || 0; });
  (db.incomes || []).forEach((e: any) => { if ((e.tanggal || "").slice(0, 7) < monthKey) net += e.nominal || 0; });
  (db.expenses || []).forEach((e: any) => { if ((e.tanggal || "").slice(0, 7) < monthKey) net -= e.nominal || 0; });
  return net;
}
export function saldoAwalBulan(db: DB, monthKey: string) {
  return (db.settings?.kasAwal || 0) + netSebelumBulan(db, monthKey);
}

/** Wallet refund — tarif per kredit */
export const TARIF_KREDIT = { paket: 22500, reguler: 25000, paket_gk: 12500, reguler_gk: 15000 } as const;
export function nominalWallet(w: Wallet) {
  return (w.paket || 0) * TARIF_KREDIT.paket + (w.reguler || 0) * TARIF_KREDIT.reguler + (w.paket_gk || 0) * TARIF_KREDIT.paket_gk + (w.reguler_gk || 0) * TARIF_KREDIT.reguler_gk;
}
/** Total kredit bantuan gratis (metode bantuan_privat) yg pernah diberi ke user */
export function totalBantuanGranted(db: DB, userId: string) {
  return db.txs.filter((t) => t.userId === userId && t.metode === "bantuan_privat" && t.status === "success").reduce((a, t) => a + (t.kreditReguler || 0) + (t.kreditPaket || 0), 0);
}
/** Total kredit yg pernah masuk (top-up klaim approve + manual cash + koreksi minus), TANPA bantuan gratis */
export function totalMasuk(db: DB, userId: string): { p: number; r: number; pgk: number; rgk: number; bantuan: number; total: number; nominal: number } {
  let p = 0, r = 0, pgk = 0, rgk = 0, bantuan = 0;
  db.txs.filter((t) => t.userId === userId && t.status === "success").forEach((t) => {
    if (t.metode === "bantuan_privat") { bantuan += (t.kreditReguler || 0) + (t.kreditPaket || 0); return; }
    if (t.metode === "koreksi_minus") {
      const m = (t.label || "").match(/kredit\s+(paket_gk|reguler_gk|paket|reguler)/i);
      const kind = (m?.[1] || "").toLowerCase();
      if (kind === "paket") p -= 1; else if (kind === "reguler") r -= 1; else if (kind === "paket_gk") pgk -= 1; else if (kind === "reguler_gk") rgk -= 1;
      return;
    }
    const kp = t.kreditPaket || 0, kr = t.kreditReguler || 0;
    if (!kp && !kr) return;
    if (t.isGk) { pgk += kp; rgk += kr; } else { p += kp; r += kr; }
  });
  p = Math.max(0, p); r = Math.max(0, r); pgk = Math.max(0, pgk); rgk = Math.max(0, rgk);
  const total = p + r + pgk + rgk;
  const nominal = p * TARIF_KREDIT.paket + r * TARIF_KREDIT.reguler + pgk * TARIF_KREDIT.paket_gk + rgk * TARIF_KREDIT.reguler_gk;
  return { p, r, pgk, rgk, bantuan, total, nominal };
}
/** Sisa refundable setelah mengecualikan bantuan (asumsi konservatif: bantuan di R dulu) */
export function refundableWallet(db: DB, userId: string): { sisa: Wallet; refundable: Wallet; bantuanSisa: number; nominal: number } {
  const w = walletOf(db, userId);
  const bantuanTotal = totalBantuanGranted(db, userId);
  const bantuanSisa = Math.min(w.reguler || 0, bantuanTotal);
  const refundable: Wallet = { paket: w.paket || 0, reguler: Math.max(0, (w.reguler || 0) - bantuanSisa), paket_gk: w.paket_gk || 0, reguler_gk: w.reguler_gk || 0 };
  const nominal = nominalWallet(refundable);
  return { sisa: w, refundable, bantuanSisa, nominal };
}
