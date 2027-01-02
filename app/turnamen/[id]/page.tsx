"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useDB, Loading, LoadError, Dialog } from "../../../components/ui";
import { supa } from "../../../lib/supa";
import { isAdmin as isAdminRole, isSLA, KELOMPOK_SLA } from "../../../lib/rules";
import { tanggalID } from "../../../lib/util";

// Turnamen terpisah dari liga. Semua orang bisa melihat; admin mencatat gol per laga.
// Skor laga = jumlah gol yang dicatat. Format "liga": klasemen dari laga yang sudah ditandai selesai.
// Format "cup" (mis. MUBA Generation Cup): semifinal (pasangan diundi, diatur admin), lalu juara 3 dan final yang
// timnya terisi otomatis dari hasil semifinal. Kalau seri, pemenang ditentukan adu penalti (dicatat admin).

type Tim = { kode: string; nama: string; logo?: string; warna?: string; pemain: string[]; gk?: string[] };
type Gol = { tim: string; pemain: string };
type Laga = {
  id: string; no: number; home: string; away: string; selesai: boolean; gol: Gol[];
  babak?: string; jam?: string;                         // cup: nama babak & jam
  dari?: { home: string; away: string };                // cup: "SF1:menang" / "SF2:kalah" → tim diisi dari hasil laga itu
  pen?: { h: number; a: number } | null;                // adu penalti kalau seri
};
type Data = { tim: Tim[]; laga: Laga[]; aturan?: { menang: number; seri: number; kalah: number }; format?: "liga" | "cup"; info?: string };
type Turnamen = { id: string; nama: string; tanggal: string | null; jam: string | null; lokasi: string | null; data: Data };
type Baris = { tim: Tim; M: number; W: number; D: number; L: number; GM: number; GA: number; SG: number; P: number };

const TANPA_NAMA = "Tanpa nama";

function skor(l: Laga) {
  return { h: l.gol.filter((g) => g.tim === l.home).length, a: l.gol.filter((g) => g.tim === l.away).length };
}

/** Isi tim laga dari hasil laga sebelumnya: "SF1:menang" / "SF1:kalah" (cup), atau "KLASEMEN:1" / "KLASEMEN:2"
 *  (final liga: peringkat klasemen dari laga tanpa "dari", terisi setelah semua laga itu selesai).
 *  Laga tanpa "dari" dipakai apa adanya. */
function selesaikanLaga(d: Data): Laga[] {
  const hasil: Record<string, Laga> = {};
  const out: Laga[] = [];
  const lagaLiga = d.laga.filter((l) => !l.dari);
  const klasemenLiga = lagaLiga.length && lagaLiga.every((l) => l.selesai) ? hitungKlasemen({ ...d, laga: lagaLiga }) : null;
  for (const l of d.laga.slice().sort((a, b) => a.no - b.no)) {
    let x = l;
    if (l.dari) {
      const ambil = (ref: string) => {
        const [id, apa] = ref.split(":");
        if (id === "KLASEMEN") return klasemenLiga?.[Number(apa) - 1]?.tim.kode || "";
        const src = hasil[id]; if (!src) return "";
        const w = pemenang(src); if (!w) return "";
        return apa === "menang" ? w : (w === src.home ? src.away : src.home);
      };
      x = { ...l, home: ambil(l.dari.home), away: ambil(l.dari.away) };
    }
    hasil[l.id] = x; out.push(x);
  }
  return out;
}

