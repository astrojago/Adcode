import { vfs } from "./vfs";
import { basename, dirname, extname, isInside, join, normalize, relative } from "./path";
import { getState, setState, toast, log, type Dialog, type MenuItem, type PanelView, type SidebarView, type Settings } from "./store";
import { editorApi, gotoLine } from "./editor";
import { buildRunCommand } from "./lang";
import { runJs, type RunHandle } from "./runner";
import { exportZip, importZip, download } from "./zip";
import { createProject, seedIfEmpty } from "./templates";
import { installNativeHooks, isNative, mountNativeFolder, defaultNativeRoot, nativeShell, nativeStop, toReal, mountOf } from "./native";

export const isVirtual = (p: string) => p.startsWith("adcode://");
export const VIRTUAL_TITLES: Record<string, string> = {
  "adcode://welcome": "Welcome",
  "adcode://settings": "Settings",
};
export const tabTitle = (p: string) => VIRTUAL_TITLES[p] ?? basename(p);

// ---------- Dialog & menu ----------
export const askPrompt = (o: { title: string; label?: string; value?: string; placeholder?: string; okLabel?: string; validate?: (v: string) => string | null }) =>
  new Promise<string | null>((resolve) =>
    setState({ dialog: { kind: "prompt", title: o.title, label: o.label, value: o.value ?? "", placeholder: o.placeholder, okLabel: o.okLabel, validate: o.validate, resolve } as Dialog }),
  );
export const askConfirm = (o: { title: string; message: string; okLabel: string; altLabel?: string; danger?: boolean }) =>
  new Promise<"ok" | "alt" | null>((resolve) => setState({ dialog: { kind: "confirm", ...o, resolve } }));
export const askNewProject = () =>
  new Promise<{ template: string; name: string } | null>((resolve) => setState({ dialog: { kind: "newproject", resolve } }));
export const openMenu = (x: number, y: number, items: MenuItem[]) => setState({ menu: { x, y, items } });
export const closeMenu = () => setState({ menu: null });

// ---------- UI toggles ----------
export function updateSettings(patch: Partial<Settings>) {
  setState((s) => ({ settings: { ...s.settings, ...patch } }));
}
export function toggleSidebar(view?: SidebarView) {
  setState((s) => ({ sidebarView: view && s.sidebarView !== view ? view : view ? null : s.sidebarView ? null : "explorer" }));
}
export function showSidebar(view: SidebarView) {
  setState({ sidebarView: view });
}
export function togglePanel(view?: PanelView) {
  setState((s) => ({ panel: view ? (s.panel === view ? null : view) : s.panel ? null : "terminal" }));
}
export function openPanel(view: PanelView) {
  setState({ panel: view });
}
export const openPalette = (mode: "files" | "commands" | "line" | "symbols" | "projects", initial?: string) =>
  setState({ palette: { mode, initial } });

// ---------- Workspace ----------
export function openWorkspace(path: string | null) {
  if (path && !vfs.isDir(path)) return toast(`Folder '${path}' tidak ditemukan`, "err");
  setState((s) => ({
    workspace: path,
    selected: path,
    tabs: s.tabs.filter((t) => isVirtual(t) || (path && isInside(path, t))),
    active: s.tabs.includes(s.active ?? "") && (isVirtual(s.active ?? "") || (path && isInside(path, s.active ?? ""))) ? s.active : "adcode://welcome",
    sidebarView: path ? (s.sidebarView ?? "explorer") : s.sidebarView,
  }));
  if (!getState().tabs.includes("adcode://welcome") && !getState().tabs.length) openFile("adcode://welcome");
  if (path) vfs.persist();
}

export async function pickProject() {
  openPalette("projects");
}

