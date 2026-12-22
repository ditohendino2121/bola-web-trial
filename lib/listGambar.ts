// Gambar "Update list skuad" untuk dibagikan ke grup WA (tidak bisa disalin/diedit seperti teks).
// Digambar di <canvas> di browser, warna & font mengikuti design system web (hitam-emas, Archivo).

export type SeksiList = {
  judul: string;          // mis. "Goal Keeper", "Ampicilin FC", "QL FC (tim tamu)"
  info?: string;          // teks kecil di kanan judul, mis. "3/4" atau "8 orang"
  logo?: string;          // URL logo (opsional), mis. "/team-a.png"
  warna?: string;         // warna strip judul (default hitam)
  tinta?: string;         // warna teks judul (default emas)
  baris: string[];        // isi; string kosong = slot kosong
};

export type DataGambarList = {
  judul: string;          // judul game, mis. "EDISI FORFEO QL VS MUBA"
  subjudul?: string;      // mis. "Edisi 4"
  tanggal: string;        // sudah diformat, mis. "Minggu, 27 Desember 2026"
  jam: string;
  lokasi?: string;
  ringkas: string;        // mis. "25/28 slot terisi"
  seksi: SeksiList[];
  sponsor?: boolean;      // tampilkan sponsor liga di bawah
};

const C = {
  black: "#000000", gold: "#D6A230", goldHi: "#E9B847", goldInk: "#7A570B", goldWash: "#FBF3DF",
  paper: "#F1F1EF", surface: "#FFFFFF", surface2: "#F7F7F5", ink: "#16130D", ink2: "#4F4B43", ink3: "#6B665C",
  line: "#DCDAD5", line2: "#EBEAE6", onBlack2: "#B8B3A8",
};

const W = 1080, PAD = 48, GAP = 24, COL = (W - PAD * 2 - GAP) / 2;
const ROW = 46, HEAD = 64;

