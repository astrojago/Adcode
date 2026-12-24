# AdCode

Editor kode ringan bergaya **VS Code Modern** untuk **Android** & **Linux** berbasis **Rust**, **Tauri v2**, dan **CodeMirror 6**.

Dirancang khusus agar tampil sekelas VS Code (Dark Modern & Light Modern) namun tetap sangat cepat, hemat RAM, dan responsif baik di HP Android maupun netbook/desktop Linux berspesifikasi rendah.

## Tampilan & Fitur Baru Bergaya VS Code
- **Tema VS Code "Dark Modern" & "Light Modern"**: Palet warna editor, syntax highlighting, status bar, tab strip, dan scrollbar tipis khas VS Code Modern tanpa library tema eksternal.
- **Activity Bar & Command Center (Desktop/Linux `>= 768px`)**:
  - **Activity Bar** di sisi kiri untuk berpindah cepat antara **Explorer**, **Search**, **Source Control (Git)**, **Outline**, **Run & Terminal**, **Command Palette**, dan **Settings**.
  - **Command Center** di titlebar tengah untuk akses instan ke Quick Open (`Ctrl+P`), simbol (`@`), baris (`:baris`), maupun perintah (`>`).
  - **2-Column Welcome Screen** lengkap dengan daftar *Recent Workspaces* dan kartu *Keyboard Shortcuts*.
- **Badge Ikon Bahasa & Tab Interaktif**:
  - Ikon tipe file berwarna (`RS`, `PY`, `JS`, `TS`, `<>`, `#`, `{}`, `MD`, `GO`, `C+`, `$`, dll.) berbasis CSS murni (0 font tambahan) di Explorer, Tab Bar, dan Quick Open.
  - **Drag & Drop Reorder Tabs**, *middle-click* tutup tab, indikator *dirty dot* yang berubah menjadi tombol `×` saat *hover*, serta **Reopen Closed Tab (`Ctrl+Shift+T`)**.
  - **Breadcrumbs Interaktif**: Klik segmen folder untuk membuka posisinya di Explorer, atau klik nama file untuk melompat ke simbol (`@`).
- **Panel Outline & Explorer Tools**:
  - Tab sidebar **OUTLINE** dengan filter real-time untuk melihat daftar fungsi, struct, class, konstanta, dan heading Markdown beserta nomor barisnya.
  - Tombol **Collapse All Folders** dan **Reveal Active File** di toolbar Explorer.
- **Fitur Produktivitas & Refactoring Baru**:
  - **Search & Replace Lintas Proyek (Rust)**: Ganti teks di seluruh proyek atau subfolder terpilih secara instan dari modal Search (`replace_in_workspace`), otomatis menyegarkan tab yang terbuka.
  - **Auto-Detect Local Git Info (Rust)**: Membaca `.git/HEAD` dan `.git/config` secara otomatis untuk menampilkan branch aktif (`⎇ branch`) di Status Bar dan mengisi slug repo GitHub tanpa konfigurasi manual.
  - **Multi-Cursor & Manipulasi Baris**: `Ctrl+D` (*Select Next Occurrence*), `Alt+↑/↓` (*Move Line*), `Shift+Alt+↑/↓` (*Copy Line*), `Ctrl+Shift+K` (*Delete Line*), `Ctrl+/` (*Toggle Comment*).
  - **Zen Mode (`Alt+Z`) & Zoom (`Ctrl+=` / `Ctrl+-` / `Ctrl+0`)**: Mode fokus layar penuh bebas distraksi dan pengaturan ukuran font cepat.
  - **Status Bar Interaktif & Save Hooks**: Klik `Spaces: 2/4` untuk ganti indentasi, klik `LF/CRLF` untuk konversi akhir baris, info jumlah karakter terseleksi/multi-cursor, serta pengaturan *Trim Trailing Whitespace*, *Insert Final Newline*, dan *Render Whitespace*.

## Arsitektur Ultra-Ringan
- **Lazy Language Loading**: 20+ grammar bahasa dimuat *on-demand* hanya saat file dibuka.
- **Zero-Allocation Keystroke Check**: Pemeriksaan status *dirty* menggunakan *immutable rope* (`Text.eq`) tanpa menyalin string dokumen setiap ketikan.
- **Async Non-Blocking Rust Backend**: Operasi I/O dijalankan di *worker thread* (`spawn_blocking`) dengan profil rilis hemat ukuran (`opt-level = "s"`, `lto = true`, `codegen-units = 1`, `strip = true`, `panic = "abort"`).
- **Built-in Rust Live Server & Markdown Preview**: Mini HTTP server lokal (`std::net`) untuk live preview HTML/CSS/JS Module, serta preview Markdown bawaan.

## Pintasan Keyboard (Linux & Keyboard Fisik Android)
| Pintasan | Aksi |
| --- | --- |
| `Ctrl+P` | Quick Open (`nama file`, `@simbol`, `:baris`, `>perintah`) |
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+Shift+O` | Go to Symbol (`@`) di File Aktif |
| `Ctrl+Shift+F` | Search & Replace di Proyek |
| `Ctrl+Shift+E` / `Ctrl+Shift+G` | Buka Explorer / Source Control |
| `Ctrl+B` | Toggle Sidebar |
| `` Ctrl+` `` | Toggle Integrated Terminal |
| `Ctrl+Shift+T` | Buka Kembali Tab yang Ditutup (*Reopen Closed Tab*) |
| `Ctrl+D` | Pilih Kemunculan Berikutnya (*Multi-Cursor*) |
| `Alt+↑` / `Alt+↓` | Pindahkan Baris ke Atas / Bawah |
| `Shift+Alt+↑` / `Shift+Alt+↓` | Duplikasi Baris ke Atas / Bawah |
| `Ctrl+Shift+K` | Hapus Baris |
| `Ctrl+S` / `Ctrl+Shift+S` | Simpan File / Simpan Semua Tab |
| `Shift+Alt+F` | Format / Rapikan Dokumen |
| `Ctrl+G` | Go to Line |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom In / Zoom Out / Reset Zoom |
| `Alt+Z` | Toggle Zen Mode |
| `Ctrl+,` | Buka Pengaturan (*Settings*) |
| `F5` | Jalankan File Aktif di Terminal |

## Unduhan
- **Android (ARM64)**: file `.apk` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
- **Linux (x86_64 / Debian / antiX)**: file `.deb` di halaman [Releases](https://github.com/astrojago/Adcode/releases)
