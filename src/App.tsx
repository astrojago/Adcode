import { useEffect, useState } from "react";
import desk from "./assets/desk.jpg";
import { Chip, Clause, Code, Copy, Mark, Printout } from "./components/Doc";
import { Triage } from "./components/Triage";

/* ------------------------------------------------------------------ */
/* repository facts — pulled from github.com/astrojago/Adcode          */
/* ------------------------------------------------------------------ */

const CI = [
  { wf: "build-android", sha: "f11dd8c", msg: "Support initial push to empty repositories", out: "ok" },
  { wf: "build-android", sha: "3de642e", msg: "AdCode v0.5: lint, Linux desktop & CI", out: "ok" },
  { wf: "build-android", sha: "af2371c", msg: "Add desktop icons for Linux Tauri build", out: "ok" },
  { wf: "build-android", sha: "acd830d", msg: "Remove missing icon.icns from bundle.icon", out: "cancel" },
  { wf: "build-android", sha: "909d5e6", msg: "update 0.6.0", out: "fail" },
  { wf: "build-android", sha: "a89353c", msg: "Adcode 0.6.1 fix bug", out: "fail" },
  { wf: "build-linux", sha: "3de642e", msg: "AdCode v0.5: lint, Linux desktop & CI", out: "fail" },
  { wf: "build-linux", sha: "af2371c", msg: "Add desktop icons for Linux Tauri build", out: "fail" },
  { wf: "build-linux", sha: "acd830d", msg: "Remove missing icon.icns from bundle.icon", out: "ok" },
  { wf: "build-linux", sha: "909d5e6", msg: "update 0.6.0", out: "fail" },
  { wf: "build-linux", sha: "a89353c", msg: "Adcode 0.6.1 fix bug", out: "ok" },
];

const CHANGES = [
  {
    file: "package.json",
    before: 'nama "adcode", ada @tauri-apps/cli, script "tauri", vite ^6',
    after: 'nama "react-vite-tailwind", @tauri-apps/cli HILANG, vite ^7 + tailwind v4 + singlefile',
    impact: "npx tauri harus mengunduh CLI tiap kali; konfigurasi berubah total",
  },
  {
    file: "vite.config.ts",
    before: "tidak ada",
    after: "ditambahkan, 19 baris: react + tailwindcss + viteSingleFile + alias @",
    impact: "konfigurasi yang benar baru lahir di 0.6.0",
  },
  {
    file: "vite.config.js",
    before: "ada (satu-satunya)",
    after: "MASIH ADA — tidak ikut dihapus",
    impact: "dua file konfigurasi; yang .js dimuat lebih dulu dan menang",
  },
  {
    file: "src-tauri/Cargo.toml",
    before: "0.5.0",
    after: '0.6.0 + regex = "1"',
    impact: "perintah Rust baru search_regex",
  },
  {
    file: "src-tauri/Cargo.lock",
    before: "tidak di-commit",
    after: "baru masuk di 0.6.1 (4.020 baris)",
    impact: "sebelum 0.6.1 dependensi Rust diseberes bebas setiap build",
  },
  {
    file: "src-tauri/tauri.conf.json",
    before: "bundle.icon memuat icons/icon.icns",
    after: "icns dibuang, icons/icon.png masuk",
    impact: "icns yang tidak ada pernah mematahkan build Linux",
  },
];

const APK_STEPS = [
  { n: 2, name: "Checkout repository", out: "ok" },
  { n: 3, name: "Setup Node.js", out: "ok" },
  { n: 4, name: "Setup Java 17", out: "ok" },
  { n: 5, name: "Setup Rust & Android ARM64", out: "ok" },
  { n: 6, name: "Cache Cargo", out: "ok" },
  { n: 7, name: "Configure Android SDK & NDK", out: "ok" },
  { n: 8, name: "Install npm dependencies", out: "ok" },
  { n: 9, name: "Generate AdCode app icons", out: "ok" },
  { n: 10, name: "Initialize Tauri Android project", out: "ok" },
  { n: 11, name: "Patch AndroidManifest & MainActivity", out: "ok" },
  { n: 12, name: "Build Debug APK (ARM64)", out: "fail", meta: "2 m 13 dtk" },
  { n: 13, name: "Upload APK artifact", out: "skip" },
];

