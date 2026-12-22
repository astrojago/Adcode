import "./style.css";
import { invoke } from "@tauri-apps/api/core";
import { basicSetup, EditorView } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { StreamLanguage, foldAll, unfoldAll, indentUnit } from "@codemirror/language";
import { keymap } from "@codemirror/view";
import {
  undo,
  redo,
  cursorCharLeft,
  cursorCharRight,
  toggleComment,
  copyLineDown,
  indentMore,
  indentLess,
  selectAll,
} from "@codemirror/commands";
import { openSearchPanel, closeSearchPanel } from "@codemirror/search";
import { oneDark } from "@codemirror/theme-one-dark";

import { rust } from "@codemirror/lang-rust";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { cpp } from "@codemirror/lang-cpp";
import { java } from "@codemirror/lang-java";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { sql } from "@codemirror/lang-sql";
import { markdown } from "@codemirror/lang-markdown";
import { xml } from "@codemirror/lang-xml";
import { php } from "@codemirror/lang-php";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { kotlin, dart, csharp } from "@codemirror/legacy-modes/mode/clike";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { createSyntaxLinter } from "./lint.js";

const langComp = new Compartment();
const themeComp = new Compartment();
const wrapComp = new Compartment();
const tabComp = new Compartment();
const lintComp = new Compartment();

const SETTINGS_KEY = "adcode_settings";
const RECENT_KEY = "adcode_recent_workspaces";
const TABS_KEY_PREFIX = "adcode_tabs_";

const defaultSettings = {
  theme: "dark",
  fontSize: 13,
  tabSize: 2,
  wordWrap: false,
  autoSave: false,
  lint: true,
};

let settings = { ...defaultSettings };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  settings = { ...defaultSettings, ...saved };
} catch {}

let storageStatus = {
  primary_root: "/storage/emulated/0/AdCode",
  storage_base: "/storage/emulated/0",
  has_primary_access: false,
  error: "",
};

let workspaceRoot = "";
let entries = [];
let activePath = null;
let selectedDir = "";
let expandedDirs = new Set();
const tabs = new Map(); // path -> { name, path, savedContent, dirty, state, diagnostics }
let editorView = null;
let autoSaveTimer = null;
let panelTab = "problems"; // "problems" | "log"

let searchMode = "both";
let searchTimer = null;
let selectedTemplate = "web";
let projectBaseDir = "";
let browserCurrentPath = "";
let browserPurpose = "open";
let entryModalConfig = null;

const SVG_CHEVRON =
  '<svg class="tree-chevron" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
const SVG_FOLDER =
  '<svg class="folder-icon" viewBox="0 0 24 24"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>';
const SVG_SEARCH_SM =
  '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>';
const SVG_MORE =
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/></svg>';

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const normPath = (p) => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "") || "/";
const baseName = (p) => {
  const n = normPath(p);
  const parts = n.split("/");
  return parts[parts.length - 1] || n;
};
const parentPath = (p) => {
  const n = normPath(p);
  const idx = n.lastIndexOf("/");
  return idx <= 0 ? "/" : n.slice(0, idx);
};
const joinPath = (dir, name) => {
  const d = normPath(dir);
  const clean = String(name || "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!clean) return d;
  return d === "/" ? `/${clean}` : `${d}/${clean}`;
};
const relToRoot = (p) => {
  if (!workspaceRoot) return p;
  const n = normPath(p);
  const r = normPath(workspaceRoot);
  if (n === r) return "";
  return n.startsWith(r + "/") ? n.slice(r.length + 1) : n;
};

function detectLanguage(filename) {
  const ext = (filename.split(".").pop() || "").toLowerCase();
  const map = {
    rs: { label: "Rust", color: "#dea584", ext: rust() },
    py: { label: "Python", color: "#3572a5", ext: python() },
    js: { label: "JavaScript", color: "#f1e05a", ext: javascript({ jsx: true }) },
    mjs: { label: "JavaScript", color: "#f1e05a", ext: javascript() },
    jsx: { label: "JSX", color: "#61dafb", ext: javascript({ jsx: true }) },
    ts: { label: "TypeScript", color: "#3178c6", ext: javascript({ typescript: true }) },
    tsx: { label: "TSX", color: "#3178c6", ext: javascript({ typescript: true, jsx: true }) },
    c: { label: "C", color: "#a8b9cc", ext: cpp() },
    h: { label: "C Header", color: "#a8b9cc", ext: cpp() },
    cpp: { label: "C++", color: "#f34b7d", ext: cpp() },
    hpp: { label: "C++ Header", color: "#f34b7d", ext: cpp() },
    java: { label: "Java", color: "#b07219", ext: java() },
    kt: { label: "Kotlin", color: "#a97bff", ext: StreamLanguage.define(kotlin) },
    dart: { label: "Dart", color: "#00b4ab", ext: StreamLanguage.define(dart) },
    cs: { label: "C#", color: "#178600", ext: StreamLanguage.define(csharp) },
    go: { label: "Go", color: "#00add8", ext: go() },
    php: { label: "PHP", color: "#777bb4", ext: php() },
    html: { label: "HTML", color: "#e34c26", ext: html() },
    htm: { label: "HTML", color: "#e34c26", ext: html() },
    css: { label: "CSS", color: "#563d7c", ext: css() },
    json: { label: "JSON", color: "#cbcb41", ext: json() },
    sql: { label: "SQL", color: "#e38c00", ext: sql() },
    md: { label: "Markdown", color: "#083fa1", ext: markdown() },
    xml: { label: "XML", color: "#e37933", ext: xml() },
    svg: { label: "SVG", color: "#ffb13b", ext: xml() },
    sh: { label: "Shell", color: "#89e051", ext: StreamLanguage.define(shell) },
    bash: { label: "Bash", color: "#89e051", ext: StreamLanguage.define(shell) },
    rb: { label: "Ruby", color: "#cc342d", ext: StreamLanguage.define(ruby) },
    lua: { label: "Lua", color: "#000080", ext: StreamLanguage.define(lua) },
    yaml: { label: "YAML", color: "#cb171e", ext: StreamLanguage.define(yaml) },
    yml: { label: "YAML", color: "#cb171e", ext: StreamLanguage.define(yaml) },
    toml: { label: "TOML", color: "#9c4221", ext: StreamLanguage.define(toml) },
  };
  return map[ext] || { label: "Plain Text", color: "#8b949e", ext: [] };
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2000);
}

function logPanel(msg) {
  const out = document.getElementById("panel-output");
  const d = new Date();
  const ts = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
  out.textContent += `[${ts}] ${msg}\n`;
  out.scrollTop = out.scrollHeight;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error("fallback");
    }
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
  showToast("Path disalin");
}

function syncViewportHeight() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty("--app-h", `${Math.round(h)}px`);
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function applySettingsToUI() {
  document.documentElement.setAttribute("data-theme", settings.theme);
  document.documentElement.style.setProperty("--editor-font-size", `${settings.fontSize}px`);
  document.getElementById("set-theme").value = settings.theme;
  document.getElementById("set-font-size").value = String(settings.fontSize);
  document.getElementById("set-tab-size").value = String(settings.tabSize);
  document.getElementById("set-word-wrap").checked = !!settings.wordWrap;
  document.getElementById("set-auto-save").checked = !!settings.autoSave;
  document.getElementById("set-lint").checked = !!settings.lint;
  document.getElementById("btn-wrap-toggle").textContent = settings.wordWrap ? "Wrap: On" : "Wrap";
}

