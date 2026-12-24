# AdCode

Editor kode ringan bergaya VS Code untuk **Android** & **Linux** berbasis **Rust**, **Tauri v2**, dan **CodeMirror 6**.

Dirancang khusus agar cepat, hemat RAM, dan responsif baik di HP Android maupun netbook/desktop Linux berspesifikasi rendah.

## Fitur Utama & Optimasi Keringanan
- **Ultra-Lightweight Architecture**:
  - **Lazy Language Loading**: 20+ grammar bahasa (`Rust`, `Python`, `JS/TS/JSX/TSX`, `C/C++`, `Go`, `Java`, `Kotlin`, `Dart`, `C#`, `PHP`, `HTML`, `CSS`, `JSON`, `SQL`, `Markdown`, `XML/SVG`, `Shell`, `Ruby`, `Lua`, `YAML`, `TOML`) dimuat *on-demand* hanya saat file terkait dibuka.
  - **Zero-Allocation Keystroke Check**: Pemeriksaan status *dirty* memakai struktur *immutable rope* (`Text.eq`) tanpa alokasi ulang string dokumen setiap ketikan.
  - **Async Non-Blocking Rust Backend**: Pencarian proyek, pemindaian file, SHA-1 Git blob, dan kompresi/ekstraksi ZIP berjalan di *worker thread* (`spawn_blocking`) dengan pencocokan *ASCII case-insensitive* tanpa alokasi heap per baris.
  - **Optimized Release Binary**: Profil rilis Cargo (`opt-level = "s"`, `lto = true`, `codegen-units = 1`, `strip = true`, `panic = "abort"`).
- **Workbench Responsif (Android & Linux)**:
  - **Linux / Layar Lebar (`>= 768px`)**: Sidebar Explorer & Git *docked* di kiri editor (`Ctrl+B` untuk buka/tutup), *middle-click* tutup tab, *horizontal wheel* tab bar, dan panel bawah yang dapat digeser (*resizable*) atau diperbesar.
  - **Android (`< 768px`)**: *Slide-over* Explorer yang otomatis menutup saat memilih file, ditambah *Accessory Keyboard Bar* untuk simbol koding cepat.
- **Built-in Rust Live Server & Markdown Preview**:
  - Mini HTTP server lokal (`127.0.0.1`) murni dengan `std::net` (satu *singleton listener* bebas kebocoran *thread*) untuk live preview proyek HTML/CSS/JS Module, ditambah preview Markdown bawaan tanpa library tambahan.
- **Produktivitas ala VS Code**:
  - **Quick Open & Go to Symbol**: `Ctrl+P` untuk cari file cepat, ketik `@` atau `Ctrl+Shift+O` untuk melompat ke fungsi/struct/class/heading, lengkap dengan navigasi keyboard (`↑`/`↓`/`Enter`).
  - **Command Palette (`Ctrl+Shift+P`)**, **Search in Folder (`Ctrl+Shift+F`)**, **Format Document (`Shift+Alt+F`)**, **Go to Line (`Ctrl+G`)**, dan **Duplicate File**.
  - **Integrated Terminal**: Shell Linux langsung di desktop, serta mode Local `/system/bin/sh` + **Termux Bridge** (lengkap dengan penghentian *process-group* pada tombol **Stop**) di Android.
  - **GitHub Sync (Tanpa Git CLI)**: Deteksi file baru (`U`), berubah (`M`), dan terhapus (`D`) via SHA-1 Git Blob di Rust, serta Commit/Push/Pull langsung lewat GitHub Git Data API.

## Pintasan Keyboard (Linux & Keyboard Fisik Android)
| Pintasan | Aksi |
| --- | --- |
| `Ctrl+P` | Quick Open File |
| `Ctrl+Shift+O` | Go to Symbol (`@`) di File Aktif |
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+Shift+F` | Cari Teks / File di Proyek |
| `Ctrl+B` | Toggle Explorer Sidebar |
| `` Ctrl+` `` | Toggle Integrated Terminal |
| `Ctrl+S` / `Ctrl+Shift+S` | Simpan File / Simpan Semua Tab |
| `Shift+Alt+F` | Format / Rapikan Dokumen |
| `Ctrl+G` | Go to Line |
| `Ctrl+W` / `Alt+W` | Tutup Tab Aktif |
| `F5` | Jalankan File Aktif di Terminal |

## Unduhan
- **Android (ARM64)**: file `.apk` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
- **Linux (x86_64 / Debian / antiX)**: file `.deb` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