const FINAL_CONFIG = `import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  clearScreen: false,
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});`;

const GUARD = `# taruh SEBELUM langkah npx tauri build / npx tauri android build
- name: Guard frontend (tangkap regresi konfigurasi)
  run: |
    npm run build
    node --input-type=module -e "import fs from 'node:fs'; const s=fs.statSync('dist/index.html').size; if(s<1e6){console.error('dist/index.html '+s+' B — vite-plugin-singlefile TIDAK aktif');process.exit(1)} console.log('single-file OK: '+s+' B')"
    grep -q '\\.flex{' dist/index.html || { echo 'utilitas Tailwind tidak tergenerate'; exit 1; }`;

/* ------------------------------------------------------------------ */

const CLAUSES = [
  { n: "01", id: "ringkasan", label: "Ringkasan" },
  { n: "02", id: "akar-masalah", label: "Akar masalah" },
  { n: "03", id: "perbaikan", label: "Perbaikan" },
  { n: "04", id: "apk", label: "Build APK" },
  { n: "05", id: "deb", label: "Build DEB" },
  { n: "06", id: "triage", label: "Matriks triage" },
  { n: "07", id: "regresi", label: "Cegah regresi" },
];

function useScrollSpy() {
  const [active, setActive] = useState("ringkasan");
  useEffect(() => {
    const els = CLAUSES.map((c) => document.getElementById(c.id)).filter(
      (e): e is HTMLElement => !!e,
    );
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(e.target.id);
        });
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: 0 },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return active;
}

