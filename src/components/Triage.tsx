import { useState } from "react";
import { Copy } from "./Doc";

type Row = {
  code: string;
  target: "APK" | "DEB" | "KEDUA";
  cause: string;
  fix: string;
  cmd?: string;
};

const ROWS: Row[] = [
  {
    code: "error: android project not found, run `tauri android init`",
    target: "APK",
    cause:
      "Folder src-tauri/gen tidak ikut ter-commit (ada di .gitignore), jadi proyek Android tidak ada di mesin baru atau setelah clone bersih.",
    fix: "Generate ulang proyek Android dari tauri.conf.json. Perintah --ci tidak menampilkan prompt, aman dipakai di CI.",
    cmd: "npx tauri android init --ci",
  },
  {
    code: "failed to run beforeBuildCommand: `npm run build`",
    target: "KEDUA",
    cause:
      "Frontend gagal dibangun, sehingga dist/index.html tidak pernah terbentuk. Penyebab terkonfirmasi: vite.config.js menimpa vite.config.ts (lihat pasal 02).",
    fix: "Hapus vite.config.js, gabungkan isinya ke vite.config.ts, lalu jalankan npm run build sendiri dulu sampai hijau.",
    cmd: "rm vite.config.js && npm run build && ls -la dist",
  },
  {
    code: "The `frontendDist` configuration is set to `../dist` but this folder doesn't exist",
    target: "KEDUA",
    cause:
      "Build frontend belum dijalankan atau outDir terbaca folder lain, sehingga Tauri tidak menemukan aset yang mau dibungkus.",
    fix: "Bangun frontend dulu. Kalau ukurannya masih di bawah ~1 MB, berarti vite-plugin-singlefile tidak aktif.",
    cmd: "npm run build && du -h dist/index.html",
  },
  {
    code: "error: linking with `aarch64-linux-android-clang` failed: not found",
    target: "APK",
    cause:
      "Target Rust Android belum terpasang atau linker NDK belum terbaca cargo/tauri. Sering muncul di mesin yang baru pertama kali build APK.",
    fix: "Pasang target, tentukan NDK, lalu cek dulu kompilasinya sebelum membangun APK penuh.",
    cmd: "rustup target add aarch64-linux-android\ncd src-tauri && cargo check --target aarch64-linux-android",
  },
  {
    code: "SDK location not found. Define a valid SDK location with an ANDROID_HOME",
    target: "APK",
    cause:
      "Gradle tidak menemukan Android SDK. Di CI env-nya sudah diatur; di lokal belum tentu.",
    fix: "Arahkan ANDROID_HOME ke SDK, lalu verifikasi dari sisi Gradle juga.",
    cmd: 'export ANDROID_HOME="$HOME/Android/Sdk"\nexport ANDROID_SDK_ROOT="$ANDROID_HOME"\nnpx tauri android build --debug --apk --target aarch64',
  },
  {
    code: "Unsupported class file major version / Gradle requires JDK 17",
    target: "APK",
    cause:
      "JDK yang aktif bukan 17. Workflow resmi memakai Temurin 17; versi lain membuat Gradle berhenti sebelum cargo jalan.",
    fix: "Kunci JAVA_HOME ke JDK 17, lalu cek versinya.",
    cmd: "java -version\nexport JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64",
  },
  {
    code: "The icon `icons/icon.png` doesn't exist / icon is too small",
    target: "KEDUA",
    cause:
      "Daftar bundle.icon menunjuk berkas yang tidak ada atau terlalu kecil. Ini pernah benar-benar terjadi: icons/icon.icns hilang dan mematahkan build Linux (commit acd830d).",
    fix: "Generate ulang seluruh ikon dari satu sumber 1024×1024, lalu pastikan daftar di tauri.conf.json hanya menunjuk berkas yang ada.",
    cmd: "npx tauri icon src-tauri/app-icon.png\nls -la src-tauri/icons",
  },
  {
    code: "error: could not compile `adcode` (lib) due to 1 previous error",
    target: "KEDUA",
    cause:
      "Kode Rust di src-tauri tidak lolos kompilasi. README sendiri mencatat perintah search_regex belum pernah dikompilasi di lingkungan pengembangan.",
    fix: "Periksa dulu di host, baru cross-compile. Pesan error-nya akan menunjuk baris persisnya.",
    cmd: "cd src-tauri && cargo check && cargo clippy -- -D warnings",
  },
  {
    code: "dpkg-deb: error: ... / failed to bundle project for Debian",
    target: "DEB",
    cause:
      "Paket dependensi Linux belum lengkap, atau bundler gagal menyusun .deb. Workflow resmi memasang daftar paket ini sebelum build.",
    fix: "Pasang dependensi webkit2gtk 4.1 + librsvg + patchelf, baru build ulang.",
    cmd: "sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf build-essential libxdo-dev libssl-dev\nnpx tauri build --bundles deb",
  },
];

export function Triage() {
  const [active, setActive] = useState(0);
  const row = ROWS[active];

  return (
    <div className="my-6 border border-ink/25 bg-[#fbf8f1]">
      <div className="flex items-center justify-between gap-3 border-b border-ink/20 bg-paper-2 px-3 py-2">
        <span className="label">Pilih pesan error yang muncul di layar</span>
        <span className="font-mono text-[10px] tracking-[0.16em] text-neutral-w tabnum">
          {ROWS.length} KASUS
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* case list */}
        <ul className="divide-y divide-ink/15 border-b border-ink/20 md:border-b-0 md:border-r">
          {ROWS.map((r, i) => {
            const on = i === active;
            return (
              <li key={r.code}>
                <button
                  type="button"
                  onClick={() => setActive(i)}
                  aria-pressed={on}
                  className={`flex w-full items-start gap-3 px-3 py-3 text-left transition-colors ${
                    on ? "bg-stamp-light" : "hover:bg-paper-2/70"
                  }`}
                >
                  <span
                    className={`mt-[3px] h-2 w-2 shrink-0 ${
                      on ? "bg-stamp" : "bg-neutral-w/50"
                    }`}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block font-mono text-[12px] leading-[1.5] break-words ${
                        on ? "text-stamp-dark" : "text-ink-soft"
                      }`}
                    >
                      {r.code}
                    </span>
                    <span className="mt-1.5 inline-block border border-neutral-w/50 px-1.5 py-[1px] font-mono text-[9px] tracking-[0.14em] text-neutral-w">
                      {r.target}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {/* verdict */}
        <div className="p-4">
          <span className="label">Penyebab</span>
          <p className="mt-2 text-[14.5px] leading-[1.6] text-ink-soft">{row.cause}</p>

          <span className="label mt-5 block">Perbaikan</span>
          <p className="mt-2 text-[14.5px] leading-[1.6] text-ink-soft">{row.fix}</p>

          {row.cmd && (
            <div className="mt-4 border border-ink/20 bg-paper">
              <div className="flex items-center justify-between border-b border-ink/15 px-3 py-1.5">
                <span className="label">Perintah</span>
                <Copy text={row.cmd} compact />
              </div>
              <pre className="code-scroll overflow-x-auto px-3 py-3 font-mono text-[12.5px] leading-[1.7] text-ink">
                {row.cmd}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