function makeSyntaxLinter(filename) {
  return createSyntaxLinter(
    () => filename,
    () => !!settings.lint,
    (diags) => {
      if (!activePath || !tabs.has(activePath)) return;
      const tab = tabs.get(activePath);
      if (tab.name !== filename) return;
      tab.diagnostics = diags;
      renderTabs();
      renderTree();
      renderProblemsUI();
    }
  );
}

function getTabSizeExt() {
  return [EditorState.tabSize.of(settings.tabSize), indentUnit.of(" ".repeat(settings.tabSize))];
}

function getThemeExt() {
  return settings.theme === "dark" ? oneDark : [];
}

function getWrapExt() {
  return settings.wordWrap ? EditorView.lineWrapping : [];
}

function reconfigureEditorSettings() {
  applySettingsToUI();
  if (!editorView) return;
  const activeTab = activePath ? tabs.get(activePath) : null;
  editorView.dispatch({
    effects: [
      themeComp.reconfigure(getThemeExt()),
      wrapComp.reconfigure(getWrapExt()),
      tabComp.reconfigure(getTabSizeExt()),
      lintComp.reconfigure(activeTab ? makeSyntaxLinter(activeTab.name) : []),
    ],
  });
  if (!settings.lint) {
    for (const tab of tabs.values()) tab.diagnostics = [];
    renderTabs();
    renderTree();
    renderProblemsUI();
  }
}

function saveOpenTabsState() {
  if (!workspaceRoot) return;
  const list = [...tabs.keys()];
  localStorage.setItem(TABS_KEY_PREFIX + workspaceRoot, JSON.stringify({ list, active: activePath }));
}

function getRecentWorkspaces() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function addRecentWorkspace(path) {
  const p = normPath(path);
  const next = getRecentWorkspaces().filter((x) => x.path !== p);
  next.unshift({ name: baseName(p), path: p, lastOpened: Date.now() });
  localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, 10)));
}

function removeRecentWorkspace(path) {
  const next = getRecentWorkspaces().filter((x) => x.path !== path);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  renderRecent();
}

function renderRecent() {
  const box = document.getElementById("recent-list");
  const list = getRecentWorkspaces();
  if (!list.length) {
    box.innerHTML = '<div class="recent-empty">Belum ada folder terbaru.</div>';
    return;
  }
  box.innerHTML = "";
  list.forEach((item) => {
    const row = document.createElement("div");
    row.className = "recent-item";
    row.addEventListener("click", () => openWorkspace(item.path));

    const info = document.createElement("div");
    info.className = "recent-info";
    info.innerHTML = `<strong>${esc(item.name)}</strong><small>${esc(item.path)}</small>`;

    const rm = document.createElement("button");
    rm.className = "icon-btn sm";
    rm.title = "Hapus";
    rm.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    rm.addEventListener("click", (e) => {
      e.stopPropagation();
      removeRecentWorkspace(item.path);
    });

    row.appendChild(info);
    row.appendChild(rm);
    box.appendChild(row);
  });
}

async function refreshStorageStatus() {
  try {
    storageStatus = await invoke("check_storage_status");
    if (!projectBaseDir) {
      projectBaseDir = storageStatus.primary_root;
    }
    const banner = document.getElementById("storage-banner");
    const txt = document.getElementById("storage-text");
    if (storageStatus.has_primary_access) {
      banner.classList.add("hidden");
    } else {
      banner.classList.remove("hidden");
      txt.textContent = `Izin Akses semua file belum aktif untuk ${storageStatus.primary_root}. Aktifkan di Pengaturan HP > Aplikasi > AdCode > Izin.`;
    }
  } catch (err) {
    logPanel(`Error cek penyimpanan: ${err}`);
  }
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  el.classList.add("hidden");
  if (id === "preview-modal") {
    document.getElementById("preview-frame").srcdoc = "";
  }
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}

function closeTopOverlay() {
  const ids = [
    "action-modal",
    "entry-modal",
    "preview-modal",
    "settings-modal",
    "browser-modal",
    "project-modal",
    "quick-open-modal",
    "search-modal",
    "palette-modal",
  ];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el && !el.classList.contains("hidden")) {
      closeModal(id);
      return true;
    }
  }
  if (!document.getElementById("explorer-drawer").classList.contains("hidden")) {
    toggleDrawer(false);
    return true;
  }
  return false;
}

function updateTargetDirBar() {
  if (!workspaceRoot) return;
  const rel = relToRoot(selectedDir || workspaceRoot);
  const label = rel ? `${baseName(workspaceRoot)}/${rel}/` : `${baseName(workspaceRoot)}/`;
  document.getElementById("target-dir-text").textContent = `Target: ${label}`;
  document.getElementById("btn-reset-target").classList.toggle("hidden", !rel);
  document.getElementById("tree-root-row").classList.toggle("active", !rel);
}

function updateTopbarAndBreadcrumbs() {
  const titleEl = document.getElementById("topbar-title");
  const crumbsEl = document.getElementById("breadcrumbs");
  const previewBtn = document.getElementById("btn-preview-html");

  if (!workspaceRoot) {
    titleEl.textContent = "AdCode";
    crumbsEl.classList.add("hidden");
    previewBtn.classList.add("hidden");
    return;
  }
  if (!activePath || !tabs.has(activePath)) {
    titleEl.textContent = baseName(workspaceRoot);
    crumbsEl.classList.add("hidden");
    previewBtn.classList.add("hidden");
    return;
  }
  const tab = tabs.get(activePath);
  titleEl.textContent = tab.name;
  const ext = (tab.name.split(".").pop() || "").toLowerCase();
  previewBtn.classList.toggle("hidden", ext !== "html" && ext !== "htm");

  const rel = relToRoot(activePath);
  crumbsEl.classList.remove("hidden");
  crumbsEl.textContent = [baseName(workspaceRoot), ...rel.split("/")].join(" > ");
}

function updateSaveButton() {
  const btn = document.getElementById("btn-save");
  if (!activePath || !tabs.has(activePath)) {
    btn.classList.add("hidden");
    return;
  }
  btn.classList.remove("hidden");
  btn.classList.toggle("dirty", tabs.get(activePath).dirty);
}

function updateCursorStatus(state) {
  const pos = state.selection.main.head;
  const line = state.doc.lineAt(pos);
  document.getElementById("status-cursor").textContent = `Ln ${line.number}, Col ${pos - line.from + 1}`;
}