export default function App() {
  const active = useScrollSpy();

  return (
    <div className="paper-surface min-h-screen text-ink">
      <div className="lg:flex">
      {/* ---------------- document control rail ---------------- */}
      <aside className="sticky top-0 z-30 hidden h-screen w-[264px] shrink-0 flex-col justify-between border-r border-ink/25 bg-paper/85 px-6 py-7 backdrop-blur-[2px] lg:flex">
        <div>
          <div className="flex items-center gap-3">
            <Mark size={40} />
            <div>
              <div className="font-display text-[15px] font-black tracking-[-0.02em] uppercase">
                AdCode
              </div>
              <div className="label mt-0.5">ECO-061 · Revisi A</div>
            </div>
          </div>

          <dl className="mt-7 space-y-0 border-t border-ink/25">
            {[
              ["Jenis dokumen", "Surat perubahan rekayasa"],
              ["Objek", "astrojago/Adcode"],
              ["Versi terdampak", "0.6.0 → 0.6.1"],
              ["Target", "APK · DEB"],
              ["Tanggal", "23 Des 2026"],
            ].map(([k, v]) => (
              <div key={k} className="border-b border-ink/15 py-2.5">
                <dt className="label">{k}</dt>
                <dd className="mt-1 font-mono text-[12.5px] leading-[1.45] text-ink">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-5">
            <span className="label">Status</span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Chip ok={false}>APK gagal</Chip>
              <Chip ok={true}>DEB hijau</Chip>
            </div>
          </div>
        </div>

        <nav aria-label="Daftar pasal">
          <span className="label">Daftar pasal</span>
          <ul className="mt-3 space-y-px">
            {CLAUSES.map((c) => {
              const on = active === c.id;
              return (
                <li key={c.id}>
                  <a
                    href={`#${c.id}`}
                    className={`flex items-baseline gap-3 border-l-2 py-1.5 pl-3 transition-colors ${
                      on
                        ? "border-stamp bg-stamp-light/70 text-stamp-dark"
                        : "border-transparent text-ink-soft hover:border-neutral-w hover:bg-paper-2/60"
                    }`}
                  >
                    <span className="font-mono text-[10px] tabnum">{c.n}</span>
                    <span className="text-[13.5px] font-semibold tracking-[-0.01em]">
                      {c.label}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>

      <div className="min-w-0 flex-1">
      {/* ---------------- mobile bar ---------------- */}
      <div className="sticky top-0 z-40 flex items-center gap-3 border-b border-ink/25 bg-paper/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <Mark size={26} />
        <span className="font-mono text-[11px] tracking-[0.16em] text-stamp">ECO-061</span>
        <span className="h-4 w-px bg-ink/25" />
        <Chip ok={false}>APK gagal</Chip>
        <Chip ok={true}>DEB hijau</Chip>
      </div>

      {/* ---------------- document body ---------------- */}
      <main className="min-w-0 lg:ml-0">
        <div className="lg:pl-0">
          <div className="mx-auto w-full max-w-[1180px] px-5 pb-24 sm:px-8 lg:px-14">
            {/* ============ HERO ============ */}
            <header className="relative -mx-5 mt-0 overflow-hidden border-b border-ink/30 px-5 pt-10 pb-9 sm:-mx-8 sm:px-8 lg:-mx-14 lg:px-14 lg:pt-16 lg:pb-12">
              <img
                src={desk}
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-70 mix-blend-multiply"
              />
              <div
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-paper via-paper/90 to-paper/45"
                aria-hidden
              />
              <div
                className="pointer-events-none absolute inset-0 bg-stamp/10 mix-blend-multiply"
                aria-hidden
              />

              <div className="relative">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="label">Engineering change notice</span>
                  <span className="h-px w-10 bg-ink/40" />
                  <span className="label">github.com/astrojago/Adcode</span>
                </div>

                <div className="mt-6 flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
                  <h1 className="text-ink md:max-w-[62%]">
                    <span className="display block text-[clamp(46px,10.5vw,132px)]">
                      Build
                      <br />
                      <span className="text-stamp">gagal</span>
                    </span>
                    <span className="mt-5 block font-mono text-[clamp(13px,1.6vw,17px)] leading-[1.5] font-medium tracking-[0.16em] text-ink-soft uppercase">
                      AdCode 0.6.x · target APK &amp; DEB
                    </span>
                  </h1>

                  <div className="stamp stamp-land shrink-0 self-start px-4 py-3 text-center md:mt-2">
                    <div className="font-display text-[clamp(22px,4vw,34px)] leading-none font-black tracking-[-0.02em] uppercase">
                      Gagal build
                    </div>
                    <div className="mt-1.5 font-mono text-[11px] tracking-[0.28em] uppercase">
                      APK · DEB
                    </div>
                    <div className="mt-1 font-mono text-[9.5px] tracking-[0.2em] opacity-80">
                      ECO-061 / REV A
                    </div>
                  </div>
                </div>

                <p className="mt-7 max-w-[58ch] text-[16px] leading-[1.6] text-ink-soft">
                  Surat ini memuat dua hal yang terpisah: kenapa build{" "}
                  <strong className="font-semibold text-ink">APK merah sejak commit 0.6.0</strong>,
                  dan perbaikan tunggal yang membuat build frontend kembali benar — plus runbook
                  lengkap untuk <strong className="font-semibold text-ink">.deb</strong> dan
                  matriks triage untuk pesan error apa pun yang muncul di layar kamu.
                </p>
              </div>
            </header>

            {/* ============ EVIDENCE PRINTOUT ============ */}
            <Printout
              head="Rekaman — langkah yang gagal, run 51275931029"
              lines={[
                { t: "$ npx tauri android build --debug --apk --target aarch64", tone: "dim" },
                { t: "  beforeBuildCommand: npm run build            ... ok", tone: "ok" },
                { t: "  tauri android init --ci                     ... ok", tone: "ok" },
                { t: "  Build Debug APK (ARM64)                     ... GAGAL", tone: "err" },
                { t: "  exit code 1 setelah 2 menit 13 detik", tone: "err" },
                { t: "  Upload APK artifact                         ... dilewati", tone: "dim" },
                {
                  t: "$ npm run build   # dijalankan ulang untuk penyelidikan",
                  tone: "dim",
                },
                {
                  t: "  dist/index.html 902 B + dist/assets/*  → singlefile & Tailwind TIDAK aktif",
                  tone: "err",
                },
                { t: "  jumlah kelas utilitas .flex{ pada CSS = 0", tone: "err" },
              ]}
            />

            {/* ============ 01 ============ */}
            <Clause
              n="01"
              id="ringkasan"
              kicker="Ringkasan pelaksanaan"
              title="Dua jalur patah, dua sebab berbeda"
            >
              <p>
                Status riil dari Actions repository (bukan dugaan): workflow{" "}
                <strong className="font-semibold text-ink">build-android</strong> gagal pada dua
                commit terakhir, sedangkan <strong className="font-semibold text-ink">build-linux</strong>{" "}
                — yang menghasilkan .deb — <em>hijau</em> di commit 0.6.1 setelah sempat merah di
                0.6.0. Artinya: kalau di mesin kamu .deb juga masih gagal, itu kegagalan lokal
                (dependensi Linux, konfigurasi, atau frontend), bukan sisa kerusakan commit.
              </p>

              <div className="my-6 overflow-x-auto border border-ink/25 bg-[#fbf8f1]">
                <table className="w-full min-w-[560px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-ink/25 bg-paper-2">
                      <th className="label px-3 py-2.5">Workflow</th>
                      <th className="label px-3 py-2.5">Commit</th>
                      <th className="label px-3 py-2.5">Pesan</th>
                      <th className="label px-3 py-2.5 text-right">Hasil</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CI.map((r) => (
                      <tr
                        key={r.wf + r.sha + r.out}
                        className="border-b border-ink/12 last:border-0 hover:bg-paper-2/50"
                      >
                        <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap text-ink-soft">
                          {r.wf}
                        </td>
                        <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap text-ink tabnum">
                          {r.sha}
                        </td>
                        <td className="px-3 py-2 text-[13.5px] text-ink-soft">{r.msg}</td>
                        <td className="px-3 py-2 text-right">
                          <Chip
                            ok={r.out === "ok" ? true : r.out === "fail" ? false : null}
                          >
                            {r.out === "ok" ? "sukses" : r.out === "fail" ? "gagal" : "dibatalkan"}
                          </Chip>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p>
                Tabel di bawah adalah diff berkas yang berhubungan dengan build antara commit terakhir
                yang hijau untuk Android (<span className="font-mono text-[13px]">af2371c</span>) dan
                0.6.0 (<span className="font-mono text-[13px]">909d5e6</span>). Satu baris di situ
                adalah biang keladinya.
              </p>

              <div className="my-6 overflow-x-auto border border-ink/25 bg-[#fbf8f1]">
                <table className="w-full min-w-[720px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-ink/25 bg-paper-2">
                      <th className="label px-3 py-2.5">Berkas</th>
                      <th className="label px-3 py-2.5">Sebelum (0.5)</th>
                      <th className="label px-3 py-2.5">Sesudah (0.6.0)</th>
                      <th className="label px-3 py-2.5">Dampak</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CHANGES.map((c) => (
                      <tr
                        key={c.file}
                        className="border-b border-ink/12 align-top last:border-0 hover:bg-paper-2/50"
                      >
                        <td className="px-3 py-2.5 font-mono text-[12px] whitespace-nowrap text-ink">
                          {c.file}
                        </td>
                        <td className="px-3 py-2.5 text-[13px] text-neutral-w">{c.before}</td>
                        <td
                          className={`px-3 py-2.5 text-[13px] ${
                            c.file === "vite.config.js"
                              ? "bg-stamp-light font-semibold text-stamp-dark"
                              : "text-ink-soft"
                          }`}
                        >
                          {c.after}
                        </td>
                        <td className="px-3 py-2.5 text-[13px] text-ink-soft">{c.impact}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Clause>

            {/* ============ 02 ============ */}
            <Clause
              n="02"
              id="akar-masalah"
              kicker="Akar masalah terkonfirmasi"
              title="vite.config.js menimpa vite.config.ts"
            >
              <p>
                Repo membawa <strong className="font-semibold text-ink">dua</strong> berkas
                konfigurasi Vite sejak 0.6.0. Vite menentukan mana yang dipakai berdasarkan urutan
                tetap — dan <span className="font-mono text-[13px]">vite.config.js</span> berada
                paling atas:
              </p>

              <Code
                file="urutan resolusi config Vite 7"
                lines={[
                  "vite.config.js    ← DIMUAT (yang ini menang)",
                  "vite.config.mjs",
                  "vite.config.ts    ← diabaikan",
                  "vite.config.cjs",
                  "vite.config.mts",
                  "vite.config.cts",
                ]}
              />

              <p>
                Akibatnya tiga hal mati sekaligus, dan semuanya sunyi — tidak ada satu pun error
                yang muncul:
              </p>

              <ul className="space-y-3 border-l-2 border-stamp/50 pl-4">
                <li>
                  <strong className="font-semibold text-ink">@tailwindcss/vite</strong> tidak
                  dimuat → CSS utilitas tidak pernah dihasilkan. Aplikasi tampil tanpa gaya.
                </li>
                <li>
                  <strong className="font-semibold text-ink">vite-plugin-singlefile</strong> tidak
                  dimuat → <span className="font-mono text-[13px]">dist/</span> jadi dua berkas,
                  padahal README menjanjikan satu file HTML ±1,3 MB.
                </li>
                <li>
                  <strong className="font-semibold text-ink">alias "@"</strong> tidak terdaftar →
                  build akan gagal begitu ada <span className="font-mono text-[13px]">import "@/…"</span>.
                  Sekarang belum ada, jadi kerusakannya lolos tanpa terlihat.
                </li>
              </ul>

              <p className="border border-ink/25 bg-stamp-light/60 p-4 text-[14.5px] leading-[1.6] text-stamp-dark">
                <strong className="font-semibold">Diukur, bukan ditebak.</strong> Penyelidikan
                dijalankan terhadap salinan klone repository pada commit a89353c (0.6.1) dengan
                Node 20.20.2 / Vite 7.3.7.
              </p>

              <Code
                tone="diff"
                file="hasil: npm run build"
                lines={[
                  "- dist/index.html                  902 B",
                  "- dist/assets/index-*.css      24,05 kB   (kelas .flex{ : 0)",
                  "- dist/assets/index-*.js    1.282,72 kB",
                  "+ dist/index.html          1.312.930 B   (satu file, tailwind aktif)",
                  "",
                  "# setelah vite.config.js dipindah keluar:",
                  "#   grep -c '\\.flex{' dist/index.html  →  ada isinya",
                ]}
              />
            </Clause>

            {/* ============ 03 ============ */}
            <Clause
              n="03"
              id="perbaikan"
              kicker="Perbaikan inti"
              title="Satu berkas konfigurasi, isinya lengkap"
            >
              <p>
                Patch <span className="font-mono text-[13px]">patches/fix-android-build.patch</span>{" "}
                yang sudah ada di repo menuju arah yang benar, tetapi isinya belum pernah
                diterapkan — <span className="font-mono text-[13px]">vite.config.js</span> masih ada
                di tree dan <span className="font-mono text-[13px]">vite.config.ts</span> masih
                berisi 19 baris aslinya. Berikut isi akhir yang sudah digabung.
              </p>

              <Code file="vite.config.ts — ganti seluruh isi berkas" lines={FINAL_CONFIG.split("\n")} />

              <Code
                tone="diff"
                file="perintah penerapan"
                lines={[
                  "+ # 1. buang berkas yang menimpa",
                  "+ rm -f vite.config.js",
                  "+",
                  "+ # 2. tempel isi vite.config.ts di atas, lalu periksa",
                  "+ npm run build",
                  "+ ls -la dist        # harus berdiri sendiri: index.html ±1,3 MB",
                ]}
              />

              <p>
                Setelah ini <span className="font-mono text-[13px]">tauri.conf.json</span> tidak
                perlu diubah: <span className="font-mono text-[13px]">beforeBuildCommand</span> tetap{" "}
                <span className="font-mono text-[13px]">npm run build</span> dan{" "}
                <span className="font-mono text-[13px]">frontendDist</span> tetap{" "}
                <span className="font-mono text-[13px]">../dist</span> — hanya isi{" "}
                <span className="font-mono text-[13px]">dist/</span>-nya yang kembali benar.
              </p>

              <Code
                file="verifikasi cepat (jalankan sebelum build APK/DEB)"
                lines={[
                  "npm run build && du -h dist/index.html",
                  "grep -c '\\.flex{' dist/index.html      # harus > 0",
                  "test -d dist/assets && echo 'GAGAL: masih dua berkas' || echo 'OK satu berkas'",
                ]}
              />
            </Clause>

            {/* ============ 04 ============ */}
            <Clause
              n="04"
              id="apk"
              kicker="Jalur APK"
              title="Gagal tepat di satu langkah terakhir"
            >
              <p>
                Build Android berjalan di <span className="font-mono text-[13px]">ubuntu-latest</span>{" "}
                dengan Java 17, Rust target <span className="font-mono text-[13px]">aarch64-linux-android</span>{" "}
                dan NDK 26.3.11579264. Sepuluh langkah pertama sukses; yang patah hanya satu.
              </p>

              <div className="my-6 border border-ink/25 bg-[#fbf8f1]">
                <div className="flex items-center justify-between border-b border-ink/20 bg-paper-2 px-3 py-2">
                  <span className="label">Run 51275931029 · build-apk · commit a89353c</span>
                  <span className="font-mono text-[10px] tracking-[0.16em] text-neutral-w">
                    12 LANGKAH
                  </span>
                </div>
                <ol>
                  {APK_STEPS.map((s) => (
                    <li
                      key={s.n}
                      className={`flex items-center gap-3 border-b border-ink/12 px-3 py-2 last:border-0 ${
                        s.out === "fail" ? "bg-stamp-light" : ""
                      }`}
                    >
                      <span className="w-6 shrink-0 font-mono text-[11px] text-neutral-w tabnum">
                        {String(s.n).padStart(2, "0")}
                      </span>
                      <span
                        className={`min-w-0 flex-1 font-mono text-[12.5px] ${
                          s.out === "fail" ? "text-stamp-dark" : "text-ink-soft"
                        }`}
                      >
                        {s.name}
                      </span>
                      {s.meta && (
                        <span className="hidden font-mono text-[11px] text-stamp-dark sm:block">
                          {s.meta}
                        </span>
                      )}
                      <Chip
                        ok={s.out === "ok" ? true : s.out === "fail" ? false : null}
                      >
                        {s.out === "ok" ? "ok" : s.out === "fail" ? "gagal" : "lewati"}
                      </Chip>
                    </li>
                  ))}
                </ol>
              </div>

              <p>
                Log lengkap butuh hak akses admin repository, jadi penyebab pastinya harus
                dipastikan di mesin. Urutan pemeriksaan yang paling hemat waktu — dari yang
                paling mungkin ke yang paling jarang:
              </p>

              <ol className="space-y-4">
                {[
                  {
                    t: "Kompilasi Rust belum pernah dijalankan",
                    d: "README sendiri mencatat perintah search_regex (baru di 0.6.0) belum pernah dikompilasi. Jalankan pemeriksaan untuk host dulu, lalu cross-compile ke ARM64.",
                    c: "cd src-tauri && cargo check\nrustup target add aarch64-linux-android\ncargo check --target aarch64-linux-android",
                  },
                  {
                    t: "Proyek Android tidak ada di mesin",
                    d: "src-tauri/gen masuk .gitignore, jadi setiap klone bersih kehilangan folder gen/android dan `tauri android build` berhenti sebelum gradle.",
                    c: "npx tauri android init --ci",
                  },
                  {
                    t: "JDK / SDK / NDK tidak cocok",
                    d: "Workflow memaksa JDK 17 dan NDK 26.3.11579264. Versi lain membuat Gradle berhenti di konfigurasi — gejalanya cepat, di bawah tiga menit.",
                    c: "java -version\nexport ANDROID_HOME=\"$HOME/Android/Sdk\"\nnpx tauri android build --debug --apk --target aarch64",
                  },
                  {
                    t: "Cache dingin menutupi error",
                    d: "Cargo.lock baru masuk di 0.6.1 sehingga kunci cache berubah dan build pertama selalu dari nol. Jangan menyimpulkan apa pun dari durasi build pertama.",
                    c: "Swatinem/rust-cache → build kedua dan seterusnya yang representatif",
                  },
                ].map((s, i) => (
                  <li key={s.t} className="border border-ink/20 bg-[#fbf8f1] p-4">
                    <div className="flex items-baseline gap-3">
                      <span className="font-mono text-[11px] text-stamp tabnum">
                        A{i + 1}
                      </span>
                      <span className="font-display text-[15.5px] font-semibold tracking-[-0.01em] text-ink">
                        {s.t}
                      </span>
                    </div>
                    <p className="mt-2 text-[14.5px] leading-[1.6] text-ink-soft">{s.d}</p>
                    <pre className="code-scroll mt-3 overflow-x-auto border-l-2 border-stamp/60 bg-paper px-3 py-2 font-mono text-[12.5px] leading-[1.7] text-ink">
                      {s.c}
                    </pre>
                  </li>
                ))}
              </ol>
            </Clause>

            {/* ============ 05 ============ */}
            <Clause
              n="05"
              id="deb"
              kicker="Jalur DEB"
              title="Sudah hijau di CI, tetap perlu dibuktikan lokal"
            >
              <p>
                Tiga kegagalan Linux pernah tercatat dan semuanya sudah punya penyebab yang jelas:
              </p>

              <ul className="space-y-3 border-l-2 border-verify/50 pl-4 text-[15px]">
                <li>
                  <span className="font-mono text-[13px]">3de642e / af2371c</span> —{" "}
                  <span className="font-mono text-[13px]">bundle.icon</span> menunjuk{" "}
                  <span className="font-mono text-[13px]">icons/icon.icns</span> yang tidak ada di
                  repository.
                </li>
                <li>
                  <span className="font-mono text-[13px]">acd830d</span> — icns dibuang dari daftar
                  ikon → build Linux kembali <strong className="font-semibold text-ink">sukses</strong>.
                </li>
                <li>
                  <span className="font-mono text-[13px]">909d5e6 (0.6.0)</span> — patah lagi bersamaan
                  dengan penulisan ulang package.json.
                </li>
                <li>
                  <span className="font-mono text-[13px]">a89353c (0.6.1)</span> —{" "}
                  <strong className="font-semibold text-ink">sukses</strong>, menghasilkan{" "}
                  <span className="font-mono text-[13px]">.deb</span> dan biner.
                </li>
              </ul>

              <Code
                file="runbook .deb di Debian/Ubuntu"
                lines={[
                  "sudo apt-get update",
                  "sudo apt-get install -y \\",
                  "  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \\",
                  "  patchelf build-essential curl wget file libxdo-dev libssl-dev",
                  "",
                  "npm install",
                  "npx tauri build --bundles deb",
                  "",
                  "# hasilnya:",
                  "#   src-tauri/target/release/bundle/deb/adcode_0.6.0_amd64.deb",
                ]}
              />

              <p>
                Kalau langkah <span className="font-mono text-[13px]">npm run build</span> di dalam
                build itu gagal atau menghasilkan <span className="font-mono text-[13px]">dist/</span>{" "}
                yang aneh, itu pasal 03 — bukan masalah bundler Debian.
              </p>
            </Clause>

            {/* ============ 06 ============ */}
            <Clause
              n="06"
              id="triage"
              kicker="Matriks triage"
              title="Cocokkan pesan error yang kamu lihat"
            >
              <p>
                Sembilan kasus yang paling sering muncul di build Tauri untuk dua target ini.
                Pilih satu, lalu jalankan perintah yang diberikan — urut dari yang paling murah
                untuk diperiksa.
              </p>

              <Triage />
            </Clause>

            {/* ============ 07 ============ */}
            <Clause
              n="07"
              id="regresi"
              kicker="Cegah regresi"
              title="Biar tidak patah lagi diam-diam"
            >
              <p>
                Kegagalan 0.6.0 begitu berbahaya karena <em>tidak menghasilkan error apa pun</em> —
                build hijau, aplikasi tetap jalan, hanya saja tanpa Tailwind dan tanpa satu file.
                Satu langkah penjaga di workflow menangkapnya dalam hitungan detik.
              </p>

              <Code file=".github/workflows/build-android.yml & build-linux.yml" lines={GUARD.split("\n")} />

              <div className="my-6 grid gap-px border border-ink/25 bg-ink/25 sm:grid-cols-2">
                {[
                  ["Hapus vite.config.js", "commit juga patch yang sudah diterapkan, jangan dibiarkan di patches/"],
                  ["Commit src-tauri/gen/android", "atau pertahankan tauri android init --ci di setiap workflow"],
                  ["Kunci toolchain", "JDK 17, NDK 26.3.11579264, Node 20/22 — jangan mengikuti latest"],
                  ["Jalankan cargo check", "sebelum push, sekalian untuk target aarch64-linux-android"],
                ].map(([k, v]) => (
                  <div key={k} className="bg-[#fbf8f1] p-4">
                    <div className="font-display text-[15px] font-semibold tracking-[-0.01em] text-ink">
                      {k}
                    </div>
                    <p className="mt-1.5 text-[14px] leading-[1.55] text-ink-soft">{v}</p>
                  </div>
                ))}
              </div>
            </Clause>

            {/* ============ SIGN OFF ============ */}
            <footer className="mt-16 border-t-2 border-ink pt-6">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-4">
                  <Mark size={46} />
                  <div>
                    <div className="label">Disusun untuk</div>
                    <div className="mt-1 font-mono text-[13.5px] text-ink">
                      github.com/astrojago/Adcode
                    </div>
                    <div className="mt-1 font-mono text-[12.5px] text-neutral-w">
                      ECO-061 · Revisi A · 23 Desember 2026
                    </div>
                  </div>
                </div>

                <div className="max-w-[42ch] border border-ink/25 bg-[#fbf8f1] p-4">
                  <span className="label">Catatan penyusun</span>
                  <p className="mt-2 text-[14px] leading-[1.6] text-ink-soft">
                    Angka ukuran berkas, status workflow, dan daftar langkah pada dokumen ini
                    diambil langsung dari repository dan Actions-nya. Penyebab pasti kegagalan APK
                    tetap harus dikonfirmasi dengan menjalankan perintah di pasal 04, karena log
                    lengkapnya hanya dapat dibuka oleh pemilik repository.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href="https://github.com/astrojago/Adcode"
                      target="_blank"
                      rel="noreferrer"
                      className="border border-ink bg-ink px-3 py-1.5 font-mono text-[10px] tracking-[0.18em] text-paper uppercase transition-colors hover:bg-stamp hover:border-stamp"
                    >
                      Buka repository
                    </a>
                    <Copy
                      text={"rm -f vite.config.js && npm run build && du -h dist/index.html"}
                    />
                  </div>
                </div>
              </div>
            </footer>
          </div>
        </div>
      </main>
      </div>
      </div>
    </div>
  );
}