/** Kode tim pemenang laga yang sudah selesai; null kalau belum selesai, tim belum lengkap, atau seri tanpa adu penalti. */
function pemenang(l: Laga): string | null {
  if (!l.selesai || !l.home || !l.away) return null;
  const { h, a } = skor(l);
  if (h !== a) return h > a ? l.home : l.away;
  if (l.pen && l.pen.h !== l.pen.a) return l.pen.h > l.pen.a ? l.home : l.away;
  return null;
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
  const [undian, setUndian] = useState<string[] | null>(null); // [SF1 home, SF1 away, SF2 home, SF2 away]
  const [penalti, setPenalti] = useState<{ laga: string; h: string; a: string } | null>(null);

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
    if (!confirm("Ganti daftar pemain tiap tim dengan list terbaru dari jadwal? Gol yang sudah tercatat tidak berubah.")) return;
    ubah((d) => d.tim.forEach((x) => {
      const anggota = list.filter((r) => r.kelompok === x.kode);
      const gk = anggota.filter((r) => r.posisi === "GK").map((r) => nama(r.userId));
      x.pemain = [...gk, ...anggota.filter((r) => r.posisi !== "GK").map((r) => nama(r.userId))];
      x.gk = gk;
    }));
  };

  const cup = t?.data.format === "cup";
  const adaFinal = !!t?.data.laga.some((l) => l.dari);
  const lagaTampil = useMemo(() => (t ? (t.data.format === "cup" || t.data.laga.some((l) => l.dari) ? selesaikanLaga(t.data) : t.data.laga) : []), [t]);
  // Klasemen hanya dari laga liga (laga final yang timnya dari klasemen tidak dihitung).
  const klasemen = useMemo(() => (t ? hitungKlasemen({ ...t.data, laga: lagaTampil.filter((l) => !t.data.laga.find((x) => x.id === l.id)?.dari) }) : []), [t, lagaTampil]);
  const finalLiga = !cup && adaFinal ? lagaTampil.find((l) => l.dari) : undefined;
  const juaraLiga = finalLiga ? pemenang(finalLiga) : null;
  // Cup: peringkat akhir dari final & perebutan juara 3.
  const peringkat = useMemo(() => {
    const kalah = (l?: Laga) => { const w = l ? pemenang(l) : null; return w && l ? (w === l.home ? l.away : l.home) : ""; };
    const F = lagaTampil.find((l) => l.id === "F"), J3 = lagaTampil.find((l) => l.id === "J3");
    return [(F && pemenang(F)) || "", kalah(F), (J3 && pemenang(J3)) || "", kalah(J3)];
  }, [lagaTampil]);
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
  const sf = t.data.laga.filter((l) => !l.dari).sort((a, b) => a.no - b.no);
  const bolehUndi = admin && cup && sf.every((l) => !l.selesai && l.gol.length === 0);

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
            {" · "}{nSelesai}/{t.data.laga.length} laga selesai · {cup
              ? (t.data.info || "Sistem gugur, seri langsung adu penalti")
              : <>Menang {t.data.aturan?.menang ?? 3}, seri {t.data.aturan?.seri ?? 1}, kalah {t.data.aturan?.kalah ?? 0}</>}
          </p>
        </div>
      </div>

      <div className="page wrap stack">
        {juaraLiga && finalLiga && (() => {
          const J = timOf(juaraLiga), R = timOf(juaraLiga === finalLiga.home ? finalLiga.away : finalLiga.home);
          return (
            <div className="panel" style={{ textAlign: "center" }}>
              <h3 style={{ marginBottom: 6 }}>🏆 Juara</h3>
              <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 10 }}><Logo tim={J} size={44} /><b style={{ fontSize: 22 }}>{J?.nama}</b></div>
              {R && <p className="muted" style={{ margin: "6px 0 0" }}>🥈 Runner-up: <b>{R.nama}</b></p>}
            </div>
          );
        })()}
        {cup ? (
          <div className="panel">
            <h3>Peringkat</h3>
            {["🏆 Juara 1", "🥈 Juara 2", "🥉 Juara 3", "Peringkat 4"].map((lbl, i) => {
              const x = timOf(peringkat[i]);
              return (
                <div key={lbl} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--line-2)" }}>
                  <b style={{ width: 100, flexShrink: 0 }}>{lbl}</b>
                  {x ? <><Logo tim={x} size={28} /><b>{x.nama}</b></> : <span className="muted">Menunggu hasil {i < 2 ? "final" : "perebutan juara 3"}</span>}
                </div>
              );
            })}
          </div>
        ) : (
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
        )}

        <div className="panel">
          <h3>{cup ? "Bagan" : "Laga"}</h3>
          {bolehUndi && (
            <div style={{ marginBottom: 6 }}>
              <button className="btn sm" disabled={busy} onClick={() => setUndian(sf.flatMap((l) => [l.home, l.away]))}>Atur hasil undian semifinal</button>
            </div>
          )}
          {lagaTampil.slice().sort((a, b) => a.no - b.no).map((l) => {
            const H = timOf(l.home), A = timOf(l.away); const s = skor(l);
            const siap = !!H && !!A;
            const tunggu = (ref?: string) => {
              if (!ref) return "Menunggu undian";
              const [id, apa] = ref.split(":");
              if (id === "KLASEMEN") return `Peringkat ${apa} klasemen`; const src = lagaTampil.find((y) => y.id === id);
              return `${apa === "menang" ? "Pemenang" : "Kalah"} ${src?.babak || id}`;
            };
            const seri = l.selesai && siap && s.h === s.a;
            return (
              <div key={l.id} style={{ padding: "12px 0", borderBottom: "1px solid var(--line-2)" }}>
                {l.babak && <div style={{ textAlign: "center", marginBottom: 6 }}><b>{l.babak}</b>{l.jam && <small className="muted"> · {l.jam}</small>}</div>}
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {!l.babak && <small className="muted" style={{ width: 22 }}>{l.no}</small>}
                  <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", textAlign: "right", minWidth: 0 }}>
                    {H ? <><b style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{H.nama}</b><Logo tim={H} size={28} /></> : <span className="muted">{tunggu(l.dari?.home)}</span>}
                  </div>
                  <b style={{ fontSize: 20, minWidth: 64, textAlign: "center" }}>{l.gol.length || l.selesai ? `${s.h} - ${s.a}` : "vs"}</b>
                  <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    {A ? <><Logo tim={A} size={28} /><b style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{A.nama}</b></> : <span className="muted">{tunggu(l.dari?.away)}</span>}
                  </div>
                </div>
                {l.pen && seri && <div style={{ textAlign: "center", fontSize: 14 }}>Adu penalti <b>{l.pen.h} - {l.pen.a}</b></div>}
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
                {admin && siap && (
                  <div style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap", marginTop: 8 }}>
                    {!l.selesai && <>
                      <button className="btn sm" disabled={busy} onClick={() => setPilihGol({ laga: l.id, tim: l.home })}>+ Gol {H?.nama}</button>
                      <button className="btn sm" disabled={busy} onClick={() => setPilihGol({ laga: l.id, tim: l.away })}>+ Gol {A?.nama}</button>
                    </>}
                    <button className="btn ghost sm" disabled={busy}
                      onClick={() => ubah((d) => { const x = d.laga.find((y) => y.id === l.id); if (x) x.selesai = !x.selesai; })}>
                      {l.selesai ? "Buka lagi" : "Tandai selesai"}
                    </button>
                    {(cup || !!t.data.laga.find((x) => x.id === l.id)?.dari) && seri && <button className="btn sm" disabled={busy}
                      onClick={() => setPenalti({ laga: l.id, h: String(l.pen?.h ?? ""), a: String(l.pen?.a ?? "") })}>
                      {l.pen ? "Ubah adu penalti" : "Isi hasil adu penalti"}
                    </button>}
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
          {admin && jadwalSLA && t.data.tim.some((x) => KELOMPOK_SLA.some((k) => k.kode === x.kode)) && <div style={{ marginBottom: 10 }}><button className="btn sm" disabled={busy} onClick={isiDariList}>Isi pemain dari list jadwal</button> <small className="muted">Ambil nama dari list jadwal {t.tanggal} per angkatan.</small></div>}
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

      {undian && (() => {
        const pilih = (i: number, v: string) => { const u = undian.slice(); u[i] = v; setUndian(u); };
        const lengkap = undian.every(Boolean) && new Set(undian).size === 4;
        return (
          <Dialog title="Hasil undian semifinal" onClose={() => setUndian(null)}>
            {sf.map((l, k) => (
              <div key={l.id} style={{ marginBottom: 10 }}>
                <b>{l.babak || l.id}</b>{l.jam && <small className="muted"> · {l.jam}</small>}
                <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                  {[0, 1].map((j) => (
                    <select key={j} value={undian[k * 2 + j]} onChange={(e) => pilih(k * 2 + j, e.target.value)} style={{ flex: 1 }}>
                      <option value="">Pilih tim</option>
                      {t.data.tim.map((x) => <option key={x.kode} value={x.kode}>{x.nama}</option>)}
                    </select>
                  ))}
                </div>
              </div>
            ))}
            {!lengkap && <p className="muted"><small>Isi keempat tim, masing-masing sekali.</small></p>}
            <button className="btn block" disabled={busy || !lengkap} onClick={() => {
              const u = undian; setUndian(null);
              ubah((d) => d.laga.filter((l) => !l.dari).sort((a, b) => a.no - b.no).forEach((l, k) => { l.home = u[k * 2]; l.away = u[k * 2 + 1]; }));
            }}>Simpan</button>
          </Dialog>
        );
      })()}

      {penalti && (() => {
        const l = lagaTampil.find((y) => y.id === penalti.laga);
        const H = timOf(l?.home || ""), A = timOf(l?.away || "");
        const h = Number(penalti.h), a = Number(penalti.a);
        const sah = penalti.h !== "" && penalti.a !== "" && Number.isInteger(h) && Number.isInteger(a) && h >= 0 && a >= 0 && h !== a;
        return (
          <Dialog title={`Adu penalti ${l?.babak || ""}`} onClose={() => setPenalti(null)}>
            <label className="field"><span>Gol penalti {H?.nama}</span><input type="number" inputMode="numeric" min={0} value={penalti.h} onChange={(e) => setPenalti({ ...penalti, h: e.target.value })} /></label>
            <label className="field"><span>Gol penalti {A?.nama}</span><input type="number" inputMode="numeric" min={0} value={penalti.a} onChange={(e) => setPenalti({ ...penalti, a: e.target.value })} /></label>
            {!sah && <p className="muted"><small>Isi angka; hasil adu penalti tidak boleh seri.</small></p>}
            <button className="btn block" disabled={busy || !sah} onClick={() => {
              const p = penalti; setPenalti(null);
              ubah((d) => { const x = d.laga.find((y) => y.id === p.laga); if (x) x.pen = { h: Number(p.h), a: Number(p.a) }; });
            }}>Simpan</button>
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
