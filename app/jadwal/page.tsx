"use client";
import { useEffect, useState } from "react";
import { useDB, PageHead, Loading, LoadError, StatusPill, Meter, DateBox, Empty } from "../../components/ui";
import {
  dikunciRSVP, langsungBelumLunas, POSISI_MAIN, kuotaAktif, quotaPosisi,
  lewatH2, fmtBatas, isSLA, KELOMPOK_SLA, kelompokUmur, umurPada, NAMA_BULAN, isiKelompok, sisaSlotSLA, SLA_GK, SLA_PEMAIN, SLA_PER_POSISI, namaKelompok,
} from "../../lib/rules";
import { rsvp, batalRsvp, updateRow, type PosisiMain } from "../../lib/data";

function todayLocalISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
const DAYS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

export default function Jadwal() {
  const { db, error, reload } = useDB();
  const [busy, setBusy] = useState(false);
  const [posisiPilih, setPosisiPilih] = useState<Record<string, PosisiMain>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [tahunInput, setTahunInput] = useState("");
  const [bulanInput, setBulanInput] = useState("");
  const [timGK, setTimGK] = useState<Record<string, string>>({}); // Generation League: kiper bebas pilih tim

  const todayISO = todayLocalISO();
  const jadwalBiasa = db ? db.schedules.filter((s) => !s.is_liga).sort((a, b) => a.tanggal.localeCompare(b.tanggal)) : [];
  const upcoming = jadwalBiasa.filter((s) => s.tanggal >= todayISO);
  const upcomingDates = Array.from(new Set(upcoming.map((s) => s.tanggal))).sort();
  const datesKey = upcomingDates.join(",");
  useEffect(() => {
    if (!db) return;
    const q = new URLSearchParams(window.location.search).get("tgl");
    if (q && upcomingDates.includes(q)) setSelected(q);
    else if (upcomingDates.length > 0 && !selected) setSelected(upcomingDates[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, datesKey]);
  const visible = selected ? upcoming.filter((s) => s.tanggal === selected) : upcoming;

  if (error) return <div className="page wrap"><LoadError message={error} onRetry={reload} /></div>;
  if (!db) return <div className="page wrap"><Loading what="jadwal" /></div>;
  const me = db.users.find((u) => u.id === db.sessionId);
  if (!me) return <div className="page wrap"><Empty title="Login dulu untuk isi list" action={<a href="/#akun"><button className="btn" style={{ marginTop: 10 }}>Ke beranda</button></a>} /></div>;
  if (me.status !== "approved") return <div className="page wrap"><div className="note warn">Akun {me.nama} masih {me.status}. Minta admin approve dulu.</div></div>;

  const ikut = async (s: any, metode: "deposit" | "langsung") => {
    setBusy(true);
    const p = posisiPilih[s.id] || "Depan";
    if (isSLA(s) && p === "GK" && !timGK[s.id]) { alert("Kiper: pilih tim dulu."); return setBusy(false); }
    try { await rsvp(s.id, p, metode, isSLA(s) && p === "GK" ? timGK[s.id] : undefined); await reload(); }
    catch (e: any) { alert(e.message); }
    setBusy(false);
  };
  const batal = async (s: any) => {
    if (lewatH2(s)) return alert(`Sudah lewat batas H-2 (${fmtBatas(s)}). Tidak bisa tarik list, tetap wajib bayar. Hubungi admin jika darurat.`);
    if (!confirm("Tarik list? Kredit/utangmu untuk jadwal ini dibatalkan.")) return;
    setBusy(true);
    try { await batalRsvp(s.id); await reload(); }
    catch (e: any) { alert(e.message); }
    setBusy(false);
  };

  // Generation League: bulan + tahun lahir diisi sekali, lalu tersimpan di profil (setelah itu hanya admin yang bisa mengubah).
  const simpanTahun = async () => {
    const th = me.tahun_lahir || Number(tahunInput);
    const bl = Number(bulanInput);
    const kini = new Date().getFullYear();
    if (!Number.isInteger(th) || th < kini - 80 || th > kini - 10) return alert("Tahun lahir tidak valid. Contoh: 1990");
    if (!Number.isInteger(bl) || bl < 1 || bl > 12) return alert("Pilih bulan lahir dulu.");
    if (!confirm(`Simpan lahir ${NAMA_BULAN[bl - 1]} ${th}? Setelah disimpan hanya admin yang bisa mengubah.`)) return;
    setBusy(true);
    try { await updateRow("profiles", me.id, me.tahun_lahir ? { bulan_lahir: bl } : { tahun_lahir: th, bulan_lahir: bl }); await reload(); }
    catch (e: any) { alert(e.message); }
    setBusy(false);
  };

  const terkunci = dikunciRSVP(db, me.id);
  const nLangsung = langsungBelumLunas(db, me.id).length;

  return (
    <div>
      <PageHead title="Jadwal main" desc="Pilih tanggal, lihat skuad, isi atau tarik list." />
      <div className="page wrap">
        {upcomingDates.length > 0 && (
          <div className="datestrip" role="list" aria-label="Filter tanggal">
            <button className="datechip" aria-pressed={!selected} onClick={() => setSelected(null)}>Semua<b>{upcoming.length}</b></button>
            {upcomingDates.map((iso) => {
              const d = new Date(iso + "T00:00:00");
              return <button key={iso} className="datechip" aria-pressed={iso === selected} onClick={() => setSelected(iso)}>{DAYS[d.getDay()]}<b>{String(d.getDate()).padStart(2, "0")}</b></button>;
            })}
          </div>
        )}
        <p className="muted"><small>Kuota tiap posisi diatur admin per jadwal (biasanya GK 4, Belakang/Tengah/Depan masing-masing 8). Untuk jadwal liga, buka menu Jadwal liga.</small></p>
        {terkunci && <div className="note err">{nLangsung > 0 ? `Kamu ada ${nLangsung}x bayar-di-tempat yang belum dikonfirmasi lunas admin. Selesaikan dulu untuk buka list berikutnya.` : "Kamu punya tunggakan. Lunasi ke admin dulu untuk buka list berikutnya."}</div>}
        {jadwalBiasa.length === 0 && <Empty title="Belum ada jadwal. Admin buat di Kelola jadwal." />}
        {upcoming.length === 0 && jadwalBiasa.length > 0 && <Empty title="Semua jadwal sudah lewat, menunggu jadwal baru dari admin." />}

        {visible.map((s) => {
          const list = db.rsvps.filter((r) => r.scheduleId === s.id && r.status !== "cancelled");
          const mine = list.find((r) => r.userId === me.id);
          const ka = kuotaAktif(s);
          const penuh = list.length >= ka;
          const ditutup = s.status === "tutup" || s.status === "full_booked";
          const pos = posisiPilih[s.id] || "Depan";
          const sla = isSLA(s);
          const kel = sla && me.bulan_lahir ? kelompokUmur(me.tahun_lahir, s.tanggal, me.bulan_lahir) : null;
          const isiKel = kel ? isiKelompok(list, kel.kode) : null;
          // Generation League: kiper bebas pilih tim (hitung slot GK semua tim); pemain lain ikut tim angkatannya.
          const sisaGKSemua = KELOMPOK_SLA.reduce((n, k) => n + Math.max(0, SLA_GK - isiKelompok(list, k.kode).gk), 0);
          const penuhPos = (p: PosisiMain) => sla
            ? (p === "GK" ? sisaGKSemua <= 0 : !isiKel ? false : sisaSlotSLA(isiKel, p) <= 0)
            : list.filter((r) => (r.posisi || "Depan") === p).length >= quotaPosisi(s, p);
          const sisaPos = (p: PosisiMain) => sla
            ? (p === "GK" ? sisaGKSemua : !isiKel ? SLA_PER_POSISI : sisaSlotSLA(isiKel, p))
            : quotaPosisi(s, p) - list.filter((r) => (r.posisi || "Depan") === p).length;
          const lewat2 = lewatH2(s);
          return (
            <div className="panel" key={s.id} id={`jad-${s.tanggal}`} style={{ marginBottom: 14 }}>
              <div className="slot">
                <DateBox iso={s.tanggal} />
                <div style={{ flex: 1 }}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <b style={{ fontSize: 17 }}>{s.jam}</b>
                    <StatusPill status={s.status} sisa={ka - list.length} />
                  </div>
                  {s.judul && <div><b>{s.judul}</b></div>}
                  <small className="muted">{s.lokasi}</small>
                  <div style={{ marginTop: 6 }}><Meter filled={list.length} total={ka} /></div>
                  <small className="muted">Batas tarik list: {fmtBatas(s)}</small>
                  {mine && (
                    <div style={{ marginTop: 4 }}>
                      <span className={`pill ${mine.status === "confirmed_lunas" ? "ok" : mine.status === "confirmed_langsung" ? "info" : "bad"}`}>
                        {mine.status === "confirmed_lunas" ? `Lunas (${mine.posisi})` : mine.status === "confirmed_langsung" ? `Bayar di tempat (${mine.posisi})` : mine.status === "no_show" ? "No-show" : `Wajib bayar (${mine.posisi})`}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {s.status === "full_booked" && <div className="note err" style={{ marginTop: 10 }}>Lapangan full booked untuk tanggal ini.</div>}
              {s.status === "tutup" && <div className="note warn" style={{ marginTop: 10 }}>Jadwal ini ditutup admin.</div>}
              {s.status === "sparing" && <div className="note info" style={{ marginTop: 10 }}>Mode sparing, kuota {kuotaAktif(s)} ({POSISI_MAIN.map((p) => `${p} ${quotaPosisi(s, p)}`).join(", ")}).</div>}

              {sla ? (
                <>
                  <div className="note info" style={{ marginTop: 10 }}>MUBA Generation League: 4 tim per kelompok umur, tiap tim 1 GK + 6 pemain. Pemain otomatis masuk tim angkatan dari tahun lahir; kiper bebas pilih tim.</div>
                  <div className="row" style={{ marginTop: 10 }}>
                    {KELOMPOK_SLA.map((k) => {
                      const x = isiKelompok(list, k.kode);
                      return <span key={k.kode} className={`pill ${x.gk >= SLA_GK && x.pemain >= SLA_PEMAIN ? "bad" : kel?.kode === k.kode ? "ok" : "neutral"}`}>{k.kode}: GK {x.gk}/{SLA_GK} · {x.pemain}/{SLA_PEMAIN}</span>;
                    })}
                  </div>
                </>
              ) : (
                <div className="row" style={{ marginTop: 10 }}>
                  {POSISI_MAIN.map((p) => {
                    const isi = list.filter((r) => (r.posisi || "Depan") === p).length;
                    const q = quotaPosisi(s, p);
                    return <span key={p} className={`pill ${isi >= q ? "bad" : pos === p ? "ok" : "neutral"}`}>{p} {isi}/{q}</span>;
                  })}
                </div>
              )}

              <div style={{ marginTop: 12 }}>
                {!mine ? (
                  ditutup ? null : penuh ? <div className="note err">Kuota penuh, coba jadwal lain.</div> : terkunci ? null : (() => {
                    const pilihPosisi = (
                      <label className="field"><span>Main sebagai</span>
                        <select value={pos} disabled={busy} onChange={(e) => setPosisiPilih((v) => ({ ...v, [s.id]: e.target.value as PosisiMain }))}>
                          {POSISI_MAIN.map((p) => {
                            const full = penuhPos(p);
                            // Generation League: tiap tim 2 slot per posisi lapangan; sisa ditulis untuk tim angkatanmu (belum isi tahun lahir: tidak ditulis).
                            const info = sla && p !== "GK"
                              ? (kel ? ` — sisa ${Math.max(0, sisaPos(p))} dari ${SLA_PER_POSISI} di tim ${kel.kode}${full ? " (penuh)" : ""}` : "")
                              : ` — sisa ${Math.max(0, sisaPos(p))}${sla ? " kiper (semua tim)" : ""}${full ? " (penuh)" : ""}`;
                            return <option key={p} value={p} disabled={full}>{p}{info}</option>;
                          })}
                        </select>
                      </label>
                    );
                    const tombolBayar = (
                      <div className="row">
                        <button className="btn" disabled={busy || (sla && pos === "GK" && !timGK[s.id])} onClick={() => ikut(s, "deposit")}>Pakai 1 kredit ({pos}{pos === "GK" ? ", GK dulu" : ""})</button>
                        <button className="btn ghost" disabled={busy || (sla && pos === "GK" && !timGK[s.id])} onClick={() => ikut(s, "langsung")}>Bayar cash di tempat (Rp{pos === "GK" ? "15.000" : "25.000"})</button>
                      </div>
                    );
                    if (!sla) return <>{pilihPosisi}{tombolBayar}</>;
                    if (pos === "GK") return (
                      <>
                        {pilihPosisi}
                        <label className="field"><span>Pilih tim (kiper bebas pilih tim mana saja)</span>
                          <select value={timGK[s.id] || ""} disabled={busy} onChange={(e) => setTimGK((v) => ({ ...v, [s.id]: e.target.value }))}>
                            <option value="">— Pilih tim —</option>
                            {KELOMPOK_SLA.map((k) => { const full = isiKelompok(list, k.kode).gk >= SLA_GK; return <option key={k.kode} value={k.kode} disabled={full}>{k.nama}{full ? " (kiper sudah ada)" : ""}</option>; })}
                          </select>
                        </label>
                        {tombolBayar}
                      </>
                    );
                    if (!me.tahun_lahir || !me.bulan_lahir) return (
                      <>
                        {pilihPosisi}
                        <div className="panel" style={{ background: "var(--gold-wash)" }}>
                          <b>{me.tahun_lahir ? "Lengkapi bulan lahir dulu" : "Isi bulan & tahun lahir dulu"}</b>
                          <p className="muted" style={{ margin: "4px 0 8px" }}><small>Dipakai untuk menghitung umurmu pada hari event dan menentukan tim angkatan (40+, 35-39, 30-34, U30). Cukup sekali, tersimpan di akunmu. Kiper tidak perlu, pilih GK lalu pilih tim.</small></p>
                          <div className="grid2">
                            <label className="field"><span>Bulan lahir</span>
                              <select value={bulanInput} onChange={(e) => setBulanInput(e.target.value)}>
                                <option value="">— Pilih bulan —</option>
                                {NAMA_BULAN.map((b, i) => <option key={b} value={String(i + 1)}>{b}</option>)}
                              </select>
                            </label>
                            <label className="field"><span>Tahun lahir</span>{me.tahun_lahir
                              ? <input value={String(me.tahun_lahir)} disabled />
                              : <input inputMode="numeric" maxLength={4} placeholder="cth: 1990" value={tahunInput} onChange={(e) => setTahunInput(e.target.value.replace(/\D/g, ""))} />}</label>
                          </div>
                          <button className="btn" disabled={busy || !bulanInput || (!me.tahun_lahir && tahunInput.length !== 4)} onClick={simpanTahun}>Simpan</button>
                        </div>
                      </>
                    );
                    if (!kel) return <div className="note err">Umurmu tidak masuk kelompok mana pun. Hubungi admin.</div>;
                    return (
                      <>
                        <div className="note ok" style={{ marginBottom: 8 }}>Kamu masuk <b>{kel.nama}</b> (lahir {NAMA_BULAN[(me.bulan_lahir || 1) - 1]} {me.tahun_lahir}, umur {umurPada(me.tahun_lahir, me.bulan_lahir, s.tanggal)} saat event). Sisa slot tim ini: {(["Belakang", "Tengah", "Depan"] as const).map((p, i) => <span key={p}>{i ? ", " : ""}{p} <b>{Math.max(0, sisaPos(p))}/{SLA_PER_POSISI}</b></span>)}.</div>
                        {pilihPosisi}
                        {isiKel && isiKel.pemain >= SLA_PEMAIN ? <div className="note err">Slot pemain {kel.nama} sudah penuh.</div>
                          : penuhPos(pos) ? <div className="note err">Slot {pos} {kel.nama} sudah penuh, pilih posisi lain.</div> : tombolBayar}
                      </>
                    );
                  })()
                ) : (
                  lewat2 || mine.status === "wajib_bayar" || mine.status === "no_show"
                    ? <div className="note warn">Lewat H-2 atau sudah wajib bayar, tidak bisa tarik list. Hubungi admin jika darurat.</div>
                    : <button className="btn danger" disabled={busy} onClick={() => batal(s)}>Tarik list {mine.posisi} (batas {fmtBatas(s)})</button>
                )}
              </div>

              <div className="lineup" style={{ marginTop: 12 }}>
                {sla ? [...KELOMPOK_SLA.map((k) => k.kode), null].map((kode) => {
                  const anggota = list.filter((r) => (r.kelompok || null) === kode).sort((a, b) => Number(b.posisi === "GK") - Number(a.posisi === "GK"));
                  if (kode === null && anggota.length === 0) return null;
                  return (
                    <div key={kode || "lain"}>
                      <h4>{namaKelompok(kode)} {anggota.length > 0 ? `(${anggota.length})` : ""}</h4>
                      {anggota.length === 0 ? <p className="muted"><small>Kosong</small></p> : anggota.map((r) => <p key={r.id} style={{ margin: "2px 0", fontSize: 13 }}>{db.users.find((u) => u.id === r.userId)?.nama || "-"}{r.posisi === "GK" ? " (GK)" : ""}</p>)}
                    </div>
                  );
                }) : POSISI_MAIN.map((p) => {
                  const names = list.filter((r) => (r.posisi || "Depan") === p).map((r) => db.users.find((u) => u.id === r.userId)?.nama || "-");
                  return (
                    <div key={p}>
                      <h4>{p} {names.length > 0 ? `(${names.length})` : ""}</h4>
                      {names.length === 0 ? <p className="muted"><small>Kosong</small></p> : names.map((n, i) => <p key={i} style={{ margin: "2px 0", fontSize: 13 }}>{n}</p>)}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="muted"><small>Aturan: tarik list terakhir H-2. Setelah itu tetap wajib bayar walau tidak datang. Belum bayar artinya tidak bisa ikut game berikutnya.</small></p>
      </div>
    </div>
  );
}
