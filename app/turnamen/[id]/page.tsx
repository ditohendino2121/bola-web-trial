"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useDB, Loading, LoadError, Dialog } from "../../../components/ui";
import { supa } from "../../../lib/supa";
import { isAdmin as isAdminRole, isSLA } from "../../../lib/rules";
import { tanggalID } from "../../../lib/util";

// Turnamen terpisah dari liga (mis. Five Team League). Semua orang bisa melihat; admin mencatat gol per laga.
// Skor laga = jumlah gol yang dicatat. Klasemen hanya menghitung laga yang sudah ditandai selesai.

type Tim = { kode: string; nama: string; logo?: string; warna?: string; pemain: string[]; gk?: string[] };
type Gol = { tim: string; pemain: string };
type Laga = { id: string; no: number; home: string; away: string; selesai: boolean; gol: Gol[] };
type Data = { tim: Tim[]; laga: Laga[]; aturan?: { menang: number; seri: number; kalah: number } };
type Turnamen = { id: string; nama: string; tanggal: string | null; jam: string | null; lokasi: string | null; data: Data };
type Baris = { tim: Tim; M: number; W: number; D: number; L: number; GM: number; GA: number; SG: number; P: number };

const TANPA_NAMA = "Tanpa nama";

function skor(l: Laga) {
  return { h: l.gol.filter((g) => g.tim === l.home).length, a: l.gol.filter((g) => g.tim === l.away).length };
}

function hitungKlasemen(d: Data): Baris[] {
  const at = d.aturan || { menang: 3, seri: 1, kalah: 0 };
  const map: Record<string, Baris> = {};
  d.tim.forEach((t) => (map[t.kode] = { tim: t, M: 0, W: 0, D: 0, L: 0, GM: 0, GA: 0, SG: 0, P: 0 }));
  d.laga.filter((l) => l.selesai).forEach((l) => {
    const { h, a } = skor(l);
    const H = map[l.home], A = map[l.away];
    if (!H || !A) return;
    H.M++; A.M++; H.GM += h; H.GA += a; A.GM += a; A.GA += h;
    if (h > a) { H.W++; A.L++; H.P += at.menang; A.P += at.kalah; }
    else if (h < a) { A.W++; H.L++; A.P += at.menang; H.P += at.kalah; }
    else { H.D++; A.D++; H.P += at.seri; A.P += at.seri; }
  });
  return Object.values(map)
    .map((b) => ({ ...b, SG: b.GM - b.GA }))
    .sort((x, y) => y.P - x.P || y.SG - x.SG || y.GM - x.GM || x.tim.nama.localeCompare(y.tim.nama));
}

function Logo({ tim, size = 36 }: { tim?: Tim; size?: number }) {
  if (!tim) return null;
  return tim.logo
    ? <img src={tim.logo} alt="" width={size} height={Math.round(size * 1.15)} style={{ flexShrink: 0, objectFit: "contain" }} />
    : <span className="crest" style={{ width: size, height: size, background: tim.warna || "#000" }}>{tim.kode}</span>;
}

