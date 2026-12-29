"use client";
import { useMemo, useState } from "react";
import type { DB } from "../lib/data";
import { updateRow } from "../lib/data";
import { isSLA, kelompokUmur, umurPada, NAMA_BULAN, isiKelompok, sisaSlotSLA } from "../lib/rules";
import { today } from "../lib/util";

// Admin: lihat dan ubah bulan + tahun lahir pemain (dipakai MUBA Generation League untuk menentukan tim angkatan).
// Pemain hanya bisa mengisi sekali; setelah itu hanya admin yang bisa mengubah (dijaga trigger kunci_tahun_lahir).
// Kalau pemain sudah ada di list jadwal Generation League yang akan datang, timnya ikut dipindah (kecuali kiper,
// yang bebas memilih tim). Kalau posisi di tim baru sudah penuh, perubahan dibatalkan.

export default function TahunLahirAdmin({ db, reload }: { db: DB; reload: () => any }) {
  const [cari, setCari] = useState("");
  const [hanyaKosong, setHanyaKosong] = useState(false);
  const [edit, setEdit] = useState<{ id: string; nilai: string; bulan: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Jadwal Generation League terdekat yang belum lewat: umur dihitung dari tahun jadwal ini.
  const jadwal = useMemo(() => db.schedules.filter((s) => isSLA(s) && s.tanggal >= today()).sort((a, b) => a.tanggal.localeCompare(b.tanggal))[0], [db]);
  const tahunAcuan = jadwal ? Number(jadwal.tanggal.slice(0, 4)) : new Date().getFullYear();
  const tanggalAcuan = jadwal?.tanggal || `${tahunAcuan}-01-01`;
  const list = jadwal ? db.rsvps.filter((r) => r.scheduleId === jadwal.id && r.status !== "cancelled") : [];

  const baris = db.users
    .filter((u) => u.status === "approved")
    .filter((u) => !cari.trim() || u.nama.toLowerCase().includes(cari.trim().toLowerCase()))
    .filter((u) => !hanyaKosong || !u.tahun_lahir || !u.bulan_lahir)
    .sort((a, b) => a.nama.localeCompare(b.nama));
  const nTerisi = db.users.filter((u) => u.status === "approved" && u.tahun_lahir && u.bulan_lahir).length;
  const nSemua = db.users.filter((u) => u.status === "approved").length;

  const simpan = async () => {
    if (!edit) return;
    const u = db.users.find((x) => x.id === edit.id);
    if (!u) return;
    const th = Number(edit.nilai);
    if (!Number.isInteger(th) || th < 1930 || th > 2025) return alert("Tahun lahir tidak valid. Contoh: 1990");
    const bl = Number(edit.bulan);
    if (!Number.isInteger(bl) || bl < 1 || bl > 12) return alert("Pilih bulan lahir.");
    const kelBaru = kelompokUmur(th, tanggalAcuan, bl);
    const r = list.find((x) => x.userId === u.id);
    // Pemain (bukan kiper) yang sudah ada di list: cek slot posisinya di tim baru.
    let pindah: string | null = null;
    if (r && r.posisi !== "GK" && kelBaru && r.kelompok !== kelBaru.kode) {
      const lain = list.filter((x) => x.id !== r.id);
      if (sisaSlotSLA(isiKelompok(lain as any, kelBaru.kode), r.posisi) <= 0)
        return alert(`${u.nama} sudah ada di list sebagai ${r.posisi}, tapi slot ${r.posisi} di ${kelBaru.nama} sudah penuh. Kosongkan dulu satu slot atau ganti posisinya.`);
      pindah = kelBaru.kode;
    }
    const pesan = `Ubah lahir ${u.nama} jadi ${NAMA_BULAN[bl - 1]} ${th}, umur ${umurPada(th, bl, tanggalAcuan)}${kelBaru ? ` (${kelBaru.nama})` : ""}?${pindah ? `\nDi list ${jadwal!.tanggal} ia dipindah ke tim ${pindah}.` : ""}`;
    if (!confirm(pesan)) return;
    setBusy(true);
    try {
      await updateRow("profiles", u.id, { tahun_lahir: th, bulan_lahir: bl });
      if (pindah && r) await updateRow("rsvps", r.id, { kelompok: pindah });
      setEdit(null);
      await reload();
    } catch (e: any) { alert("Gagal menyimpan: " + (e?.message || e)); }
    setBusy(false);
  };

  return (
    <div className="panel">
      <h3>Bulan & tahun lahir pemain</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        <small>Umur dihitung pada {jadwal ? `hari jadwal Generation League ${jadwal.tanggal}` : `tahun ${tahunAcuan}`} dari bulan & tahun lahir. Terisi {nTerisi} dari {nSemua} pemain. Pemain hanya bisa mengisi sekali, admin bisa mengubah di sini.</small>
      </p>
      <div className="row" style={{ gap: 10, marginBottom: 10, alignItems: "center" }}>
        <input placeholder="Cari nama…" value={cari} onChange={(e) => setCari(e.target.value)} style={{ flex: 1, minWidth: 160 }} aria-label="Cari nama pemain" />
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={hanyaKosong} onChange={(e) => setHanyaKosong(e.target.checked)} /> <small>Hanya yang belum isi</small></label>
      </div>
      <div className="tablewrap"><table className="table compact">
        <thead><tr><th>Nama</th><th>Bulan</th><th className="n">Tahun</th><th className="n">Umur</th><th>Tim</th><th>Di list</th><th></th></tr></thead>
        <tbody>{baris.map((u) => {
          const k = u.bulan_lahir ? kelompokUmur(u.tahun_lahir, tanggalAcuan, u.bulan_lahir) : null;
          const umur = u.bulan_lahir ? umurPada(u.tahun_lahir, u.bulan_lahir, tanggalAcuan) : null;
          const r = list.find((x) => x.userId === u.id);
          const sedang = edit?.id === u.id;
          return (
            <tr key={u.id}>
              <td><b>{u.nama}</b></td>
              <td>{sedang
                ? <select value={edit!.bulan} onChange={(e) => setEdit({ ...edit!, bulan: e.target.value })} aria-label={`Bulan lahir ${u.nama}`}>
                    <option value="">—</option>
                    {NAMA_BULAN.map((b, i) => <option key={b} value={String(i + 1)}>{b}</option>)}
                  </select>
                : (u.bulan_lahir ? NAMA_BULAN[u.bulan_lahir - 1] : <span className="muted">–</span>)}</td>
              <td className="n">{sedang
                ? <input inputMode="numeric" maxLength={4} value={edit!.nilai} onChange={(e) => setEdit({ ...edit!, nilai: e.target.value.replace(/\D/g, "") })} style={{ width: 80 }} aria-label={`Tahun lahir ${u.nama}`} autoFocus />
                : (u.tahun_lahir || <span className="muted">–</span>)}</td>
              <td className="n">{umur ?? (u.tahun_lahir ? <span className="muted" title="Bulan lahir belum diisi">±{tahunAcuan - u.tahun_lahir}</span> : "–")}</td>
              <td>{k ? <span className="pill neutral">{k.kode}</span> : <span className="muted">–</span>}</td>
              <td>{r ? <small>{r.posisi}{r.kelompok ? ` · tim ${r.kelompok}` : ""}</small> : <span className="muted">–</span>}</td>
              <td style={{ whiteSpace: "nowrap" }}>{sedang ? <>
                <button className="btn sm" disabled={busy || edit!.nilai.length !== 4 || !edit!.bulan} onClick={simpan}>Simpan</button>{" "}
                <button className="btn ghost sm" disabled={busy} onClick={() => setEdit(null)}>Batal</button>
              </> : <button className="btn ghost sm" disabled={busy} onClick={() => setEdit({ id: u.id, nilai: String(u.tahun_lahir || ""), bulan: String(u.bulan_lahir || "") })}>{u.tahun_lahir && u.bulan_lahir ? "Ubah" : "Isi"}</button>}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </div>
  );
}
