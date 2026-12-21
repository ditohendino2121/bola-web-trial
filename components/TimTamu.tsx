"use client";
import type { TimTamu } from "../lib/data";

/** Isian tim tamu (eksternal, mis. lawan sparing): nama tim + nama pemain satu per baris. Tanpa kuota. */
export type TimTamuDraft = { nama: string; pemainText: string };
export const keDraft = (list: TimTamu[] | null | undefined): TimTamuDraft[] =>
  (list || []).map((t) => ({ nama: t.nama, pemainText: (t.pemain || []).join("\n") }));
export const dariDraft = (list: TimTamuDraft[]): TimTamu[] =>
  list.map((t) => ({ nama: t.nama.trim(), pemain: t.pemainText.split("\n").map((x) => x.trim()).filter(Boolean) }))
    .filter((t) => t.nama || t.pemain.length);

export function TimTamuInput({ value, onChange }: { value: TimTamuDraft[]; onChange: (v: TimTamuDraft[]) => void }) {
  const ubah = (i: number, patch: Partial<TimTamuDraft>) => onChange(value.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <div style={{ marginBottom: 8 }}>
      <b>Tim tamu</b> <small className="muted">(opsional, mis. lawan sparing; tanpa kuota, muncul di Salin ke WA)</small>
      {value.map((t, i) => (
        <div key={i} className="panel" style={{ background: "var(--surface-2)", margin: "6px 0" }}>
          <label className="field"><span>Nama tim</span><input placeholder="cth: QL FC" value={t.nama} onChange={(e) => ubah(i, { nama: e.target.value })} /></label>
          <label className="field"><span>Nama pemain (satu per baris)</span>
            <textarea rows={5} placeholder={"Andi\nBudi\nCandra"} value={t.pemainText} onChange={(e) => ubah(i, { pemainText: e.target.value })} />
          </label>
          <button type="button" className="btn danger sm" onClick={() => onChange(value.filter((_, j) => j !== i))}>Hapus tim ini</button>
        </div>
      ))}
      <div><button type="button" className="btn ghost sm" onClick={() => onChange([...value, { nama: "", pemainText: "" }])}>+ Tambah tim tamu</button></div>
    </div>
  );
}
