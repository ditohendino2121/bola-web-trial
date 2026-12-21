"use client";
import { POSISI_MAIN } from "../lib/rules";
import type { PosisiMain } from "../lib/data";

/** Isian kuota list per posisi (GK / Belakang / Tengah / Depan) saat membuat atau mengubah jadwal. */
export function KuotaPosisi({ value, onChange }: { value: Record<PosisiMain, number>; onChange: (v: Record<PosisiMain, number>) => void }) {
  const total = POSISI_MAIN.reduce((n, p) => n + (value[p] || 0), 0);
  return (
    <div>
      <div className="grid2">
        {POSISI_MAIN.map((p) => (
          <label key={p} className="field"><span>Kuota {p}</span>
            <input inputMode="numeric" value={String(value[p] ?? 0)}
              onChange={(e) => onChange({ ...value, [p]: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
          </label>
        ))}
      </div>
      <p className="muted" style={{ margin: "0 0 8px" }}><small>Total list dibuka: <b>{total} orang</b>.</small></p>
    </div>
  );
}