function muatGambar(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

function fontKeluarga() {
  try {
    const f = getComputedStyle(document.body).fontFamily;
    if (f) return f;
  } catch { /* abaikan */ }
  return "Archivo, system-ui, sans-serif";
}

function potong(ctx: CanvasRenderingContext2D, teks: string, maks: number) {
  if (ctx.measureText(teks).width <= maks) return teks;
  let t = teks;
  while (t.length > 1 && ctx.measureText(t + "…").width > maks) t = t.slice(0, -1);
  return t + "…";
}

function bungkus(ctx: CanvasRenderingContext2D, teks: string, maks: number) {
  const kata = teks.split(/\s+/).filter(Boolean);
  const baris: string[] = [];
  let cur = "";
  for (const k of kata) {
    const coba = cur ? `${cur} ${k}` : k;
    if (ctx.measureText(coba).width <= maks || !cur) cur = coba;
    else { baris.push(cur); cur = k; }
  }
  if (cur) baris.push(cur);
  return baris;
}

function kotak(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const tinggiSeksi = (s: SeksiList) => HEAD + Math.max(1, s.baris.length) * ROW + 12;

/** Buat gambar PNG list skuad. */
export async function buatGambarList(d: DataGambarList): Promise<Blob> {
  try { await (document as any).fonts?.ready; } catch { /* abaikan */ }
  const F = fontKeluarga();
  const font = (w: number, px: number) => `${w} ${px}px ${F}`;

  // Susun seksi per baris berisi 2 (kiri-kanan), supaya urutan terbaca: 1 2 / 3 4 / ...
  const kolom: { s: SeksiList; y: number }[][] = [[], []];
  let tinggiIsi = 0;
  for (let i = 0; i < d.seksi.length; i += 2) {
    const kiri = d.seksi[i], kanan = d.seksi[i + 1];
    kolom[0].push({ s: kiri, y: tinggiIsi });
    if (kanan) kolom[1].push({ s: kanan, y: tinggiIsi });
    tinggiIsi += Math.max(tinggiSeksi(kiri), kanan ? tinggiSeksi(kanan) : 0) + GAP;
  }

  // Ukur judul (bisa beberapa baris).
  const ukur = document.createElement("canvas").getContext("2d")!;
  ukur.font = font(800, 64);
  const barisJudul = bungkus(ukur, d.judul || "", W - PAD * 2); // ditulis persis seperti diketik admin

  const H_MAST = 168, H_JUDUL = 40 + 34 + barisJudul.length * 72 + (d.subjudul ? 44 : 0) + 56 + 52 + 36;
  const H_FOOT = 150 + (d.sponsor ? 150 : 0);
  const H = H_MAST + H_JUDUL + tinggiIsi + H_FOOT;

  const cv = document.createElement("canvas");
  const skala = 1; // 1080 px sudah tajam di WA
  cv.width = W * skala; cv.height = H * skala;
  const ctx = cv.getContext("2d")!;
  ctx.scale(skala, skala);
  ctx.textBaseline = "alphabetic";

  // Latar
  ctx.fillStyle = C.paper; ctx.fillRect(0, 0, W, H);

  // Masthead hitam + logo
  ctx.fillStyle = C.black; ctx.fillRect(0, 0, W, H_MAST);
  const logo = await muatGambar("/logo-muba.jpg");
  if (logo) {
    ctx.save(); kotak(ctx, PAD, 28, 112, 112, 8); ctx.clip();
    ctx.drawImage(logo, PAD, 28, 112, 112); ctx.restore();
  }
  ctx.fillStyle = "#FFFFFF"; ctx.font = font(800, 54);
  ctx.fillText("MUBA FC", PAD + 136, 92);
  ctx.fillStyle = C.onBlack2; ctx.font = font(500, 26);
  ctx.fillText("Masjid Utsman Bin Affan", PAD + 136, 130);
  // garis emas putus-putus (seperti di web)
  ctx.fillStyle = C.gold; ctx.fillRect(0, H_MAST - 8, W, 4);
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2; ctx.setLineDash([14, 8]);
  ctx.beginPath(); ctx.moveTo(0, H_MAST - 1); ctx.lineTo(W, H_MAST - 1); ctx.stroke(); ctx.setLineDash([]);

  // Blok judul
  let y = H_MAST + 40;
  ctx.fillStyle = C.goldInk; ctx.font = font(700, 24);
  ctx.fillText("UPDATE LIST SKUAD", PAD, y + 22);
  y += 34;
  ctx.fillStyle = C.ink; ctx.font = font(800, 64);
  for (const b of barisJudul) { y += 72; ctx.fillText(b, PAD, y - 10); }
  if (d.subjudul) { ctx.fillStyle = C.ink2; ctx.font = font(700, 32); y += 44; ctx.fillText(d.subjudul, PAD, y - 8); }
  // baris info
  y += 56;
  ctx.font = font(600, 30); ctx.fillStyle = C.ink;
  const info = [d.tanggal, d.jam, d.lokasi].filter(Boolean).join("  •  ");
  ctx.fillText(potong(ctx, info, W - PAD * 2), PAD, y - 14);
  // pita ringkas
  y += 52;
  ctx.font = font(700, 26);
  const wRing = ctx.measureText(d.ringkas).width + 36;
  ctx.fillStyle = C.gold; kotak(ctx, PAD, y - 42, wRing, 44, 6); ctx.fill();
  ctx.fillStyle = C.black; ctx.fillText(d.ringkas, PAD + 18, y - 11);
  y += 36;

  // Seksi
  const awalIsi = y;
  const logoCache: Record<string, HTMLImageElement | null> = {};
  for (let k = 0; k < 2; k++) {
    const x = PAD + k * (COL + GAP);
    for (const { s, y: oy } of kolom[k]) {
      const sy = awalIsi + oy, h = tinggiSeksi(s);
      ctx.fillStyle = C.surface; kotak(ctx, x, sy, COL, h, 6); ctx.fill();
      ctx.strokeStyle = C.line; ctx.lineWidth = 2; kotak(ctx, x, sy, COL, h, 6); ctx.stroke();
      // kepala seksi
      ctx.save(); kotak(ctx, x, sy, COL, HEAD, 6); ctx.clip();
      ctx.fillStyle = s.warna || C.black; ctx.fillRect(x, sy, COL, HEAD); ctx.restore();
      let tx = x + 20;
      if (s.logo) {
        if (!(s.logo in logoCache)) logoCache[s.logo] = await muatGambar(s.logo);
        const lg = logoCache[s.logo];
        if (lg) { ctx.drawImage(lg, x + 14, sy + 10, 44, 44); tx = x + 68; }
      }
      ctx.font = font(700, 22);
      const wInfo = s.info ? ctx.measureText(s.info).width : 0;
      if (s.info) { ctx.fillStyle = s.tinta || C.gold; ctx.globalAlpha = 0.85; ctx.fillText(s.info, x + COL - 20 - wInfo, sy + 41); ctx.globalAlpha = 1; }
      ctx.fillStyle = s.tinta || C.gold; ctx.font = font(800, 28);
      ctx.fillText(potong(ctx, s.judul.toUpperCase(), COL - (tx - x) - 32 - wInfo), tx, sy + 42);
      // baris
      const isi = s.baris.length ? s.baris : ["—"];
      isi.forEach((nama, i) => {
        const ry = sy + HEAD + i * ROW;
        if (i % 2 === 1) { ctx.fillStyle = C.surface2; ctx.fillRect(x + 2, ry, COL - 4, ROW); }
        ctx.fillStyle = C.ink3; ctx.font = font(600, 24);
        const no = s.baris.length ? `${i + 1}.` : "";
        ctx.fillText(no, x + 20, ry + 31);
        if (nama) { ctx.fillStyle = C.ink; ctx.font = font(600, 26); ctx.fillText(potong(ctx, nama, COL - 84), x + 64, ry + 32); }
        else { ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(x + 64, ry + 30); ctx.lineTo(x + COL - 24, ry + 30); ctx.stroke(); ctx.setLineDash([]); }
      });
    }
  }
  y = awalIsi + tinggiIsi;

  // Footer: aturan daftar via web
  ctx.fillStyle = C.black; ctx.fillRect(0, y, W, 150);
  ctx.fillStyle = C.gold; ctx.fillRect(0, y, W, 6);
  ctx.fillStyle = C.gold; ctx.font = font(800, 30);
  ctx.fillText("Daftar & bayar hanya via web: muba-fc.vercel.app", PAD, y + 58);
  ctx.fillStyle = C.onBlack2; ctx.font = font(500, 24);
  ctx.fillText("List manual di grup tidak dihitung.  •  Official MUBA FC", PAD, y + 100);
  const kini = new Date();
  ctx.font = font(500, 20);
  ctx.fillText(`Diperbarui ${kini.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} ${kini.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`, PAD, y + 132);
  y += 150;

  if (d.sponsor) {
    ctx.fillStyle = C.surface; ctx.fillRect(0, y, W, 150);
    ctx.fillStyle = C.ink3; ctx.font = font(600, 22);
    const t = "Didukung oleh"; ctx.fillText(t, W / 2 - ctx.measureText(t).width / 2, y + 36);
    const [kim, dna] = await Promise.all([muatGambar("/sponsor-kim.png"), muatGambar("/sponsor-dna.png")]);
    const pasang = (img: HTMLImageElement | null, cx: number) => {
      if (!img) return;
      const hh = 90, ww = (img.width / img.height) * hh;
      ctx.drawImage(img, cx - ww / 2, y + 48, ww, hh);
    };
    pasang(kim, W / 2 - 140); pasang(dna, W / 2 + 140);
  }

  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Gagal membuat gambar"))), "image/png"));
}

/** Bagikan gambar (+ teks pendek) lewat menu bagikan HP; kalau tidak didukung, unduh gambar & salin teks. */
export async function bagikanGambar(blob: Blob, namaFile: string, teks: string) {
  const file = new File([blob], namaFile, { type: "image/png" });
  const nav: any = navigator;
  try { await navigator.clipboard?.writeText(teks); } catch { /* abaikan */ }
  if (nav.canShare && nav.canShare({ files: [file] })) {
    try { await nav.share({ files: [file], text: teks }); return "share"; }
    catch (e: any) { if (e?.name === "AbortError") return "batal"; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = namaFile; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "unduh";
}
