// Util tanpa dependensi: CSV, tanggal Indonesia, template broadcast WA, acak tim.
// Isi sama persis dengan versi lama (lib/export.ts) — dipakai juga untuk CSV/WA yang
// sengaja TIDAK ikut aturan copy baru (lihat bagian 7 redesign.md).

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers, ...rows].map((r) => r.map(esc).join(";")).join("\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function today() { return new Date().toISOString().slice(0, 10); }

const ARK_MAPS_URL = "https://maps.app.goo.gl/DZ5LbXXY4qubp1Pm7";
const HARI_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN_ID = ["", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

export function tanggalID(iso: string) {
  const d = new Date((iso || "") + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return `${HARI_ID[d.getDay()]}, ${d.getDate()} ${BULAN_ID[d.getMonth() + 1]} ${d.getFullYear()}`;
}
export function namaBulanID(key: string) {
  const [y, m] = (key || "").split("-");
  return `${BULAN_ID[parseInt(m)] || ""} ${y || ""}`.trim();
}

export function jamTitik(jam: string) { return (jam || "").replace(/:/g, "."); }

/** Blok tim tamu (eksternal) untuk template WA; kosong kalau tidak ada. */
function blokTimTamu(list?: { nama: string; pemain: string[] }[]) {
  const tim = (list || []).filter((t) => t.nama || t.pemain.length);
  if (!tim.length) return "";
  return "\n\n🆚 *Tim tamu*\n" + tim.map((t) =>
    `\n🛡️ *${t.nama || "Tim tamu"}*${t.pemain.length ? ` (${t.pemain.length} orang)` : ""}\n` +
    (t.pemain.length ? t.pemain.map((p, i) => `${i + 1}. ${p}`).join("\n") : "_(nama pemain belum diisi)_")).join("\n");
}

/** Template broadcast WA — format Bismillah (slot dinamis, MAPS ARK/Google). Teks tetap sama dengan versi lama. */
export function buildWAList(
  schedule: { tanggal: string; jam: string; lokasi: string; status?: string; judul?: string | null; tim_tamu?: { nama: string; pemain: string[] }[] },
  slotCount: (posisi: string) => number,
  namesOf: (posisi: string) => string[],
) {
  const isArk = /ark/i.test(schedule.lokasi || "");
  const mapsUrl = isArk ? ARK_MAPS_URL : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(schedule.lokasi || "")}`;
  const mapsLine = schedule.lokasi ? mapsUrl : "-";

  const blokGK = (() => {
    const names = namesOf("GK");
    const n = Math.max(slotCount("GK"), names.length); // nama yang sudah list selalu tampil walau melebihi kuota
    let t = "";
    for (let i = 0; i < n; i++) t += `${i + 1}. ${names[i] || ""}\n`;
    return t.trimEnd();
  })();

  const blokPlayer = (() => {
    let t = "";
    (["Belakang", "Tengah", "Depan"] as const).forEach((p) => {
      const names = namesOf(p);
      const n = Math.max(slotCount(p), names.length);
      t += `${p}\n`;
      for (let i = 0; i < n; i++) t += `${i + 1}. ${names[i] || ""}\n`;
    });
    return t.trimEnd();
  })();

  return `_Bismillah.._\n\n📣 *MUBA FC*\n_Present:_\n⚽ *${(schedule.judul || "").trim() || "FUN MINI SOCCER"}*\n🗓️ *${tanggalID(schedule.tanggal)}*\n⏰ *${jamTitik(schedule.jam)}*\n🏟️ *${schedule.lokasi}*\n📍 ${mapsLine}\n\n🏷️ HTM:\n👤 *25K*/Player\n(Join Member *90K* jatah main 4x)\n🥅 *15K*/Goal Keeper\n(Join Member *50k* jatah main 4x)\n\n⚠️ *NB*\n- Demi ketertiban & kenyamanan bersama mohon dapat mendaftar/join via Web Resmi *MUBA FC* serta melakukan pembayaran via Web\n\n*[Terlampir]*\n🌐 https://muba-fc.vercel.app/\n\n📌 *Update list skuad MUBA FC yang sudah join via WEB:*\n\n🥅 *Goal Keeper*\n${blokGK}\n\n👤 *Player*\n${blokPlayer}${blokTimTamu(schedule.tim_tamu)}\n\n*(Ayo daftar slot terbatas!)*\n\n📔 MAIN & MATCH RULES ‼️\n- Bermain Sportif\n- Menutup Aurat (Legging/Celana 3/4, Celana Training)\n- TIDAK MEROKOK / VAPE 🚭\n- Datang ONTIME\n- Pakai Jersey MUBA FC atau kaos warna hitam\n\nSemoga Allah Ta'ala Mudahkan\nJazakumullahu Khairan Barakallahu Fiikum\n\n🖋️ *Official MUBA FC*`;
}

/** Acak peserta jadi 4 tim seimbang per posisi (dipakai di Roster jadwal reguler, bukan Liga — Liga assign manual). */
export function acakTim(peserta: { nama: string; posisi: string }[]): Record<string, { nama: string; posisi: string }[]> {
  const groups: Record<string, { nama: string; posisi: string }[]> = { GK: [], Belakang: [], Tengah: [], Depan: [] };
  peserta.forEach((p) => (groups[p.posisi] || groups["Depan"]).push(p));
  Object.values(groups).forEach((g) => {
    for (let i = g.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [g[i], g[j]] = [g[j], g[i]];
    }
  });
  const tim: Record<string, { nama: string; posisi: string }[]> = { A: [], B: [], C: [], D: [] };
  const keys = ["A", "B", "C", "D"];
  Object.values(groups).forEach((g) => g.forEach((p, i) => tim[keys[i % 4]].push(p)));
  return tim;
}

/** Template broadcast WA untuk jadwal liga: list yang sudah konfirmasi, dikelompokkan per tim liga. */
export function buildWAListLiga(
  schedule: { tanggal: string; jam: string; lokasi: string; judul?: string | null; tim_tamu?: { nama: string; pemain: string[] }[] },
  judulEdisi: string,
  tim: { nama: string; anggota: number; pemain: { nama: string; posisi: string }[] }[],
  tanpaTim: { nama: string; posisi: string }[],
  opsi?: { menu?: string; kata?: string; judulBawaan?: string; blokLainJudul?: string },
) {
  const isArk = /ark/i.test(schedule.lokasi || "");
  const mapsLine = isArk ? `\n📍 ${ARK_MAPS_URL}` : "";
  const total = tim.reduce((n, t) => n + t.pemain.length, 0) + tanpaTim.length;
  const blok = (list: { nama: string; posisi: string }[]) =>
    list.length ? list.map((p, i) => `${i + 1}. ${p.nama} (${p.posisi})`).join("\n") : "_(belum ada)_";
  const blokTim = tim.map((t) => `🛡️ *${t.nama}* (${t.pemain.length}/${t.anggota})\n${blok(t.pemain)}`).join("\n\n");
  const blokLain = tanpaTim.length ? `\n\n👤 *${opsi?.blokLainJudul || "Belum masuk tim"}*\n${blok(tanpaTim)}` : "";
  return `_Bismillah.._\n\n📣 *MUBA FC*\n_Present:_\n🏆 *${(schedule.judul || "").trim() || opsi?.judulBawaan || "KIM x DnA HEALTH LEAGUE"}*${judulEdisi ? ` (${judulEdisi})` : ""}\n🗓️ *${tanggalID(schedule.tanggal)}*\n⏰ *${jamTitik(schedule.jam)}*${mapsLine}\n\n⚠️ *NB*\n- Konfirmasi kehadiran & pembayaran via Web Resmi *MUBA FC* (menu ${opsi?.menu || "Jadwal liga"})\n🌐 https://muba-fc.vercel.app/\n\n📌 *Update list skuad ${opsi?.kata || "liga"} yang sudah konfirmasi (${total} orang):*\n\n${blokTim}${blokLain}${blokTimTamu(schedule.tim_tamu)}\n\n📔 MAIN & MATCH RULES ‼️\n- Bermain Sportif\n- Menutup Aurat (Legging/Celana 3/4, Celana Training)\n- TIDAK MEROKOK / VAPE 🚭\n- Datang ONTIME\n\nSemoga Allah Ta'ala Mudahkan\nJazakumullahu Khairan Barakallahu Fiikum\n\n🖋️ *Official MUBA FC*`;
}