export default function TurnamenPage() {
  const params = useParams() as any;
  const id = params.id as string;
  const { db } = useDB();
  const me = db?.users.find((u) => u.id === db.sessionId);
  const admin = isAdminRole(me);

  const [t, setT] = useState<Turnamen | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pilihGol, setPilihGol] = useState<{ laga: string; tim: string } | null>(null);
  const [editTim, setEditTim] = useState<{ kode: string; nama: string; teks: string; gk: string } | null>(null);

  const muat = useCallback(async () => {
    const { data, error } = await supa().from("turnamen").select("*").eq("id", id).maybeSingle();
    if (error) return setErr(error.message);
    if (!data) return setErr("Turnamen tidak ditemukan.");
    setErr(""); setT(data as Turnamen);
  }, [id]);
  useEffect(() => { muat(); }, [muat]);
  // Penonton: segarkan otomatis tiap 20 detik supaya skor ikut terbaru.
  useEffect(() => { const h = setInterval(() => { if (!busy) muat(); }, 20000); return () => clearInterval(h); }, [muat, busy]);

  /** Ubah data: ambil versi terbaru dulu, terapkan perubahan, lalu simpan (aman kalau 2 admin mencatat). */
  const ubah = async (fn: (d: Data) => void) => {
    setBusy(true);
    try {
      const { data, error } = await supa().from("turnamen").select("data").eq("id", id).single();
      if (error) throw error;
      const d = data.data as Data;
      fn(d);
      const { error: e2 } = await supa().from("turnamen").update({ data: d, updated_at: new Date().toISOString() }).eq("id", id);
      if (e2) throw e2;
      await muat();
    } catch (e: any) { alert("Gagal menyimpan: " + (e?.message || e)); }
    setBusy(false);
  };

  // Turnamen yang timnya dari list jadwal SLA (kode tim = kode angkatan): admin bisa menyalin nama pemain dari list.
  const jadwalSLA = db && t ? db.schedules.find((s) => isSLA(s) && s.tanggal === t.tanggal) : undefined;
  const isiDariList = () => {
    if (!db || !jadwalSLA) return;
    const list = db.rsvps.filter((r) => r.scheduleId === jadwalSLA.id && r.status !== "cancelled");
    const nama = (uid: string) => db.users.find((u) => u.id === uid)?.nama || "-";
    if (!confirm("Ganti daftar pemain tiap tim dengan list terbaru dari jadwal SLA? Gol yang sudah tercatat tidak berubah.")) return;
    ubah((d) => d.tim.forEach((x) => {
      const anggota = list.filter((r) => r.kelompok === x.kode);
      const gk = anggota.filter((r) => r.posisi === "GK").map((r) => nama(r.userId));
      x.pemain = [...gk, ...anggota.filter((r) => r.posisi !== "GK").map((r) => nama(r.userId))];
      x.gk = gk;
    }));
  };

  const klasemen = useMemo(() => (t ? hitungKlasemen(t.data) : []), [t]);
  const topSkor = useMemo(() => {
    if (!t) return [];
    const m: Record<string, { pemain: string; tim: Tim; gol: number }> = {};
    t.data.laga.forEach((l) => l.gol.forEach((g) => {
      if (!g.pemain || g.pemain === TANPA_NAMA) return;
      const tim = t.data.tim.find((x) => x.kode === g.tim); if (!tim) return;
      const k = `${g.tim}|${g.pemain}`;
      m[k] = m[k] || { pemain: g.pemain, tim, gol: 0 }; m[k].gol++;
    }));
    return Object.values(m).sort((a, b) => b.gol - a.gol || a.pemain.localeCompare(b.pemain));
  }, [t]);

  if (err) return <div className="page wrap"><LoadError message={err} onRetry={muat} /></div>;
  if (!t) return <div className="page wrap"><Loading what="turnamen" /></div>;
  const timOf = (k: string) => t.data.tim.find((x) => x.kode === k);
  const nSelesai = t.data.laga.filter((l) => l.selesai).length;

  return (
    <div>
      <div className="page-head">
        <div className="wrap">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {t.data.tim.map((x) => <Logo key={x.kode} tim={x} size={44} />)}
          </div>
          <h1>{t.nama}</h1>
          <p className="desc">
            {[t.tanggal ? tanggalID(t.tanggal) : "", t.jam, t.lokasi].filter(Boolean).join(" · ")}
            {" · "}{nSelesai}/{t.data.laga.length} laga selesai · Menang {t.data.aturan?.menang ?? 3}, seri {t.data.aturan?.seri ?? 1}, kalah {t.data.aturan?.kalah ?? 0}
          </p>
        </div>
      </div>

      <div className="page wrap stack">
        <div className="panel">
          <h3>Klasemen</h3>
          <div style={{ overflowX: "auto" }}>
            <table className="table compact">
              <thead><tr><th>#</th><th>Tim</th><th className="n">M</th><th className="n">W</th><th className="n">D</th><th className="n">L</th><th className="n">Gol</th><th className="n">SG</th><th className="n">Poin</th></tr></thead>
              <tbody>
                {klasemen.map((b, i) => (
                  <tr key={b.tim.kode} className={i === 0 && b.M > 0 ? "lead" : ""}>
                    <td className="pos">{i + 1}</td>
                    <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Logo tim={b.tim} size={24} /><b>{b.tim.nama}</b></span></td>
                    <td className="n">{b.M}</td><td className="n">{b.W}</td><td className="n">{b.D}</td><td className="n">{b.L}</td>
                    <td className="n">{b.GM}-{b.GA}</td><td className="n">{b.SG > 0 ? `+${b.SG}` : b.SG}</td>
                    <td className="n pts">{b.P}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ margin: "8px 0 0" }}><small>Hanya laga yang sudah selesai yang dihitung. Urutan: poin, selisih gol, gol memasukkan.</small></p>
        </div>

        <div className="panel">
          <h3>Laga</h3>
          {t.data.laga.slice().sort((a, b) => a.no - b.no).map((l) => {
            const H = timOf(l.home), A = timOf(l.away); const s = skor(l);
            return (
              <div key={l.id} style={{ padding: "12px 0", borderBottom: "1px solid var(--line-2)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <small className="muted" style={{ width: 22 }}>{l.no}</small>
                  <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", textAlign: "right", minWidth: 0 }}>
                    <b style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{H?.nama}</b><Logo tim={H} size={28} />
                  </div>
                  <b style={{ fontSize: 20, minWidth: 64, textAlign: "center" }}>{l.gol.length || l.selesai ? `${s.h} - ${s.a}` : "vs"}</b>
                  <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <Logo tim={A} size={28} /><b style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{A?.nama}</b>
                  </div>
                </div>
                <div style={{ textAlign: "center", marginTop: 4 }}>
                  {l.selesai ? <span className="pill ok">Selesai</span> : l.gol.length ? <span className="pill info">Berlangsung</span> : <span className="pill neutral">Belum main</span>}
                </div>
                {l.gol.length > 0 && (
                  <div className="muted" style={{ textAlign: "center", fontSize: 13, marginTop: 4 }}>
                    {l.gol.map((g, i) => (
                      <span key={i} style={{ display: "inline-block", margin: "0 6px" }}>
                        ⚽ {g.pemain} ({timOf(g.tim)?.nama})
                        {admin && !l.selesai && <button className="btn ghost sm" style={{ marginLeft: 4, padding: "0 6px" }} disabled={busy} aria-label="Hapus gol"
                          onClick={() => confirm(`Hapus gol ${g.pemain}?`) && ubah((d) => { const x = d.laga.find((y) => y.id === l.id); x?.gol.splice(i, 1); })}>×</button>}
                      </span>
                    ))}
                  </div>
                )}
                {admin && (
                  <div style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap", marginTop: 8 }}>
                    {!l.selesai && <>
                      <button className="btn sm" disabled={busy} onClick={() => setPilihGol({ laga: l.id, tim: l.home })}>+ Gol {H?.nama}</button>
                      <button className="btn sm" disabled={busy} onClick={() => setPilihGol({ laga: l.id, tim: l.away })}>+ Gol {A?.nama}</button>
                    </>}
                    <button className="btn ghost sm" disabled={busy}
                      onClick={() => ubah((d) => { const x = d.laga.find((y) => y.id === l.id); if (x) x.selesai = !x.selesai; })}>
                      {l.selesai ? "Buka lagi" : "Tandai selesai"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="panel">
          <h3>Top skor</h3>
          {topSkor.length === 0 ? <p className="muted">Belum ada gol.</p> : (
            <table className="table compact">
              <thead><tr><th>#</th><th>Pemain</th><th>Tim</th><th className="n">Gol</th></tr></thead>
              <tbody>
                {topSkor.map((r, i) => (
                  <tr key={`${r.tim.kode}|${r.pemain}`}><td className="pos">{i + 1}</td><td><b>{r.pemain}</b></td>
                    <td><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Logo tim={r.tim} size={20} />{r.tim.nama}</span></td>
                    <td className="n pts">{r.gol}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="panel">
          <h3>Tim dan pemain</h3>
          {admin && jadwalSLA && <div style={{ marginBottom: 10 }}><button className="btn sm" disabled={busy} onClick={isiDariList}>Isi pemain dari list jadwal SLA</button> <small className="muted">Ambil nama dari list jadwal {t.tanggal} per angkatan.</small></div>}
          <div className="grid2">
            {t.data.tim.map((x) => (
              <div key={x.kode} style={{ borderTop: `4px solid ${x.warna || "var(--gold)"}`, paddingTop: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Logo tim={x} size={40} /><b style={{ fontSize: 18 }}>{x.nama}</b>
                  {admin && <button className="btn ghost sm" style={{ marginLeft: "auto" }} disabled={busy}
                    onClick={() => setEditTim({ kode: x.kode, nama: x.nama, teks: x.pemain.join("\n"), gk: (x.gk || []).join("\n") })}>Ubah</button>}
                </div>
                <ol style={{ margin: "8px 0 0", paddingLeft: 22 }}>
                  {x.pemain.map((p) => <li key={p}>{p} {(x.gk || []).includes(p) && <span className="pill neutral">GK</span>}</li>)}
                </ol>
              </div>
            ))}
          </div>
        </div>
        {!admin && <p className="muted"><small>Skor diperbarui otomatis tiap 20 detik.</small></p>}
      </div>

      {pilihGol && (() => {
        const tim = timOf(pilihGol.tim);
        return (
          <Dialog title={`Gol ${tim?.nama || ""}: siapa yang mencetak?`} onClose={() => setPilihGol(null)}>
            <div className="stack" style={{ gap: 6 }}>
              {[...(tim?.pemain || []), TANPA_NAMA].map((p) => (
                <button key={p} className={p === TANPA_NAMA ? "btn ghost block" : "btn block"} disabled={busy}
                  onClick={() => { const pg = pilihGol; setPilihGol(null); ubah((d) => { d.laga.find((y) => y.id === pg.laga)?.gol.push({ tim: pg.tim, pemain: p }); }); }}>
                  {p}
                </button>
              ))}
            </div>
          </Dialog>
        );
      })()}

      {editTim && (
        <Dialog title={`Ubah ${editTim.nama}`} onClose={() => setEditTim(null)}>
          <label className="field"><span>Nama tim</span><input value={editTim.nama} onChange={(e) => setEditTim({ ...editTim, nama: e.target.value })} /></label>
          <label className="field"><span>Pemain (satu per baris)</span><textarea rows={10} value={editTim.teks} onChange={(e) => setEditTim({ ...editTim, teks: e.target.value })} /></label>
          <label className="field"><span>Kiper (satu per baris, nama sama persis dengan di daftar pemain)</span><textarea rows={2} value={editTim.gk} onChange={(e) => setEditTim({ ...editTim, gk: e.target.value })} /></label>
          <p className="muted"><small>Gol yang sudah tercatat tetap memakai nama lama kalau nama pemain diganti.</small></p>
          <button className="btn block" disabled={busy} onClick={() => {
            const e = editTim; setEditTim(null);
            const baris = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
            ubah((d) => { const x = d.tim.find((y) => y.kode === e.kode); if (x) { x.nama = e.nama.trim() || x.nama; x.pemain = baris(e.teks); x.gk = baris(e.gk); } });
          }}>Simpan</button>
        </Dialog>
      )}
    </div>
  );
}
