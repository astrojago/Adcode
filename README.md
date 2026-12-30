# AdCode

Editor kode ringan lintas platform (Android & Linux) berbasis **Rust**, **Tauri v2**, dan **CodeMirror 6**.

## Fitur AI Live Coding (P0–P4)
- **True SSE Streaming**: Output AI ditampilkan langsung per frame (`requestAnimationFrame`) saat chunk tiba dari provider, tanpa animasi ketik buatan yang melambat.
- **3 Mode Kerja**:
  - **Sisipkan**: Menyisipkan kode di kursor atau mengganti teks yang sedang diseleksi.
  - **Tulis Ulang**: Menulis ulang seluruh isi file aktif.
  - **Ask**: Bertanya atau diskusi kode langsung di panel **Output** tanpa mengubah isi file.
- **Preview Diff, Apply/Discard & Revert**: Perubahan mode *Sisipkan* dan *Tulis Ulang* selalu tampil di kotak preview diff terlebih dahulu. Validasi otomatis memastikan target file belum berubah sebelum tombol **Apply** diterapkan, serta tersedia tombol **Revert** untuk rollback.
- **Proteksi Request & Keamanan**: Isolasi `requestId` agar request lama/dibatalkan tidak menimpa editor, timeout koneksi/idle/total, sanitasi log agar API key tidak pernah tampil di output, serta dukungan tombol **Stop** kapan saja.
- **Preset Provider OpenAI-Compatible Gratis**: Mendukung Gemini, Groq, OpenRouter, dan endpoint Custom OpenAI-compatible, lengkap dengan pengaturan **Batas Output Token (`max_tokens`)**.
- **Riwayat AI Per Workspace**: Menyimpan hingga 25 prompt terakhir secara lokal per workspace (sudah disanitasi tanpa API key) dan bisa diklik untuk dipakai ulang.
- **Responsif untuk HP Android**: Deteksi otomatis keyboard virtual (`visualViewport`) agar kotak diff memadat dan input prompt, tombol Stop/Gas, serta editor tetap terlihat saat mengetik. Editor juga tetap bisa dibaca/digulir saat AI sedang streaming.

### Batasan Diketahui
- Jika provider atau proxy jaringan tidak mengirim `text/event-stream`, AdCode otomatis jatuh ke fallback respons JSON penuh (muncul sekaligus setelah selesai).
- API key disimpan lokal di perangkat (tidak ikut ter-push ke GitHub).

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

## Pengembangan & Pengujian
```bash
npm install
npm test        # Menjalankan unit test modul AI (SSE parser, fence stripper, diff, sanitasi)
npm run build   # Build frontend produksi (Vite)
```

## Unduhan & Pelaporan Bug
- **Android (ARM64)**: file `.apk` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
- **Linux (x86_64 / Debian/antiX)**: file `.deb` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
- **Lapor Bug**: Sertakan perangkat (Android/Linux), provider/model AI yang dipakai, mode (*Sisipkan*/*Tulis Ulang*/*Ask*), dan pesan error dari panel **Output** (pastikan tidak menyertakan API key).
