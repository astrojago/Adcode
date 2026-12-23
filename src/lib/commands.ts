import { openSearchPanel, closeSearchPanel, selectNextOccurrence } from "@codemirror/search";
import {
  undo, redo, toggleComment, copyLineDown, moveLineUp, moveLineDown, deleteLine, selectAll, indentMore, indentLess,
} from "@codemirror/commands";
import { foldAll, unfoldAll } from "@codemirror/language";
import { editorApi } from "./editor";
import { getState, setState, toast } from "./store";
import * as A from "./actions";
import * as git from "./git";
import { vfs } from "./vfs";
import { isNative } from "./native";
import { clearTerm } from "./shell";

export interface Command {
  id: string;
  label: string;
  shortcut?: string; // "Mod+Shift+P"
  run: () => void;
  when?: () => boolean;
}

const view = () => editorApi.view;
const hasEditor = () => {
  const a = getState().active;
  return !!a && !A.isVirtual(a) && !!editorApi.view;
};
const ed = (fn: (v: NonNullable<typeof editorApi.view>) => unknown) => () => {
  const v = view();
  if (v && hasEditor()) {
    fn(v);
    v.focus();
  }
};

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export function fmtShortcut(s?: string) {
  if (!s) return "";
  return s
    .split("+")
    .map((k) => (k === "Mod" ? (isMac ? "⌘" : "Ctrl") : k === "Alt" && isMac ? "⌥" : k === "Shift" && isMac ? "⇧" : k))
    .join(isMac ? "" : "+");
}

const toggle = (k: "wordWrap" | "minimap" | "lineNumbers" | "autoSave" | "renderWhitespace") => () =>
  A.updateSettings({ [k]: !getState().settings[k] });