function renderProblemsUI() {
  const listEl = document.getElementById("problems-list");
  const badgeEl = document.getElementById("problems-badge");
  const errCountEl = document.getElementById("status-err-count");
  const errBtn = document.getElementById("btn-problems-toggle");

  let total = 0;
  const rows = [];
  for (const [path, tab] of tabs.entries()) {
    const diags = tab.diagnostics || [];
    total += diags.length;
    diags.forEach((d) => rows.push({ path, tab, diag: d }));
  }

  errCountEl.textContent = `✕ ${total}`;
  errBtn.classList.toggle("has-err", total > 0);
  badgeEl.textContent = String(total);
  badgeEl.classList.toggle("hidden", total === 0);

  if (!rows.length) {
    listEl.innerHTML = '<div class="problem-empty">Tidak ada error sintaks pada tab yang terbuka.</div>';
    return;
  }

  listEl.innerHTML = "";
  rows.forEach(({ path, tab, diag }) => {
    const st = path === activePath && editorView ? editorView.state : tab.state;
    const clampedPos = Math.min(Math.max(0, diag.from), st.doc.length);
    const line = st.doc.lineAt(clampedPos);
    const col = clampedPos - line.from + 1;

    const item = document.createElement("div");
    item.className = "problem-row";
    item.innerHTML = `
      <span class="problem-msg">${esc(diag.message)}</span>
      <span class="problem-loc">${esc(relToRoot(path))} [${line.number}, ${col}]</span>
    `;
    item.addEventListener("click", () => {
      if (activePath !== path) switchTab(path);
      if (editorView) {
        editorView.dispatch({
          selection: { anchor: clampedPos },
          scrollIntoView: true,
        });
        editorView.focus();
      }
    });
    listEl.appendChild(item);
  });
}

function setPanelTab(name) {
  panelTab = name;
  document.getElementById("tab-btn-problems").classList.toggle("active", name === "problems");
  document.getElementById("tab-btn-log").classList.toggle("active", name === "log");
  document.getElementById("problems-list").classList.toggle("hidden", name !== "problems");
  document.getElementById("panel-output").classList.toggle("hidden", name !== "log");
}

function openBottomPanel(tabName) {
  document.getElementById("bottom-panel").classList.remove("hidden");
  if (tabName) setPanelTab(tabName);
}

function makeEditorState(content, filename) {
  const lang = detectLanguage(filename);
  return EditorState.create({
    doc: content,
    extensions: [
      basicSetup,
      keymap.of([
        {
          key: "Mod-s",
          run: () => {
            saveActiveFile(false);
            return true;
          },
        },
      ]),
      langComp.of(lang.ext),
      themeComp.of(getThemeExt()),
      wrapComp.of(getWrapExt()),
      tabComp.of(getTabSizeExt()),
      lintComp.of(makeSyntaxLinter(filename)),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && activePath) {
          const tab = tabs.get(activePath);
          if (tab) {
            const wasDirty = tab.dirty;
            tab.dirty = update.state.doc.toString() !== tab.savedContent;
            tab.state = update.state;
            if (wasDirty !== tab.dirty) {
              renderTabs();
              updateSaveButton();
            }
            if (settings.autoSave && tab.dirty) {
              clearTimeout(autoSaveTimer);
              autoSaveTimer = setTimeout(() => saveActiveFile(true), 1500);
            }
          }
        }
        if (update.selectionSet) updateCursorStatus(update.state);
      }),
    ],
  });
}

function showWelcomeView() {
  document.getElementById("welcome-view").classList.remove("hidden");
  document.getElementById("workspace-view").classList.add("hidden");
  document.getElementById("btn-save").classList.add("hidden");
  document.getElementById("btn-preview-html").classList.add("hidden");
  document.getElementById("status-cursor").textContent = "Ready";
  document.getElementById("status-lang").textContent = "AdCode";
  document.getElementById("topbar-title").textContent = "AdCode";
  toggleDrawer(false);
  renderRecent();
}

function showWorkspaceView() {
  document.getElementById("welcome-view").classList.add("hidden");
  document.getElementById("workspace-view").classList.remove("hidden");
  document.getElementById("tree-root-name").textContent = baseName(workspaceRoot);
  document.getElementById("drawer-ws-path").textContent = workspaceRoot;
  updateTargetDirBar();
  updateTopbarAndBreadcrumbs();
  updateSaveButton();
}

function toggleDrawer(open) {
  if (!workspaceRoot) {
    showWelcomeView();
    return;
  }
  const drawer = document.getElementById("explorer-drawer");
  const show = open ?? drawer.classList.contains("hidden");
  drawer.classList.toggle("hidden", !show);
  document.getElementById("drawer-backdrop").classList.toggle("hidden", !show);
  if (show) updateTargetDirBar();
}

async function openWorkspace(path) {
  const p = normPath(path);
  try {
    const list = await invoke("list_files", { root: p });
    workspaceRoot = p;
    entries = list;
    selectedDir = p;
    tabs.clear();
    activePath = null;
    expandedDirs = new Set();
    addRecentWorkspace(p);
    showWorkspaceView();
    document.getElementById("empty-editor").classList.remove("hidden");
    renderTabs();
    renderTree();
    renderProblemsUI();
    updateSearchScopeDropdown();
    logPanel(`Workspace: ${p} (${list.length} item)`);

    // Restore previous tabs if files still exist
    let restored = false;
    try {
      const prev = JSON.parse(localStorage.getItem(TABS_KEY_PREFIX + p) || "null");
      if (prev && Array.isArray(prev.list)) {
        const existingSet = new Set(list.filter((e) => !e.is_dir).map((e) => e.path));
        for (const fp of prev.list) {
          if (existingSet.has(fp)) {
            await openFile(fp, baseName(fp), true);
            restored = true;
          }
        }
        if (restored && prev.active && tabs.has(prev.active)) {
          switchTab(prev.active);
        }
      }
    } catch {}

    if (!restored) {
      const firstFile = list.find((e) => !e.is_dir);
      if (firstFile) await openFile(firstFile.path, firstFile.name);
    }
  } catch (err) {
    showToast(`Gagal membuka folder: ${err}`);
    logPanel(`Error buka ${p}: ${err}`);
  }
}

async function refreshFiles() {
  if (!workspaceRoot) return;
  try {
    entries = await invoke("list_files", { root: workspaceRoot });
    // Reset selectedDir if deleted
    const existsDir =
      selectedDir === workspaceRoot ||
      entries.some((e) => e.is_dir && e.path === selectedDir);
    if (!existsDir) selectedDir = workspaceRoot;
    updateTargetDirBar();
    renderTree();
    updateSearchScopeDropdown();
  } catch (err) {
    showToast(`Gagal muat file: ${err}`);
  }
}

function getFolderErrorCount(dirPath) {
  let c = 0;
  for (const [p, t] of tabs.entries()) {
    if (p.startsWith(dirPath + "/")) c += (t.diagnostics || []).length;
  }
  return c;
}

function buildTreeNodes(flatList) {
  const rootNode = { dirs: new Map(), files: [] };
  for (const item of flatList) {
    const parts = item.rel_path.split("/");
    let cur = rootNode;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      if (!cur.dirs.has(seg)) {
        const relSoFar = parts.slice(0, i + 1).join("/");
        cur.dirs.set(seg, {
          entry: { name: seg, rel_path: relSoFar, path: joinPath(workspaceRoot, relSoFar), is_dir: true },
          dirs: new Map(),
          files: [],
        });
      }
      cur = cur.dirs.get(seg);
    }
    if (item.is_dir) {
      const seg = parts[parts.length - 1];
      if (!cur.dirs.has(seg)) cur.dirs.set(seg, { entry: item, dirs: new Map(), files: [] });
    } else {
      cur.files.push(item);
    }
  }
  return rootNode;
}