export async function newProject() {
  const r = await askNewProject();
  if (!r) return;
  try {
    const dir = createProject(r.template, r.name);
    openWorkspace(dir);
    const first = vfs.walkFiles(dir).find((f) => /(index\.html|main\.\w+|README\.md)$/i.test(f));
    if (first) openFile(first);
    toast(`Project '${basename(dir)}' dibuat`, "ok");
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export async function openNativeFolder() {
  if (!isNative()) return toast("Fitur ini hanya tersedia di aplikasi Tauri (backend Rust)", "err");
  const start = await defaultNativeRoot();
  const real = await askPrompt({ title: "Buka folder dari disk (Rust)", label: "Path absolut", value: start, okLabel: "Buka" });
  if (!real) return;
  try {
    const virt = await mountNativeFolder(real.trim());
    openWorkspace(virt);
    toast(`Folder dibuka: ${real}`, "ok");
  } catch (e) {
    toast(String(e), "err");
  }
}

// ---------- Tabs ----------
let pendingGoto: { path: string; line: number; col: number } | null = null;
export function consumePendingGoto(path: string) {
  if (pendingGoto && pendingGoto.path === path) {
    const p = pendingGoto;
    pendingGoto = null;
    requestAnimationFrame(() => gotoLine(p.line, p.col));
  }
}

export function openFile(path: string, opts: { line?: number; col?: number } = {}) {
  path = isVirtual(path) ? path : normalize(path);
  if (!isVirtual(path) && !vfs.isFile(path)) return toast(`File tidak ditemukan: ${path}`, "err");
  setState((s) => ({
    tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path],
    active: path,
    selected: isVirtual(path) ? s.selected : path,
  }));
  if (opts.line) {
    pendingGoto = { path, line: opts.line, col: opts.col ?? 1 };
    if (editorApi.currentPath === path) consumePendingGoto(path);
  }
}

export function activateTab(path: string) {
  setState((s) => ({ active: path, selected: isVirtual(path) ? s.selected : path }));
}

export function markDirty(path: string, dirty: boolean) {
  const cur = !!getState().dirty[path];
  if (cur === dirty) return;
  setState((s) => {
    const d = { ...s.dirty };
    if (dirty) d[path] = true;
    else delete d[path];
    return { dirty: d };
  });
}

function dropTabState(path: string) {
  editorApi.states.delete(path);
  editorApi.saved.delete(path);
  editorApi.scroll.delete(path);
}

function removeTabs(paths: string[]) {
  setState((s) => {
    const tabs = s.tabs.filter((t) => !paths.includes(t));
    let active = s.active;
    if (active && paths.includes(active)) {
      const idx = s.tabs.indexOf(active);
      active = tabs[Math.min(idx, tabs.length - 1)] ?? null;
    }
    const dirty = { ...s.dirty };
    const diagnostics = { ...s.diagnostics };
    for (const p of paths) {
      delete dirty[p];
      delete diagnostics[p];
    }
    return { tabs, active, dirty, diagnostics };
  });
  paths.forEach(dropTabState);
}

export async function closeTab(path: string, force = false) {
  if (!force && getState().dirty[path]) {
    const r = await askConfirm({
      title: "Simpan perubahan?",
      message: `Perubahan pada '${basename(path)}' akan hilang jika tidak disimpan.`,
      okLabel: "Simpan",
      altLabel: "Jangan Simpan",
    });
    if (!r) return;
    if (r === "ok") saveFile(path);
  }
  removeTabs([path]);
}

export async function closeMany(paths: string[]) {
  const dirty = paths.filter((p) => getState().dirty[p]);
  if (dirty.length) {
    const r = await askConfirm({
      title: "Ada perubahan belum disimpan",
      message: `${dirty.length} file belum disimpan: ${dirty.map(basename).join(", ")}`,
      okLabel: "Simpan Semua",
      altLabel: "Buang",
    });
    if (!r) return;
    if (r === "ok") dirty.forEach((p) => saveFile(p));
  }
  removeTabs(paths);
}

// ---------- Save ----------
function currentText(path: string): string | undefined {
  const st = editorApi.states.get(path);
  return st ? st.doc.toString() : vfs.read(path);
}

export function saveFile(path: string, silent = false) {
  if (isVirtual(path) || !getState().tabs.includes(path)) return;
  const st = editorApi.states.get(path);
  if (!st) return;
  let text = st.doc.toString();
  const { formatOnSave } = getState().settings;
  if (formatOnSave && extname(path) !== "md") {
    const fixed = text.replace(/[ \t]+$/gm, "").replace(/\n*$/, "\n");
    if (fixed !== text && editorApi.currentPath === path && editorApi.view) {
      editorApi.view.dispatch({ changes: { from: 0, to: st.doc.length, insert: fixed } });
      text = fixed;
    } else if (fixed !== text) text = fixed;
  }
  try {
    vfs.write(path, text);
  } catch (e) {
    return toast(String((e as Error).message), "err");
  }
  const cur = editorApi.currentPath === path && editorApi.view ? editorApi.view.state.doc : st.doc;
  editorApi.saved.set(path, cur);
  markDirty(path, cur.toString() !== text);
  if (!silent) toast(`Tersimpan: ${basename(path)}`, "ok");
}

export function saveActive() {
  const a = getState().active;
  if (a && !isVirtual(a)) saveFile(a);
}
export function saveAll() {
  const d = Object.keys(getState().dirty);
  d.forEach((p) => saveFile(p, true));
  if (d.length) toast(`${d.length} file tersimpan`, "ok");
}

const autoTimers = new Map<string, number>();
export function scheduleAutoSave(path: string) {
  if (!getState().settings.autoSave) return;
  window.clearTimeout(autoTimers.get(path));
  autoTimers.set(path, window.setTimeout(() => saveFile(path, true), 900));
}

// ---------- File operations ----------
function targetDir(): string {
  const s = getState();
  const sel = s.selected;
  if (sel && !isVirtual(sel) && vfs.exists(sel)) return vfs.isDir(sel) ? sel : dirname(sel);
  return s.workspace ?? "/";
}

export async function newFile(dir?: string) {
  const base = dir ?? targetDir();
  const name = await askPrompt({
    title: "File baru",
    label: `Di ${relative(getState().workspace ?? "/", base) || "root"}`,
    placeholder: "nama-file.ext (boleh folder/file.ext)",
    okLabel: "Buat",
    validate: (v) => (!v.trim() ? "Nama tidak boleh kosong" : vfs.exists(join(base, v.trim())) ? "Sudah ada" : null),
  });
  if (!name) return;
  try {
    const p = join(base, name.trim());
    vfs.write(p, "");
    openFile(p);
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export async function newFolder(dir?: string) {
  const base = dir ?? targetDir();
  const name = await askPrompt({
    title: "Folder baru",
    placeholder: "nama-folder",
    okLabel: "Buat",
    validate: (v) => (!v.trim() ? "Nama tidak boleh kosong" : vfs.exists(join(base, v.trim())) ? "Sudah ada" : null),
  });
  if (!name) return;
  try {
    vfs.mkdir(join(base, name.trim()));
    setState({ selected: join(base, name.trim()) });
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export async function renameEntry(path: string) {
  const name = await askPrompt({
    title: "Ganti nama",
    value: basename(path),
    okLabel: "Ganti",
    validate: (v) => {
      v = v.trim();
      if (!v) return "Nama tidak boleh kosong";
      if (v.includes("/")) return "Nama tidak boleh mengandung /";
      if (v !== basename(path) && vfs.exists(join(dirname(path), v))) return "Sudah ada";
      return null;
    },
  });
  if (!name || name.trim() === basename(path)) return;
  try {
    vfs.rename(path, join(dirname(path), name.trim()));
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export async function deleteEntry(path: string) {
  const r = await askConfirm({
    title: "Hapus",
    message: `Hapus '${basename(path)}'${vfs.isDir(path) ? " beserta seluruh isinya" : ""}? Tindakan ini tidak bisa dibatalkan.`,
    okLabel: "Hapus",
    danger: true,
  });
  if (r !== "ok") return;
  try {
    vfs.remove(path);
    if (getState().workspace === path) openWorkspace(null);
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export function duplicateEntry(path: string) {
  try {
    const to = join(dirname(path), vfs.uniqueName(dirname(path), basename(path).replace(/(\.[^.]+)?$/, "-copy$1")));
    vfs.copy(path, to);
    if (vfs.isFile(to)) openFile(to);
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export async function moveEntry(from: string, toDir: string) {
  const to = join(toDir, basename(from));
  if (to === from || dirname(from) === toDir) return;
  try {
    vfs.rename(from, to);
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export function copyText(text: string, label = "Disalin") {
  navigator.clipboard?.writeText(text).then(
    () => toast(label, "ok"),
    () => toast("Gagal menyalin", "err"),
  );
}

// ---------- ZIP ----------
export async function doExportZip() {
  const ws = getState().workspace;
  if (!ws) return toast("Buka project terlebih dahulu", "err");
  saveAll();
  try {
    const { blob, count } = await exportZip(ws);
    download(blob, `${basename(ws)}.zip`);
    toast(`${count} entri diekspor`, "ok");
  } catch (e) {
    toast(String((e as Error).message), "err");
  }
}

export function doImportZip() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".zip,application/zip";
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      const { files, dirs, skipped } = await importZip(await f.arrayBuffer());
      const dir = "/" + vfs.uniqueName("/", f.name.replace(/\.zip$/i, "") || "imported");
      vfs.mkdir(dir);
      dirs.forEach((d) => vfs.mkdir(join(dir, d)));
      for (const [rel, c] of Object.entries(files)) vfs.write(join(dir, rel), c);
      openWorkspace(dir);
      toast(`ZIP diimpor${skipped ? ` (${skipped} file biner dilewati)` : ""}`, "ok");
    } catch (e) {
      toast(String((e as Error).message), "err");
    }
  };
  input.click();
}

// ---------- Run ----------
let current: RunHandle | null = null;
export function stopRun() {
  current?.stop();
  if (isNative()) nativeStop().catch(() => undefined);
}

export async function runActive() {
  const s = getState();
  const path = s.active;
  if (!path || isVirtual(path)) return toast("Buka file kode terlebih dahulu", "err");
  const ext = extname(path);
  if (ext === "html" || ext === "htm") {
    saveFile(path, true);
    setState({ previewPath: path });
    return;
  }
  if (s.running) return toast("Masih ada proses berjalan", "err");
  saveFile(path, true);
  openPanel("output");
  const name = basename(path);
  const real = toReal(path);
  if (isNative() && real) {
    const hasCargo = vfs.exists(join(s.workspace ?? "/", "Cargo.toml"));
    const cmd = buildRunCommand(real, hasCargo);
    if (!cmd) return log(`Tidak ada runner untuk .${ext}`, "warn");
    log(`$ ${cmd}`, "info");
    setState({ running: true });
    try {
      const r = await nativeShell(cmd, dirname(real));
      r.stdout.split("\n").forEach((l) => l && log(l));
      r.stderr.split("\n").forEach((l) => l && log(l, "err"));
      log(`[proses selesai dengan kode ${r.exit_code}]`, r.exit_code === 0 ? "ok" : "err");
    } catch (e) {
      log(String(e), "err");
    }
    setState({ running: false });
    return;
  }
  if (ext === "js" || ext === "mjs") {
    log(`▶ node ${name}`, "info");
    setState({ running: true });
    const t0 = performance.now();
    current = runJs(vfs.read(path) ?? "", name, (t, c) => log(t, c as never));
    const code = await current.done;
    current = null;
    log(`[selesai dalam ${(performance.now() - t0).toFixed(0)}ms, kode ${code}]`, code === 0 ? "ok" : "err");
    setState({ running: false });
    return;
  }
  log(`'.${ext}' membutuhkan runtime native.`, "warn");
  log(`Perintah di mesin Anda: ${buildRunCommand(path, false) || "(tidak ada)"}`, "dim");
  log("Pada build Tauri, tombol Run mengeksekusinya lewat backend Rust (run_local_shell).", "dim");
}

// ---------- Editor helpers ----------
export function formatDocument() {
  const v = editorApi.view;
  const path = getState().active;
  if (!v || !path || isVirtual(path)) return;
  const doc = v.state.doc.toString();
  let out = doc;
  if (extname(path) === "json") {
    try {
      out = JSON.stringify(JSON.parse(doc), null, getState().settings.tabSize) + "\n";
    } catch {
      return toast("JSON tidak valid — tidak bisa diformat", "err");
    }
  } else {
    out = doc.replace(/[ \t]+$/gm, "").replace(/\n*$/, "\n");
  }
  if (out === doc) return toast("Sudah rapi");
  v.dispatch({ changes: { from: 0, to: doc.length, insert: out } });
  toast("Dokumen diformat", "ok");
}

// ---------- Sinkronisasi VFS → tab ----------
function wireVfsEvents() {
  vfs.onEvent((e) => {
    const s = getState();
    if (e.type === "remove") {
      const gone = s.tabs.filter((t) => !isVirtual(t) && isInside(e.path, t));
      if (gone.length) removeTabs(gone);
      if (s.workspace && isInside(e.path, s.workspace)) openWorkspace(vfs.isDir(s.workspace) ? s.workspace : null);
    } else if (e.type === "rename") {
      const map = (p: string) => (isInside(e.path, p) ? e.to + p.slice(e.path.length) : p);
      const moved = s.tabs.filter((t) => !isVirtual(t) && isInside(e.path, t));
      for (const old of moved) {
        const nw = map(old);
        if (s.dirty[old]) {
          const st = editorApi.states.get(old);
          if (st) editorApi.states.set(nw, st);
          const sv = editorApi.saved.get(old);
          if (sv) editorApi.saved.set(nw, sv);
          editorApi.states.delete(old);
          editorApi.saved.delete(old);
        } else dropTabState(old);
      }
      setState((st) => {
        const dirty: Record<string, true> = {};
        for (const k of Object.keys(st.dirty)) dirty[map(k)] = true;
        return {
          tabs: st.tabs.map(map),
          active: st.active ? map(st.active) : null,
          selected: st.selected ? map(st.selected) : null,
          workspace: st.workspace ? map(st.workspace) : null,
          dirty,
        };
      });
    } else if (e.type === "write") {
      if (!s.tabs.includes(e.path) || s.dirty[e.path]) return;
      const saved = editorApi.saved.get(e.path);
      if (saved && saved.toString() === vfs.read(e.path)) return;
      dropTabState(e.path);
      if (editorApi.currentPath === e.path) editorApi.reload?.(e.path);
    }
  });
}

export function init() {
  seedIfEmpty();
  installNativeHooks();
  wireVfsEvents();
  const s = getState();
  const tabs = s.tabs.filter((t) => isVirtual(t) || vfs.isFile(t));
  const ws = s.workspace && vfs.isDir(s.workspace) ? s.workspace : null;
  const active = s.active && tabs.includes(s.active) ? s.active : (tabs[tabs.length - 1] ?? null);
  setState({ tabs, active, workspace: ws, selected: ws });
  if (!tabs.length) openFile("adcode://welcome");
}

export { mountOf, currentText };
