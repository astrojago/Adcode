# AdCode

Editor kode ringan lintas platform (Android & Linux) berbasis **Rust**, **Tauri v2**, dan **CodeMirror 6**.

## Yang Baru di v0.6.0
- **Layout Explorer Responsif**: File Explorer selalu *docked* di samping kiri pada layar Linux/Desktop (`>= 768px`) dan otomatis bersembunyi saat mengetik/memilih file di HP Android (`< 768px`).
- **Ukuran Window Netbook-Friendly**: Default window Linux disesuaikan menjadi `960x560` (nyaman di layar `1024x600`).
- **Built-in Rust Live Server**: Mini HTTP server lokal (`start_live_server`) di `127.0.0.1` menggunakan `std::net` murni (tanpa crate tambahan) untuk preview web lokal.
- **Preview Gambar & Proteksi File Biner**: File gambar (`.png`, `.jpg`, `.webp`, `.gif`, `.svg`, `.ico`) langsung tampil di overlay preview; file biner (`.zip`, `.apk`, `.deb`, `.wasm`, dll.) diblokir agar editor tidak lag.
- **Guard Data & Upgrade Git**:
  - Peringatan saat membuka folder induk agar sub-proyek tidak tercampur saat Git Push.
  - Konfirmasi simpan otomatis (`Save All`) jika masih ada tab yang belum disimpan saat berpindah workspace.
  - Deteksi file terhapus (`D`) pada `scanGitStatus()`.
- **CI/CD Auto-Release**: Push tag `v*` otomatis membangun APK ARM64 & `.deb` Linux x86_64 dan menerbitkannya di halaman GitHub Releases.

## Unduhan
- **Android (ARM64)**: file `.apk` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
- **Linux (x86_64 / Debian/antiX)**: file `.deb` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