function renderTreeNode(node, container, depth) {
  const sortedDirs = [...node.dirs.values()].sort((a, b) =>
    a.entry.name.toLowerCase().localeCompare(b.entry.name.toLowerCase())
  );
  const sortedFiles = [...node.files].sort((a, b) =>
    a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  );

  for (const dirNode of sortedDirs) {
    const e = dirNode.entry;
    const isExpanded = expandedDirs.has(e.path);
    const dirErrs = getFolderErrorCount(e.path);

    const row = document.createElement("div");
    row.className =
      "tree-row is-dir" +
      (selectedDir === e.path ? " active" : "") +
      (dirErrs > 0 ? " has-error" : "");
    row.style.paddingLeft = `${8 + depth * 12}px`;

    const main = document.createElement("div");
    main.className = "tree-main";
    main.innerHTML = `${SVG_CHEVRON.replace(
      'tree-chevron"',
      `tree-chevron${isExpanded ? " open" : ""}"`
    )}${SVG_FOLDER}<span class="tree-label">${esc(e.name)}</span>${
      dirErrs > 0 ? `<span class="err-count">${dirErrs}</span>` : ""
    }`;
    main.addEventListener("click", () => {
      if (expandedDirs.has(e.path)) {
        expandedDirs.delete(e.path);
        // Reset target directory back up when collapsing folder
        if (selectedDir === e.path || selectedDir.startsWith(e.path + "/")) {
          const p = parentPath(e.path);
          selectedDir = p.startsWith(workspaceRoot) ? p : workspaceRoot;
        }
      } else {
        expandedDirs.add(e.path);
        selectedDir = e.path;
      }
      updateTargetDirBar();
      renderTree();
    });

    const acts = document.createElement("div");
    acts.className = "tree-actions";

    const addF = document.createElement("button");
    addF.className = "row-act";
    addF.title = `File baru di ${e.name}`;
    addF.textContent = "+F";
    addF.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openCreateFileModal(e.path);
    });

    const addD = document.createElement("button");
    addD.className = "row-act";
    addD.title = `Folder baru di ${e.name}`;
    addD.textContent = "+D";
    addD.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openCreateDirModal(e.path);
    });

    const srch = document.createElement("button");
    srch.className = "row-act";
    srch.title = `Cari di ${e.name}`;
    srch.innerHTML = SVG_SEARCH_SM;
    srch.addEventListener("click", (ev) => {
      ev.stopPropagation();
      toggleDrawer(false);
      openSearchModal(e.rel_path);
    });

    const more = document.createElement("button");
    more.className = "row-act";
    more.innerHTML = SVG_MORE;
    more.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openActionSheet(e);
    });

    acts.append(addF, addD, srch, more);
    row.append(main, acts);
    container.appendChild(row);

    if (isExpanded) renderTreeNode(dirNode, container, depth + 1);
  }

  for (const f of sortedFiles) {
    const lang = detectLanguage(f.name);
    const errs = tabs.has(f.path) ? (tabs.get(f.path).diagnostics || []).length : 0;

    const row = document.createElement("div");
    row.className =
      "tree-row" + (activePath === f.path ? " active" : "") + (errs > 0 ? " has-error" : "");
    row.style.paddingLeft = `${22 + depth * 12}px`;

    const main = document.createElement("div");
    main.className = "tree-main";
    main.innerHTML = `<span class="lang-dot" style="background:${lang.color}"></span><span class="tree-label">${esc(
      f.name
    )}</span>${errs > 0 ? `<span class="err-count">${errs}</span>` : ""}`;
    main.addEventListener("click", async () => {
      await openFile(f.path, f.name);
      toggleDrawer(false);
    });

    const acts = document.createElement("div");
    acts.className = "tree-actions";
    const more = document.createElement("button");
    more.className = "row-act";
    more.innerHTML = SVG_MORE;
    more.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openActionSheet(f);
    });
    acts.appendChild(more);
    row.append(main, acts);
    container.appendChild(row);
  }
}

function renderTree() {
  const box = document.getElementById("file-tree");
  box.innerHTML = "";
  if (!entries.length) {
    box.innerHTML = '<div class="tree-empty">Folder kosong. Ketuk + File atau + Folder.</div>';
    return;
  }
  renderTreeNode(buildTreeNodes(entries), box, 0);
}

function renderTabs() {
  const bar = document.getElementById("tab-bar");
  bar.innerHTML = "";
  for (const [path, tab] of tabs.entries()) {
    const errCount = (tab.diagnostics || []).length;
    const el = document.createElement("div");
    el.className =
      "tab" + (path === activePath ? " active" : "") + (errCount > 0 ? " has-error" : "");
    el.addEventListener("click", () => switchTab(path));

    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = tab.name;
    el.appendChild(label);

    if (tab.dirty) {
      const dot = document.createElement("span");
      dot.className = "dirty-dot";
      el.appendChild(dot);
    }

    const closeBtn = document.createElement("span");
    closeBtn.className = "close-tab";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeTab(path);
    });
    el.appendChild(closeBtn);
    bar.appendChild(el);
  }
}

async function openFile(path, name, silentSwitch = false) {
  const p = normPath(path);
  if (tabs.has(p)) {
    if (!silentSwitch) switchTab(p);
    return;
  }
  try {
    const content = await invoke("read_file", { path: p });
    const state = makeEditorState(content, name);
    tabs.set(p, { name, path: p, savedContent: content, dirty: false, state, diagnostics: [] });
    switchTab(p);
    saveOpenTabsState();
    if (!silentSwitch) logPanel(`Dibuka: ${p}`);
  } catch (err) {
    showToast(`Gagal buka file: ${err}`);
  }
}

function switchTab(path) {
  if (activePath && tabs.has(activePath) && editorView) {
    try {
      closeSearchPanel(editorView);
    } catch {}
    tabs.get(activePath).state = editorView.state;
  }
  activePath = path;
  const tab = tabs.get(path);
  if (!tab) return;

  document.getElementById("empty-editor").classList.add("hidden");
  editorView.setState(tab.state);
  editorView.dispatch({
    effects: [
      themeComp.reconfigure(getThemeExt()),
      wrapComp.reconfigure(getWrapExt()),
      tabComp.reconfigure(getTabSizeExt()),
      lintComp.reconfigure(makeSyntaxLinter(tab.name)),
    ],
  });
  document.getElementById("status-lang").textContent = detectLanguage(tab.name).label;
  updateCursorStatus(editorView.state);
  updateTopbarAndBreadcrumbs();
  updateSaveButton();
  renderTabs();
  renderTree();
  renderProblemsUI();
  saveOpenTabsState();
}

function closeTab(path, force = false) {
  const tab = tabs.get(path);
  if (!tab) return;
  if (!force && tab.dirty) {
    openConfirmModal(
      `Tutup "${tab.name}"?`,
      "Perubahan belum disimpan akan hilang.",
      "Tutup",
      () => closeTab(path, true)
    );
    return;
  }
  tabs.delete(path);
  if (activePath === path) {
    const rem = [...tabs.keys()];
    if (rem.length) {
      switchTab(rem[rem.length - 1]);
    } else {
      activePath = null;
      document.getElementById("empty-editor").classList.remove("hidden");
      editorView.setState(makeEditorState("", "untitled.txt"));
      document.getElementById("status-lang").textContent = "AdCode";
      document.getElementById("status-cursor").textContent = "Ready";
      updateTopbarAndBreadcrumbs();
    }
  }
  renderTabs();
  renderTree();
  renderProblemsUI();
  updateSaveButton();
  saveOpenTabsState();
}

async function saveActiveFile(isAuto = false) {
  if (!activePath || !tabs.has(activePath)) return;
  const tab = tabs.get(activePath);
  const content = editorView.state.doc.toString();
  try {
    await invoke("write_file", { path: activePath, content });
    tab.savedContent = content;
    tab.dirty = false;
    tab.state = editorView.state;
    renderTabs();
    updateSaveButton();
    if (!isAuto) showToast(`Tersimpan: ${tab.name}`);
  } catch (err) {
    showToast(`Gagal simpan: ${err}`);
    logPanel(`Error simpan: ${err}`);
  }
}

function expandParents(fullPath) {
  let cur = parentPath(fullPath);
  while (cur.startsWith(workspaceRoot) && cur !== workspaceRoot) {
    expandedDirs.add(cur);
    const next = parentPath(cur);
    if (next === cur) break;
    cur = next;
  }
}

/* Entry Modal Helpers */
function openEntryModal(cfg) {
  entryModalConfig = cfg;
  document.getElementById("entry-modal-title").textContent = cfg.title;
  document.getElementById("entry-modal-desc").textContent = cfg.desc || "";
  const input = document.getElementById("entry-modal-input");
  const targetBox = document.getElementById("entry-target-box");
  const btn = document.getElementById("btn-submit-entry");

  btn.textContent = cfg.submitLabel || "Simpan";
  btn.className = cfg.danger ? "btn-danger" : "btn-primary";
  input.classList.toggle("hidden", !!cfg.hideInput);
  if (!cfg.hideInput) {
    input.value = cfg.initialValue || "";
    input.placeholder = cfg.placeholder || "";
  }

  const updatePrev = () => {
    if (!cfg.previewFn) return targetBox.classList.add("hidden");
    targetBox.classList.remove("hidden");
    targetBox.textContent = cfg.previewFn(input.value.trim());
  };
  input.oninput = updatePrev;
  updatePrev();

  openModal("entry-modal");
  if (!cfg.hideInput) setTimeout(() => input.focus(), 60);
}

function openConfirmModal(title, desc, btnLabel, onConfirm) {
  openEntryModal({
    title,
    desc,
    hideInput: true,
    danger: true,
    submitLabel: btnLabel,
    onSubmit: async () => await onConfirm(),
  });
}

function openCreateFileModal(baseDir) {
  const dir = normPath(baseDir || selectedDir || workspaceRoot);
  openEntryModal({
    title: "New File",
    desc: "Nama file (bisa pakai subfolder, contoh: css/style.css):",
    placeholder: "contoh: index.html",
    submitLabel: "Buat",
    previewFn: (v) => `Lokasi: ${joinPath(dir, v || "<nama-file>")}`,
    onSubmit: async (val) => {
      if (!val) return showToast("Nama file tidak boleh kosong");
      const created = await invoke("create_file", { path: joinPath(dir, val) });
      expandParents(created);
      await refreshFiles();
      await openFile(created, baseName(created));
      toggleDrawer(false);
      showToast(`Dibuat: ${baseName(created)}`);
    },
  });
}

function openCreateDirModal(baseDir) {
  const dir = normPath(baseDir || selectedDir || workspaceRoot);
  openEntryModal({
    title: "New Folder",
    desc: "Nama folder baru:",
    placeholder: "contoh: components",
    submitLabel: "Buat",
    previewFn: (v) => `Lokasi: ${joinPath(dir, v || "<nama-folder>")}`,
    onSubmit: async (val) => {
      if (!val) return showToast("Nama folder tidak boleh kosong");
      const created = await invoke("create_dir", { path: joinPath(dir, val) });
      expandParents(created);
      expandedDirs.add(created);
      selectedDir = created;
      await refreshFiles();
      showToast(`Folder dibuat: ${baseName(created)}`);
    },
  });
}

function openRenameModal(entry) {
  const dir = parentPath(entry.path);
  openEntryModal({
    title: "Rename",
    desc: `Nama baru untuk ${entry.name}:`,
    initialValue: entry.name,
    submitLabel: "Simpan",
    previewFn: (v) => `Hasil: ${joinPath(dir, v || entry.name)}`,
    onSubmit: async (val) => {
      if (!val || val === entry.name) return;
      const target = await invoke("rename_entry", {
        oldPath: entry.path,
        newPath: joinPath(dir, val),
      });
      if (tabs.has(entry.path)) {
        const t = tabs.get(entry.path);
        tabs.delete(entry.path);
        t.path = target;
        t.name = baseName(target);
        tabs.set(target, t);
        if (activePath === entry.path) activePath = target;
        renderTabs();
        updateTopbarAndBreadcrumbs();
      }
      await refreshFiles();
      showToast("Berhasil diubah");
    },
  });
}

function openGoToLineModal() {
  if (!activePath || !editorView) return;
  const max = editorView.state.doc.lines;
  openEntryModal({
    title: "Go to Line",
    desc: `Masukkan nomor baris (1 - ${max}):`,
    placeholder: "contoh: 12",
    submitLabel: "Lompat",
    onSubmit: async (val) => {
      const n = parseInt(val, 10);
      if (!n || n < 1) return;
      const info = editorView.state.doc.line(Math.min(n, max));
      editorView.dispatch({ selection: { anchor: info.from }, scrollIntoView: true });
      editorView.focus();
    },
  });
}

function openSheet(title, sub, items) {
  document.getElementById("action-title").textContent = title;
  document.getElementById("action-path").textContent = sub;
  const list = document.getElementById("action-list");
  list.innerHTML = "";
  items.forEach((it) => {
    const b = document.createElement("button");
    b.className = "sheet-item" + (it.danger ? " danger" : "");
    b.textContent = it.label;
    b.onclick = () => {
      closeModal("action-modal");
      it.fn();
    };
    list.appendChild(b);
  });
  openModal("action-modal");
}

function openActionSheet(entry) {
  const items = [];
  if (entry.is_dir) {
    items.push({ label: "New File di folder ini", fn: () => openCreateFileModal(entry.path) });
    items.push({ label: "New Folder di folder ini", fn: () => openCreateDirModal(entry.path) });
    items.push({
      label: "Search di folder ini",
      fn: () => {
        toggleDrawer(false);
        openSearchModal(entry.rel_path);
      },
    });
  }
  items.push({ label: "Rename", fn: () => openRenameModal(entry) });
  items.push({ label: "Copy Path", fn: () => copyText(entry.path) });
  items.push({
    label: `Delete ${entry.is_dir ? "Folder" : "File"}`,
    danger: true,
    fn: () =>
      openConfirmModal(
        `Hapus "${entry.name}"?`,
        "Data akan terhapus permanen dari penyimpanan HP.",
        "Hapus",
        async () => {
          await invoke("delete_entry", { path: entry.path });
          for (const k of [...tabs.keys()]) {
            if (k === entry.path || k.startsWith(entry.path + "/")) closeTab(k, true);
          }
          await refreshFiles();
          showToast("Terhapus");
        }
      ),
  });
  openSheet(entry.name, entry.path, items);
}

function openTabMenu() {
  if (!tabs.size) return;
  const items = [
    { label: "Save Active", fn: () => saveActiveFile(false) },
    { label: "Close Active", fn: () => activePath && closeTab(activePath) },
    {
      label: "Close Others",
      fn: () => [...tabs.keys()].filter((p) => p !== activePath).forEach((p) => closeTab(p, true)),
    },
    {
      label: "Close Saved",
      fn: () => [...tabs.entries()].filter(([, t]) => !t.dirty).forEach(([p]) => closeTab(p, true)),
    },
    { label: "Close All", danger: true, fn: () => [...tabs.keys()].forEach((p) => closeTab(p, true)) },
  ];
  openSheet("Tab Options", `${tabs.size} tab terbuka`, items);
}

/* Search & Quick Open */
function updateSearchScopeDropdown(preselectRel = "") {
  const select = document.getElementById("search-scope");
  const cur = preselectRel !== "" ? preselectRel : select.value || "";
  select.innerHTML = "";
  const rootOpt = document.createElement("option");
  rootOpt.value = "";
  rootOpt.textContent = `Seluruh proyek (${baseName(workspaceRoot) || "-"})`;
  select.appendChild(rootOpt);
  entries
    .filter((e) => e.is_dir)
    .sort((a, b) => a.rel_path.localeCompare(b.rel_path))
    .forEach((d) => {
      const o = document.createElement("option");
      o.value = d.rel_path;
      o.textContent = d.rel_path;
      select.appendChild(o);
    });
  select.value = [...select.options].some((o) => o.value === cur) ? cur : "";
}

function openSearchModal(scopeRel = "") {
  if (!workspaceRoot) return showToast("Buka folder proyek terlebih dahulu");
  updateSearchScopeDropdown(scopeRel);
  const input = document.getElementById("search-input");
  document.getElementById("btn-clear-search").classList.toggle("hidden", !input.value);
  openModal("search-modal");
  runWorkspaceSearch();
  setTimeout(() => input.focus(), 60);
}

async function runWorkspaceSearch() {
  const q = document.getElementById("search-input").value.trim();
  const scopeRel = document.getElementById("search-scope").value;
  const meta = document.getElementById("search-meta");
  const box = document.getElementById("search-results");
  document.getElementById("btn-clear-search").classList.toggle("hidden", !q);
  if (!q) {
    meta.textContent = scopeRel ? `Folder: ${scopeRel}` : `Seluruh proyek: ${baseName(workspaceRoot)}`;
    box.innerHTML = '<div class="modal-item"><small>Ketik kata kunci pencarian.</small></div>';
    return;
  }
  try {
    const hits = await invoke("search_in_workspace", {
      root: workspaceRoot,
      scopeRel,
      query: q,
      mode: searchMode,
    });
    meta.textContent = `${hits.length} hasil${scopeRel ? ` di "${scopeRel}"` : ""}`;
    box.innerHTML = "";
    if (!hits.length) {
      box.innerHTML = '<div class="modal-item"><small>Tidak ditemukan.</small></div>';
      return;
    }
    hits.forEach((h) => {
      const item = document.createElement("div");
      item.className = "modal-item";
      item.innerHTML = `
        <div class="modal-item-top">
          <strong>${esc(baseName(h.path))}</strong>
          <span class="hit-badge">${h.is_file_match ? (h.is_dir ? "Folder" : "File") : `Ln ${h.line}`}</span>
        </div>
        <small>${esc(h.rel_path)}</small>
        ${h.is_file_match ? "" : `<small>${esc(h.preview)}</small>`}
      `;
      item.onclick = async () => {
        closeModal("search-modal");
        if (h.is_dir) {
          expandedDirs.add(h.path);
          selectedDir = h.path;
          updateTargetDirBar();
          renderTree();
          toggleDrawer(true);
          return;
        }
        await openFile(h.path, baseName(h.path));
        if (!h.is_file_match && editorView) {
          const info = editorView.state.doc.line(Math.min(Math.max(1, h.line), editorView.state.doc.lines));
          editorView.dispatch({ selection: { anchor: info.from }, scrollIntoView: true });
          editorView.focus();
        }
      };
      box.appendChild(item);
    });
  } catch (err) {
    meta.textContent = `Error: ${err}`;
  }
}

function renderQuickOpen(filter = "") {
  const list = document.getElementById("quick-list");
  list.innerHTML = "";
  const q = filter.trim().toLowerCase();
  const matched = entries
    .filter((e) => !e.is_dir && (!q || e.rel_path.toLowerCase().includes(q)))
    .slice(0, 80);
  if (!matched.length) {
    list.innerHTML = '<div class="modal-item"><small>File tidak ditemukan.</small></div>';
    return;
  }
  matched.forEach((f) => {
    const row = document.createElement("div");
    row.className = "modal-item";
    row.innerHTML = `<strong>${esc(f.name)}</strong><small>${esc(f.rel_path)}</small>`;
    row.onclick = async () => {
      closeModal("quick-open-modal");
      await openFile(f.path, f.name);
    };
    list.appendChild(row);
  });
}

/* HTML Live Preview */
async function openHtmlPreview() {
  if (!activePath || !editorView) return;
  const dir = parentPath(activePath);
  const rawHtml = editorView.state.doc.toString();
  let built = rawHtml;

  const readLocal = async (ref) => {
    if (/^(https?:|data:|\/\/)/i.test(ref)) return null;
    const clean = ref.split("?")[0].split("#")[0];
    const target = joinPath(dir, clean);
    if (tabs.has(target)) return tabs.get(target).state.doc.toString();
    try {
      return await invoke("read_file", { path: target });
    } catch {
      return null;
    }
  };

  const cssMatches = [...built.matchAll(/<link[^>]*href=["']([^"']+)["'][^>]*>/gi)];
  for (const m of cssMatches) {
    if (!/stylesheet/i.test(m[0])) continue;
    const cssText = await readLocal(m[1]);
    if (cssText !== null) built = built.replace(m[0], `<style>\n${cssText}\n</style>`);
  }

  const jsMatches = [...built.matchAll(/<script[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi)];
  for (const m of jsMatches) {
    const jsText = await readLocal(m[1]);
    if (jsText !== null) {
      const safe = jsText.replace(/<\/script/gi, "<\\/script");
      built = built.replace(m[0], `<script>\n${safe}\n</script>`);
    }
  }

  document.getElementById("preview-title").textContent = `Preview: ${baseName(activePath)}`;
  document.getElementById("preview-frame").srcdoc = built;
  openModal("preview-modal");
}

/* Folder Browser & New Project */
function renderBrowserShortcuts() {
  const bar = document.getElementById("browser-shortcuts");
  bar.innerHTML = "";
  const list = [
    { label: "AdCode", path: storageStatus.primary_root },
    { label: "Storage", path: storageStatus.storage_base },
    { label: "Download", path: `${storageStatus.storage_base}/Download` },
    { label: "Documents", path: `${storageStatus.storage_base}/Documents` },
  ];
  list.forEach((s) => {
    const b = document.createElement("button");
    b.className = "chip-btn";
    b.textContent = s.label;
    b.onclick = () => loadBrowserDir(s.path);
    bar.appendChild(b);
  });
}

async function loadBrowserDir(dir) {
  const target = normPath(dir);
  browserCurrentPath = target;
  document.getElementById("browser-current-path").textContent = target;
  const box = document.getElementById("browser-list");
  try {
    const dirs = await invoke("list_directories", { path: target });
    box.innerHTML = "";
    if (!dirs.length) {
      box.innerHTML = '<div class="modal-item"><small>Tidak ada subfolder. Ketuk "Pilih Folder" atau "+ Folder".</small></div>';
      return;
    }
    dirs.forEach((d) => {
      const row = document.createElement("div");
      row.className = "browser-row";
      row.innerHTML = `${SVG_FOLDER}<span>${esc(d.name)}</span>`;
      row.onclick = () => loadBrowserDir(d.path);
      box.appendChild(row);
    });
  } catch (err) {
    box.innerHTML = `<div class="modal-item"><small>${esc(String(err))}</small></div>`;
  }
}

function openFolderBrowser(purpose) {
  browserPurpose = purpose;
  document.getElementById("browser-title").textContent =
    purpose === "pick_base" ? "Pilih Lokasi Induk" : "Open Folder";
  renderBrowserShortcuts();
  const start = purpose === "pick_base" ? projectBaseDir || storageStatus.primary_root : storageStatus.primary_root;
  openModal("browser-modal");
  loadBrowserDir(start);
}

function openNewProjectModal() {
  if (!storageStatus.has_primary_access) {
    showToast("Aktifkan izin Akses semua file dulu");
  }
  projectBaseDir = projectBaseDir || storageStatus.primary_root;
  document.getElementById("project-base-preview").textContent = projectBaseDir;
  const input = document.getElementById("project-name-input");
  input.value = "";
  openModal("project-modal");
  setTimeout(() => input.focus(), 60);
}

/* Command Palette */
const commands = [
  { label: "New Project Folder", action: () => openNewProjectModal() },
  { label: "Open Folder", action: () => openFolderBrowser("open") },
  { label: "Quick Open File", action: () => workspaceRoot && document.getElementById("btn-quick-open").click() },
  { label: "New File", action: () => workspaceRoot && openCreateFileModal(selectedDir || workspaceRoot) },
  { label: "New Folder", action: () => workspaceRoot && openCreateDirModal(selectedDir || workspaceRoot) },
  { label: "Save File", action: () => saveActiveFile(false) },
  { label: "Search in Folder", action: () => openSearchModal("") },
  { label: "Find & Replace in File", action: () => activePath && openSearchPanel(editorView) },
  { label: "Close Find Panel", action: () => editorView && closeSearchPanel(editorView) },
  { label: "Go to Line", action: () => openGoToLineModal() },
  { label: "Toggle Comment Line", action: () => activePath && toggleComment(editorView) },
  { label: "Duplicate Line", action: () => activePath && copyLineDown(editorView) },
  { label: "Select All", action: () => activePath && selectAll(editorView) },
  { label: "Fold All", action: () => activePath && foldAll(editorView) },
  { label: "Unfold All", action: () => activePath && unfoldAll(editorView) },
  { label: "Toggle Word Wrap", action: () => { settings.wordWrap = !settings.wordWrap; saveSettings(); reconfigureEditorSettings(); } },
  { label: "Preview HTML", action: () => activePath && openHtmlPreview() },
  { label: "Open Problems Panel", action: () => openBottomPanel("problems") },
  { label: "Open Output Panel", action: () => openBottomPanel("log") },
  { label: "Editor Settings", action: () => openModal("settings-modal") },
  { label: "Back to Welcome", action: () => showWelcomeView() },
];

function renderPalette(filter = "") {
  const list = document.getElementById("palette-list");
  list.innerHTML = "";
  const q = filter.toLowerCase();
  commands
    .filter((c) => c.label.toLowerCase().includes(q))
    .forEach((cmd) => {
      const item = document.createElement("div");
      item.className = "modal-item";
      item.textContent = cmd.label;
      item.onclick = () => {
        closeModal("palette-modal");
        cmd.action();
      };
      list.appendChild(item);
    });
}

function setupAccessoryBar() {
  document.querySelectorAll("#accessory-bar button").forEach((btn) => {
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (!editorView || !activePath) return;
      const ins = btn.dataset.insert;
      const act = btn.dataset.action;
      if (ins !== undefined) {
        editorView.dispatch(editorView.state.replaceSelection(ins));
      } else if (act === "tab") {
        if (editorView.state.selection.main.empty) {
          editorView.dispatch(editorView.state.replaceSelection(" ".repeat(settings.tabSize)));
        } else {
          indentMore(editorView);
        }
      } else if (act === "comment") {
        toggleComment(editorView);
      } else if (act === "dup") {
        copyLineDown(editorView);
      } else if (act === "indent") {
        indentMore(editorView);
      } else if (act === "outdent") {
        indentLess(editorView);
      } else if (act === "left") {
        cursorCharLeft(editorView);
      } else if (act === "right") {
        cursorCharRight(editorView);
      } else if (act === "undo") {
        undo(editorView);
      } else if (act === "redo") {
        redo(editorView);
      }
      editorView.focus();
    });
  });
}

function bindEvents() {
  [
    "search-modal", "quick-open-modal", "palette-modal", "project-modal",
    "browser-modal", "entry-modal", "action-modal", "settings-modal", "preview-modal",
  ].forEach((id) => {
    const m = document.getElementById(id);
    m.addEventListener("click", (e) => {
      if (e.target === m) closeModal(id);
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeTopOverlay();
  });

  // Topbar
  document.getElementById("btn-explorer").onclick = () => toggleDrawer();
  document.getElementById("btn-close-drawer").onclick = () => toggleDrawer(false);
  document.getElementById("drawer-backdrop").onclick = () => toggleDrawer(false);
  document.getElementById("btn-save").onclick = () => saveActiveFile(false);
  document.getElementById("btn-search").onclick = () => openSearchModal("");
  document.getElementById("btn-preview-html").onclick = () => openHtmlPreview();
  document.getElementById("btn-settings").onclick = () => openModal("settings-modal");
  document.getElementById("btn-quick-open").onclick = () => {
    if (!workspaceRoot) return showToast("Buka folder dulu");
    renderQuickOpen("");
    const inp = document.getElementById("quick-input");
    inp.value = "";
    openModal("quick-open-modal");
    setTimeout(() => inp.focus(), 60);
  };
  document.getElementById("btn-palette").onclick = () => {
    renderPalette("");
    const inp = document.getElementById("palette-input");
    inp.value = "";
    openModal("palette-modal");
    setTimeout(() => inp.focus(), 60);
  };

  // Welcome
  document.getElementById("btn-recheck-storage").onclick = async () => {
    await refreshStorageStatus();
    showToast(storageStatus.has_primary_access ? "Izin penyimpanan aktif" : "Izin belum aktif");
  };
  document.getElementById("btn-welcome-new").onclick = () => openNewProjectModal();
  document.getElementById("btn-welcome-open").onclick = () => openFolderBrowser("open");
  document.getElementById("btn-welcome-settings").onclick = () => openModal("settings-modal");

  // Workspace controls
  document.getElementById("btn-tab-menu").onclick = () => openTabMenu();
  document.getElementById("btn-empty-explorer").onclick = () => toggleDrawer(true);
  document.getElementById("btn-empty-newfile").onclick = () => openCreateFileModal(workspaceRoot);
  document.getElementById("btn-new-file").onclick = () => openCreateFileModal(selectedDir || workspaceRoot);
  document.getElementById("btn-new-dir").onclick = () => openCreateDirModal(selectedDir || workspaceRoot);
  document.getElementById("btn-drawer-refresh").onclick = () => { refreshFiles(); showToast("Diperbarui"); };
  document.getElementById("btn-switch-workspace").onclick = () => { toggleDrawer(false); openFolderBrowser("open"); };
  document.getElementById("btn-go-welcome").onclick = () => showWelcomeView();
  document.getElementById("drawer-ws-path").onclick = () => workspaceRoot && copyText(workspaceRoot);
  document.getElementById("tree-root-row").onclick = () => {
    selectedDir = workspaceRoot;
    updateTargetDirBar();
    renderTree();
  };
  document.getElementById("btn-reset-target").onclick = () => {
    selectedDir = workspaceRoot;
    updateTargetDirBar();
    renderTree();
  };

  // Bottom Panel & Statusbar
  document.getElementById("btn-problems-toggle").onclick = () => {
    const bp = document.getElementById("bottom-panel");
    if (!bp.classList.contains("hidden") && panelTab === "problems") {
      bp.classList.add("hidden");
    } else {
      openBottomPanel("problems");
    }
  };
  document.getElementById("tab-btn-problems").onclick = () => setPanelTab("problems");
  document.getElementById("tab-btn-log").onclick = () => setPanelTab("log");
  document.getElementById("btn-close-panel").onclick = () => document.getElementById("bottom-panel").classList.add("hidden");
  document.getElementById("btn-copy-ws-path").onclick = () => workspaceRoot && copyText(workspaceRoot);
  document.getElementById("btn-goto-line").onclick = () => openGoToLineModal();
  document.getElementById("btn-wrap-toggle").onclick = () => {
    settings.wordWrap = !settings.wordWrap;
    saveSettings();
    reconfigureEditorSettings();
    showToast(settings.wordWrap ? "Word Wrap aktif" : "Word Wrap nonaktif");
  };

  // Search modal
  document.getElementById("btn-close-search").onclick = () => closeModal("search-modal");
  document.getElementById("btn-done-search").onclick = () => closeModal("search-modal");
  document.getElementById("search-scope").onchange = () => runWorkspaceSearch();
  document.getElementById("btn-clear-search").onclick = () => {
    const inp = document.getElementById("search-input");
    inp.value = "";
    runWorkspaceSearch();
    inp.focus();
  };
  document.getElementById("search-input").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runWorkspaceSearch, 140);
  });
  document.querySelectorAll("[data-search-mode]").forEach((btn) => {
    btn.onclick = () => {
      searchMode = btn.dataset.searchMode;
      document.querySelectorAll("[data-search-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      runWorkspaceSearch();
    };
  });

  // Quick Open & Palette
  document.getElementById("btn-close-quick").onclick = () => closeModal("quick-open-modal");
  document.getElementById("btn-done-quick").onclick = () => closeModal("quick-open-modal");
  document.getElementById("quick-input").addEventListener("input", (e) => renderQuickOpen(e.target.value));

  document.getElementById("btn-close-palette").onclick = () => closeModal("palette-modal");
  document.getElementById("btn-done-palette").onclick = () => closeModal("palette-modal");
  document.getElementById("palette-input").addEventListener("input", (e) => renderPalette(e.target.value));

  // New project modal
  document.getElementById("btn-close-project").onclick = () => closeModal("project-modal");
  document.getElementById("btn-cancel-project").onclick = () => closeModal("project-modal");
  document.getElementById("btn-pick-project-base").onclick = () => openFolderBrowser("pick_base");
  document.querySelectorAll("#template-pills .tpl-btn").forEach((btn) => {
    btn.onclick = () => {
      selectedTemplate = btn.dataset.tpl;
      document.querySelectorAll("#template-pills .tpl-btn").forEach((b) => b.classList.toggle("active", b === btn));
    };
  });
  document.getElementById("btn-submit-project").onclick = async () => {
    const name = document.getElementById("project-name-input").value.trim();
    if (!name) return showToast("Isi nama folder dulu");
    try {
      const created = await invoke("create_project_folder", {
        baseDir: projectBaseDir,
        name,
        template: selectedTemplate,
      });
      closeModal("project-modal");
      await openWorkspace(created);
      showToast(`Proyek dibuat di ${created}`);
    } catch (err) {
      showToast(`Gagal: ${err}`);
      logPanel(`Error buat proyek: ${err}`);
    }
  };

  // Folder browser
  document.getElementById("btn-close-browser").onclick = () => closeModal("browser-modal");
  document.getElementById("btn-cancel-browser").onclick = () => closeModal("browser-modal");
  document.getElementById("btn-browser-up").onclick = () => loadBrowserDir(parentPath(browserCurrentPath));
  document.getElementById("btn-browser-mkdir").onclick = () => {
    openEntryModal({
      title: "New Folder di Sini",
      desc: "Folder dibuat langsung di penyimpanan HP:",
      placeholder: "nama-folder",
      submitLabel: "Buat",
      previewFn: (v) => `Lokasi: ${joinPath(browserCurrentPath, v || "<nama-folder>")}`,
      onSubmit: async (val) => {
        if (!val) return;
        const created = await invoke("create_dir", { path: joinPath(browserCurrentPath, val) });
        await loadBrowserDir(created);
      },
    });
  };
  document.getElementById("btn-select-browser").onclick = async () => {
    if (!browserCurrentPath) return;
    closeModal("browser-modal");
    if (browserPurpose === "pick_base") {
      projectBaseDir = browserCurrentPath;
      document.getElementById("project-base-preview").textContent = projectBaseDir;
    } else {
      await openWorkspace(browserCurrentPath);
    }
  };

  // Entry modal & action sheet
  document.getElementById("btn-close-entry").onclick = () => closeModal("entry-modal");
  document.getElementById("btn-cancel-entry").onclick = () => closeModal("entry-modal");
  document.getElementById("btn-submit-entry").onclick = async () => {
    if (!entryModalConfig) return;
    const val = document.getElementById("entry-modal-input").value.trim();
    try {
      await entryModalConfig.onSubmit(val);
      closeModal("entry-modal");
    } catch (err) {
      showToast(`Gagal: ${err}`);
    }
  };
  document.getElementById("btn-close-action").onclick = () => closeModal("action-modal");

  // Settings
  document.getElementById("btn-close-settings").onclick = () => closeModal("settings-modal");
  document.getElementById("btn-done-settings").onclick = () => closeModal("settings-modal");
  document.getElementById("set-theme").onchange = (e) => { settings.theme = e.target.value; saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-font-size").onchange = (e) => { settings.fontSize = Number(e.target.value); saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-tab-size").onchange = (e) => { settings.tabSize = Number(e.target.value); saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-word-wrap").onchange = (e) => { settings.wordWrap = e.target.checked; saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-auto-save").onchange = (e) => { settings.autoSave = e.target.checked; saveSettings(); };
  document.getElementById("set-lint").onchange = (e) => { settings.lint = e.target.checked; saveSettings(); reconfigureEditorSettings(); };

  // HTML Preview
  document.getElementById("btn-close-preview").onclick = () => closeModal("preview-modal");
  document.getElementById("btn-reload-preview").onclick = () => openHtmlPreview();

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshStorageStatus();
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewportHeight);
    window.visualViewport.addEventListener("scroll", syncViewportHeight);
  }
  window.addEventListener("resize", syncViewportHeight);
}

async function init() {
  syncViewportHeight();
  applySettingsToUI();

  editorView = new EditorView({
    state: makeEditorState("", "untitled.txt"),
    parent: document.getElementById("editor-container"),
  });

  setupAccessoryBar();
  bindEvents();
  await refreshStorageStatus();
  showWelcomeView();
}

init();
