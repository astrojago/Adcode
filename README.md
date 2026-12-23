# AdCode 0.6 — editor kode ringan ala VS Code

Pengembangan dari [astrojago/Adcode](https://github.com/astrojago/Adcode): tampilan & alur kerja dibuat semirip
VS Code, tetapi tetap kecil. **Rust (Tauri)** di belakang, **CodeMirror 6 + React** di depan. Tidak memakai Monaco.

## Fitur

| Area | Isi |
|---|---|
| Layout | Title bar + menu, Activity bar, Sidebar (resizable), Tab, Breadcrumbs, Panel bawah (resizable), Status bar |
| Editor | CodeMirror 6, 20+ bahasa, tema Dark+/Light+, minimap kanvas, multi-cursor, fold, bracket match/auto-close, autocomplete, find/replace, lint sintaks (garis bergelombang + panel Problems), word wrap, whitespace |
| Explorer | Tree + drag-and-drop, klik kanan (new/rename/delete/duplicate/copy path), F2/Del, dekorasi git & error, **Outline** simbol (Rust, Python, JS/TS, Go, Java, C/C++, Markdown, CSS, HTML) |
| Palette | `Ctrl+P` file (fuzzy), `Ctrl+Shift+P` perintah, `:` ke baris, `@` ke simbol, pemilih project |
| Pencarian | Cari di project: case / whole-word / regex / filter file / ganti semua. Di mode native memakai Rust (`search_regex`) |
| Source Control | Init, perubahan (M/U/D), **diff** HEAD↔working tree, commit, discard, riwayat — berbasis snapshot lokal |
| Terminal | Mini-shell: `ls cd cat echo mkdir rm mv cp tree grep find head tail wc sort uniq git node code …`, pipe, redirect `> >>`, `&&`, `;`, glob, Tab-complete, riwayat. Di Tauri, perintah lain diteruskan ke shell asli |
| Run | `F5`: JS dijalankan di Web Worker (bisa di-stop, timeout 10 dtk, top-level `await`), HTML → preview live (CSS/JS lokal di-inline, `console.*` masuk Output). Di Tauri: python, cargo, gcc, go, dll. lewat Rust |
| Proyek | Template Web / JS / Python / Rust / kosong, Ekspor & Impor **ZIP** (tanpa library) |
| Mobile | Layout responsif, sidebar overlay, baris tombol pintas (Tab, `{}`, `()`, panah, undo/redo) |

## Shortcut utama

`Ctrl+P` buka file · `Ctrl+Shift+P`/`F1` perintah · `Ctrl+S` simpan · `Ctrl+Alt+S` simpan semua · `Ctrl+B` sidebar ·
`Ctrl+J` panel · ``Ctrl+` `` terminal · `Ctrl+Shift+F` cari di project · `Ctrl+Shift+E` explorer · `Ctrl+Shift+G` git ·
`Ctrl+G` ke baris · `Ctrl+Shift+O` ke simbol · `Ctrl+/` komentar · `Alt+↑/↓` pindah baris · `Ctrl+D` pilih berikutnya ·
`F5` jalankan · `Ctrl+Shift+V` preview HTML · `Ctrl+,` settings · `Alt+W` tutup tab · `Alt+Z` word wrap

## Kenapa ringan?

- **Satu file HTML** (`vite-plugin-singlefile`), ±1,3 MB mentah / ±440 KB gzip, dengan semua bahasa & fitur.
- Tidak ada Redux/Zustand/Monaco/xterm/isomorphic-git/JSZip: store (±40 baris), terminal, git, diff, ZIP, minimap ditulis sendiri.
- Ikon `lucide-react` di-tree-shake; bahasa minor memakai *legacy modes* CodeMirror yang sangat kecil.
- Render hanya lewat `useSyncExternalStore` + selector sempit; satu `EditorView` dipakai semua tab (state per-tab disimpan terpisah → undo history tetap).
- Rust untuk pekerjaan berat: walk direktori, pencarian regex, shell, ZIP.

## Struktur

```
src/
  lib/        vfs · store · actions · editor · lang · shell · git · zip · runner · native · commands
  components/ ActivityBar · Sidebar · Explorer · SearchView · GitView · Tabs · Editor · Minimap · Panel · Palette · …
src-tauri/    backend Rust (Tauri v2) — perintah file, shell, ZIP, git-blob, search_regex (baru)
```

Mode web memakai **VFS** di memori yang disimpan ke `localStorage`. Mode Tauri otomatis aktif bila
`window.__TAURI_INTERNALS__` ada: `File → Buka Folder dari Disk (Rust)` memuat folder nyata ke VFS, dan setiap
tulis/hapus/rename diteruskan ke Rust (`write_file`, `delete_entry`, `rename_entry`, …).

## Menjalankan

```bash
npm install
npm run dev            # web
npm run build          # -> dist/index.html (satu file)

# aplikasi desktop/Android (butuh toolchain Rust + Tauri CLI)
npm i -D @tauri-apps/cli
npx tauri dev
npx tauri build
```

> Catatan: `search_regex` (Rust) belum dikompilasi di lingkungan pengembangan ini — jalankan `cargo check` di `src-tauri/` untuk memastikan.