export const COMMANDS: Command[] = [
  // File
  { id: "file.new", label: "File: File Baru", shortcut: "Alt+N", run: () => A.newFile() },
  { id: "file.newFolder", label: "File: Folder Baru", run: () => A.newFolder() },
  { id: "file.newProject", label: "File: Project Baru…", run: () => A.newProject() },
  { id: "file.openProject", label: "File: Buka Project…", shortcut: "Mod+O", run: () => A.openPalette("projects") },
  { id: "file.openNative", label: "File: Buka Folder dari Disk (Rust)…", run: () => A.openNativeFolder(), when: isNative },
  { id: "file.save", label: "File: Simpan", shortcut: "Mod+S", run: () => A.saveActive() },
  { id: "file.saveAll", label: "File: Simpan Semua", shortcut: "Mod+Alt+S", run: () => A.saveAll() },
  { id: "file.close", label: "File: Tutup Editor", shortcut: "Alt+W", run: () => { const a = getState().active; if (a) A.closeTab(a); } },
  { id: "file.closeAll", label: "File: Tutup Semua Editor", run: () => A.closeMany(getState().tabs) },
  { id: "file.closeFolder", label: "File: Tutup Folder", run: () => A.openWorkspace(null) },
  { id: "file.autoSave", label: "File: Toggle Auto Save", run: toggle("autoSave") },
  { id: "file.exportZip", label: "File: Ekspor Project sebagai ZIP", run: () => A.doExportZip() },
  { id: "file.importZip", label: "File: Impor ZIP sebagai Project…", run: () => A.doImportZip() },
  // Edit
  { id: "edit.undo", label: "Edit: Undo", shortcut: "Mod+Z", run: ed((v) => undo(v)) },
  { id: "edit.redo", label: "Edit: Redo", shortcut: "Mod+Shift+Z", run: ed((v) => redo(v)) },
  { id: "edit.find", label: "Edit: Cari di File", shortcut: "Mod+F", run: ed((v) => openSearchPanel(v)) },
  { id: "edit.replace", label: "Edit: Cari & Ganti di File", shortcut: "Mod+H", run: ed((v) => openSearchPanel(v)) },
  { id: "edit.closeFind", label: "Edit: Tutup Panel Cari", run: ed((v) => closeSearchPanel(v)) },
  { id: "edit.selectNext", label: "Edit: Pilih Kemunculan Berikutnya", shortcut: "Mod+D", run: ed((v) => selectNextOccurrence(v)) },
  { id: "edit.comment", label: "Edit: Toggle Komentar Baris", shortcut: "Mod+/", run: ed((v) => toggleComment(v)) },
  { id: "edit.dup", label: "Edit: Duplikat Baris", shortcut: "Shift+Alt+↓", run: ed((v) => copyLineDown(v)) },
  { id: "edit.moveUp", label: "Edit: Pindah Baris ke Atas", shortcut: "Alt+↑", run: ed((v) => moveLineUp(v)) },
  { id: "edit.moveDown", label: "Edit: Pindah Baris ke Bawah", shortcut: "Alt+↓", run: ed((v) => moveLineDown(v)) },
  { id: "edit.delLine", label: "Edit: Hapus Baris", shortcut: "Mod+Shift+K", run: ed((v) => deleteLine(v)) },
  { id: "edit.indent", label: "Edit: Indent", run: ed((v) => indentMore(v)) },
  { id: "edit.outdent", label: "Edit: Outdent", run: ed((v) => indentLess(v)) },
  { id: "edit.selectAll", label: "Edit: Pilih Semua", shortcut: "Mod+A", run: ed((v) => selectAll(v)) },
  { id: "edit.format", label: "Edit: Format Dokumen", shortcut: "Shift+Alt+F", run: () => A.formatDocument() },
  // View
  { id: "view.commands", label: "View: Command Palette…", shortcut: "Mod+Shift+P", run: () => A.openPalette("commands") },
  { id: "view.quickOpen", label: "Go: Buka File Cepat…", shortcut: "Mod+P", run: () => A.openPalette("files") },
  { id: "view.gotoLine", label: "Go: Ke Baris…", shortcut: "Mod+G", run: () => hasEditor() && A.openPalette("line") },
  { id: "view.gotoSymbol", label: "Go: Ke Simbol di File…", shortcut: "Mod+Shift+O", run: () => hasEditor() && A.openPalette("symbols") },
  { id: "view.sidebar", label: "View: Toggle Sidebar", shortcut: "Mod+B", run: () => A.toggleSidebar() },
  { id: "view.explorer", label: "View: Explorer", shortcut: "Mod+Shift+E", run: () => A.toggleSidebar("explorer") },
  { id: "view.search", label: "View: Cari di Project", shortcut: "Mod+Shift+F", run: () => A.showSidebar("search") },
  { id: "view.git", label: "View: Source Control", shortcut: "Ctrl+Shift+G", run: () => A.toggleSidebar("git") },
  { id: "view.terminal", label: "View: Toggle Terminal", shortcut: "Ctrl+`", run: () => A.togglePanel("terminal") },
  { id: "view.panel", label: "View: Toggle Panel", shortcut: "Mod+J", run: () => A.togglePanel() },
  { id: "view.problems", label: "View: Problems", shortcut: "Mod+Shift+M", run: () => A.openPanel("problems") },
  { id: "view.output", label: "View: Output", run: () => A.openPanel("output") },
  { id: "view.wrap", label: "View: Toggle Word Wrap", shortcut: "Alt+Z", run: toggle("wordWrap") },
  { id: "view.minimap", label: "View: Toggle Minimap", run: toggle("minimap") },
  { id: "view.lineNumbers", label: "View: Toggle Nomor Baris", run: toggle("lineNumbers") },
  { id: "view.whitespace", label: "View: Toggle Render Whitespace", run: toggle("renderWhitespace") },
  { id: "view.theme", label: "View: Ganti Tema (Dark/Light)", run: () => A.updateSettings({ theme: getState().settings.theme === "dark" ? "light" : "dark" }) },
  { id: "view.fold", label: "View: Lipat Semua (Fold All)", shortcut: "Mod+K Mod+0", run: ed((v) => foldAll(v)) },
  { id: "view.unfold", label: "View: Buka Lipatan Semua", shortcut: "Mod+K Mod+J", run: ed((v) => unfoldAll(v)) },
  { id: "view.zoomIn", label: "View: Perbesar Font", shortcut: "Mod+=", run: () => A.updateSettings({ fontSize: Math.min(28, getState().settings.fontSize + 1) }) },
  { id: "view.zoomOut", label: "View: Perkecil Font", shortcut: "Mod+-", run: () => A.updateSettings({ fontSize: Math.max(9, getState().settings.fontSize - 1) }) },
  { id: "view.settings", label: "Preferences: Buka Settings", shortcut: "Mod+,", run: () => A.openFile("adcode://settings") },
  { id: "view.welcome", label: "Help: Welcome", run: () => A.openFile("adcode://welcome") },
  // Run
  { id: "run.run", label: "Run: Jalankan File Aktif", shortcut: "F5", run: () => A.runActive() },
  { id: "run.stop", label: "Run: Hentikan", shortcut: "Shift+F5", run: () => A.stopRun() },
  { id: "run.preview", label: "Run: Preview HTML", shortcut: "Mod+Shift+V", run: () => { const a = getState().active; if (a && /\.html?$/i.test(a)) setState({ previewPath: a }); else toast("Buka file .html untuk preview"); } },
  // Terminal
  { id: "term.focus", label: "Terminal: Buka Terminal", run: () => A.openPanel("terminal") },
  { id: "term.clear", label: "Terminal: Bersihkan", run: () => clearTerm() },
  // Git
  { id: "git.init", label: "Git: Inisialisasi Repository", run: () => { const w = getState().workspace; if (w) { git.initRepo(w); A.showSidebar("git"); } } , when: () => !!getState().workspace },
  { id: "git.view", label: "Git: Tampilkan Source Control", run: () => A.showSidebar("git") },
  { id: "tools.storage", label: "Developer: Info Penyimpanan", run: () => toast(`VFS: ${vfs.walkFiles("/").length} file, ${(vfs.usedBytes() / 1024).toFixed(1)} KB`) },
];

export function runCommand(id: string) {
  COMMANDS.find((c) => c.id === id)?.run();
}

/** Mencocokkan KeyboardEvent dengan string shortcut. */
export function matches(e: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.split("+");
  const key = parts[parts.length - 1];
  const want = { mod: false, ctrl: false, alt: false, shift: false };
  for (const p of parts.slice(0, -1)) {
    if (p === "Mod") want.mod = true;
    else if (p === "Ctrl") want.ctrl = true;
    else if (p === "Alt") want.alt = true;
    else if (p === "Shift") want.shift = true;
  }
  if (e.ctrlKey !== (want.ctrl || (want.mod && !isMac))) return false;
  if (e.metaKey !== (want.mod && isMac)) return false;
  if (want.alt !== e.altKey || want.shift !== e.shiftKey) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return k === key.toLowerCase() || e.code === key;
}
