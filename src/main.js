import "./style.css";
import { invoke } from "@tauri-apps/api/core";
import { basicSetup, EditorView } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { keymap } from "@codemirror/view";
import { undo, redo, cursorCharLeft, cursorCharRight } from "@codemirror/commands";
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

const langCompartment = new Compartment();
const themeCompartment = new Compartment();

let storageStatus = {
  primary_root: "/storage/emulated/0/AdCode",
  storage_base: "/storage/emulated/0",
  fallback_root: "",
  has_primary_access: false,
  error: "",
};

let workspaceRoot = "";
let entries = [];
let activePath = null;
let selectedDir = "";
let expandedDirs = new Set();
const tabs = new Map();
let currentTheme = localStorage.getItem("adcode_theme") || "dark";
let editorView = null;

let searchMode = "both";
let searchTimer = null;
let selectedTemplate = "web";
let projectBaseDir = "";
let browserCurrentPath = "";
let browserPurpose = "open"; // "open" | "pick_base"
let entryModalConfig = null;

const RECENT_KEY = "adcode_recent_workspaces";
const LAST_WS_KEY = "adcode_last_workspace";

const SVG_CHEVRON =
  '<svg class="tree-chevron" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
const SVG_FOLDER =
  '<svg class="folder-icon" viewBox="0 0 24 24"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>';
const SVG_SEARCH_SM =
  '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
const SVG_MORE =
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/></svg>';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normPath(p) {
  return String(p || "").replace(/\\/g, "/").replace(/\/+$/, "") || "/";
}

function baseName(p) {
  const n = normPath(p);
  const parts = n.split("/");
  return parts[parts.length - 1] || n;
}

function parentPath(p) {
  const n = normPath(p);
  const idx = n.lastIndexOf("/");
  if (idx <= 0) return "/";
  return n.slice(0, idx);
}

function joinPath(dir, name) {
  const d = normPath(dir);
  const clean = String(name || "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!clean) return d;
  return d === "/" ? `/${clean}` : `${d}/${clean}`;
}

function detectLanguage(filename) {
  const ext = (filename.split(".").pop() || "").toLowerCase();
  const map = {
    rs: { label: "Rust", color: "#fb923c", ext: rust() },
    py: { label: "Python", color: "#facc15", ext: python() },
    js: { label: "JavaScript", color: "#fde047", ext: javascript({ jsx: true }) },
    mjs: { label: "JavaScript", color: "#fde047", ext: javascript() },
    jsx: { label: "JSX", color: "#38bdf8", ext: javascript({ jsx: true }) },
    ts: { label: "TypeScript", color: "#60a5fa", ext: javascript({ typescript: true }) },
    tsx: { label: "TSX", color: "#60a5fa", ext: javascript({ typescript: true, jsx: true }) },
    c: { label: "C", color: "#94a3b8", ext: cpp() },
    h: { label: "C Header", color: "#94a3b8", ext: cpp() },
    cpp: { label: "C++", color: "#a78bfa", ext: cpp() },
    hpp: { label: "C++ Header", color: "#a78bfa", ext: cpp() },
    java: { label: "Java", color: "#f87171", ext: java() },
    kt: { label: "Kotlin", color: "#c084fc", ext: StreamLanguage.define(kotlin) },
    dart: { label: "Dart", color: "#2dd4bf", ext: StreamLanguage.define(dart) },
    cs: { label: "C#", color: "#4ade80", ext: StreamLanguage.define(csharp) },
    go: { label: "Go", color: "#22d3ee", ext: go() },
    php: { label: "PHP", color: "#818cf8", ext: php() },
    html: { label: "HTML", color: "#fb7185", ext: html() },
    htm: { label: "HTML", color: "#fb7185", ext: html() },
    css: { label: "CSS", color: "#38bdf8", ext: css() },
    json: { label: "JSON", color: "#fbbf24", ext: json() },
    sql: { label: "SQL", color: "#34d399", ext: sql() },
    md: { label: "Markdown", color: "#cbd5e1", ext: markdown() },
    xml: { label: "XML", color: "#fb923c", ext: xml() },
    svg: { label: "SVG", color: "#fb923c", ext: xml() },
    sh: { label: "Shell", color: "#4ade80", ext: StreamLanguage.define(shell) },
    bash: { label: "Bash", color: "#4ade80", ext: StreamLanguage.define(shell) },
    rb: { label: "Ruby", color: "#f43f5e", ext: StreamLanguage.define(ruby) },
    lua: { label: "Lua", color: "#60a5fa", ext: StreamLanguage.define(lua) },
    yaml: { label: "YAML", color: "#f9a8d4", ext: StreamLanguage.define(yaml) },
    yml: { label: "YAML", color: "#f9a8d4", ext: StreamLanguage.define(yaml) },
    toml: { label: "TOML", color: "#94a3b8", ext: StreamLanguage.define(toml) },
  };
  return map[ext] || { label: "Plain Text", color: "#94a3b8", ext: [] };
}

function getThemeExtension() {
  return currentTheme === "dark" ? oneDark : [];
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add("hidden"), 2200);
}

function logPanel(msg) {
  const out = document.getElementById("panel-output");
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  out.textContent += `[${hh}:${mm}:${ss}] ${msg}\n`;
  out.scrollTop = out.scrollHeight;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error("Clipboard fallback");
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
  const filtered = getRecentWorkspaces().filter((item) => item.path !== p);
  filtered.unshift({ name: baseName(p), path: p, lastOpened: Date.now() });
  localStorage.setItem(RECENT_KEY, JSON.stringify(filtered.slice(0, 10)));
  localStorage.setItem(LAST_WS_KEY, p);
}

function removeRecentWorkspace(path) {
  const filtered = getRecentWorkspaces().filter((item) => item.path !== path);
  localStorage.setItem(RECENT_KEY, JSON.stringify(filtered));
  if (localStorage.getItem(LAST_WS_KEY) === path) {
    localStorage.removeItem(LAST_WS_KEY);
  }
  renderRecent();
}

function renderRecent() {
  const box = document.getElementById("recent-list");
  const list = getRecentWorkspaces();
  if (!list.length) {
    box.innerHTML =
      '<div class="recent-empty">Belum ada folder terbaru. Buat proyek baru atau buka folder dari HP.</div>';
    return;
  }
  box.innerHTML = "";
  list.forEach((item) => {
    const row = document.createElement("div");
    row.className = "recent-item";
    row.addEventListener("click", () => openWorkspace(item.path));

    const info = document.createElement("div");
    info.className = "recent-info";
    info.innerHTML = `<strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.path)}</small>`;

    const rm = document.createElement("button");
    rm.className = "icon-btn sm";
    rm.title = "Hapus dari daftar";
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

function updateStorageBannerUI() {
  const banner = document.getElementById("storage-banner");
  const title = document.getElementById("storage-title");
  const desc = document.getElementById("storage-desc");
  banner.classList.remove("checking", "ok", "warn");

  if (storageStatus.has_primary_access) {
    banner.classList.add("ok");
    title.textContent = "Penyimpanan aktif (siap untuk MT Manager)";
    desc.textContent = storageStatus.primary_root;
  } else {
    banner.classList.add("warn");
    title.textContent = "Izin Akses Semua File belum aktif";
    desc.textContent =
      "Aktifkan lewat Pengaturan > Aplikasi > AdCode > Izin > Akses semua file, lalu ketuk Cek Ulang. Sementara memakai penyimpanan internal aplikasi.";
  }
}

async function refreshStorageStatus() {
  try {
    storageStatus = await invoke("check_storage_status");
    if (!projectBaseDir) {
      projectBaseDir = storageStatus.has_primary_access
        ? storageStatus.primary_root
        : storageStatus.fallback_root;
    }
    updateStorageBannerUI();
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
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}

function closeTopOverlay() {
  const ids = [
    "action-modal",
    "entry-modal",
    "browser-modal",
    "project-modal",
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

function showWelcomeView() {
  document.getElementById("welcome-view").classList.remove("hidden");
  document.getElementById("workspace-view").classList.add("hidden");
  document.getElementById("btn-save").classList.add("hidden");
  document.getElementById("header-folder-pill").classList.add("hidden");
  document.getElementById("status-cursor").textContent = "Siap";
  document.getElementById("status-lang").textContent = "AdCode";
  toggleDrawer(false);
  renderRecent();
}

function showWorkspaceView() {
  document.getElementById("welcome-view").classList.add("hidden");
  document.getElementById("workspace-view").classList.remove("hidden");
  document.getElementById("header-folder-pill").classList.remove("hidden");
  document.getElementById("header-folder-pill").textContent = baseName(workspaceRoot);
  document.getElementById("drawer-ws-name").textContent = baseName(workspaceRoot);
  document.getElementById("drawer-ws-path").textContent = workspaceRoot;
  updateSaveButton();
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
  document.getElementById("status-cursor").textContent =
    `Ln ${line.number}, Col ${pos - line.from + 1}`;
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
            saveActiveFile();
            return true;
          },
        },
      ]),
      langCompartment.of(lang.ext),
      themeCompartment.of(getThemeExtension()),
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
          }
        }
        if (update.selectionSet) {
          updateCursorStatus(update.state);
        }
      }),
    ],
  });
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
}

function applyTheme(theme) {
  currentTheme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("adcode_theme", theme);
  if (editorView) {
    editorView.dispatch({
      effects: themeCompartment.reconfigure(getThemeExtension()),
    });
  }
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
    updateSearchScopeDropdown();
    logPanel(`Workspace dibuka: ${p} (${list.length} item)`);

    const firstFile = list.find((e) => !e.is_dir);
    if (firstFile) {
      await openFile(firstFile.path, firstFile.name);
    }
  } catch (err) {
    showToast(`Gagal membuka folder: ${err}`);
    logPanel(`Error buka workspace ${p}: ${err}`);
  }
}

async function refreshFiles() {
  if (!workspaceRoot) return;
  try {
    entries = await invoke("list_files", { root: workspaceRoot });
    renderTree();
    updateSearchScopeDropdown();
  } catch (err) {
    showToast(`Gagal muat file: ${err}`);
  }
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
          entry: {
            name: seg,
            rel_path: relSoFar,
            path: joinPath(workspaceRoot, relSoFar),
            is_dir: true,
          },
          dirs: new Map(),
          files: [],
        });
      }
      cur = cur.dirs.get(seg);
    }
    if (item.is_dir) {
      const seg = parts[parts.length - 1];
      if (!cur.dirs.has(seg)) {
        cur.dirs.set(seg, { entry: item, dirs: new Map(), files: [] });
      }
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

    const row = document.createElement("div");
    row.className = "tree-row is-dir" + (selectedDir === e.path ? " active" : "");
    row.style.paddingLeft = `${10 + depth * 14}px`;

    const main = document.createElement("div");
    main.className = "tree-main";
    main.innerHTML = `${SVG_CHEVRON.replace(
      'tree-chevron"',
      `tree-chevron${isExpanded ? " open" : ""}"`
    )}${SVG_FOLDER}<span class="tree-label">${escapeHtml(e.name)}</span>`;
    main.addEventListener("click", () => {
      selectedDir = e.path;
      if (expandedDirs.has(e.path)) {
        expandedDirs.delete(e.path);
      } else {
        expandedDirs.add(e.path);
      }
      renderTree();
    });

    const acts = document.createElement("div");
    acts.className = "tree-actions";

    const addFileBtn = document.createElement("button");
    addFileBtn.className = "row-act";
    addFileBtn.title = `File baru di ${e.name}`;
    addFileBtn.textContent = "+F";
    addFileBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openCreateFileModal(e.path);
    });

    const addDirBtn = document.createElement("button");
    addDirBtn.className = "row-act";
    addDirBtn.title = `Folder baru di ${e.name}`;
    addDirBtn.textContent = "+D";
    addDirBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openCreateDirModal(e.path);
    });

    const searchBtn = document.createElement("button");
    searchBtn.className = "row-act";
    searchBtn.title = `Cari di folder ${e.name}`;
    searchBtn.innerHTML = SVG_SEARCH_SM;
    searchBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      toggleDrawer(false);
      openSearchModal(e.rel_path);
    });

    const moreBtn = document.createElement("button");
    moreBtn.className = "row-act";
    moreBtn.title = "Opsi folder";
    moreBtn.innerHTML = SVG_MORE;
    moreBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openActionSheet(e);
    });

    acts.appendChild(addFileBtn);
    acts.appendChild(addDirBtn);
    acts.appendChild(searchBtn);
    acts.appendChild(moreBtn);

    row.appendChild(main);
    row.appendChild(acts);
    container.appendChild(row);

    if (isExpanded) {
      renderTreeNode(dirNode, container, depth + 1);
    }
  }

  for (const f of sortedFiles) {
    const lang = detectLanguage(f.name);
    const row = document.createElement("div");
    row.className = "tree-row" + (activePath === f.path ? " active" : "");
    row.style.paddingLeft = `${24 + depth * 14}px`;

    const main = document.createElement("div");
    main.className = "tree-main";
    main.innerHTML = `<span class="lang-dot" style="background:${lang.color}"></span><span class="tree-label">${escapeHtml(f.name)}</span>`;
    main.addEventListener("click", async () => {
      selectedDir = parentPath(f.path);
      await openFile(f.path, f.name);
      toggleDrawer(false);
    });

    const acts = document.createElement("div");
    acts.className = "tree-actions";

    const moreBtn = document.createElement("button");
    moreBtn.className = "row-act";
    moreBtn.title = "Opsi file";
    moreBtn.innerHTML = SVG_MORE;
    moreBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openActionSheet(f);
    });

    acts.appendChild(moreBtn);
    row.appendChild(main);
    row.appendChild(acts);
    container.appendChild(row);
  }
}

function renderTree() {
  const box = document.getElementById("file-tree");
  box.innerHTML = "";
  if (!entries.length) {
    box.innerHTML =
      '<div class="tree-empty">Folder ini masih kosong. Ketuk + File atau + Folder untuk mulai.</div>';
    return;
  }
  const tree = buildTreeNodes(entries);
  renderTreeNode(tree, box, 0);
}

function renderTabs() {
  const bar = document.getElementById("tab-bar");
  bar.innerHTML = "";
  for (const [path, tab] of tabs.entries()) {
    const el = document.createElement("div");
    el.className = "tab" + (path === activePath ? " active" : "");
    el.addEventListener("click", () => switchTab(path));

    const label = document.createElement("span");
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

async function openFile(path, name) {
  const p = normPath(path);
  if (tabs.has(p)) {
    switchTab(p);
    return;
  }
  try {
    const content = await invoke("read_file", { path: p });
    const state = makeEditorState(content, name);
    tabs.set(p, { name, path: p, savedContent: content, dirty: false, state });
    switchTab(p);
    logPanel(`Dibuka: ${p}`);
  } catch (err) {
    showToast(`Gagal membuka: ${err}`);
    logPanel(`Error buka ${p}: ${err}`);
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
    effects: themeCompartment.reconfigure(getThemeExtension()),
  });
  document.getElementById("status-lang").textContent = detectLanguage(tab.name).label;
  updateCursorStatus(editorView.state);
  renderTabs();
  renderTree();
  updateSaveButton();
}

function closeTab(path, force = false) {
  const tab = tabs.get(path);
  if (!tab) return;
  if (!force && tab.dirty) {
    openActionSheetConfirm(
      `Tutup "${tab.name}"?`,
      "Perubahan yang belum disimpan akan hilang.",
      "Tutup Tanpa Simpan",
      () => closeTab(path, true)
    );
    return;
  }
  tabs.delete(path);
  if (activePath === path) {
    const remaining = [...tabs.keys()];
    if (remaining.length > 0) {
      switchTab(remaining[remaining.length - 1]);
    } else {
      activePath = null;
      document.getElementById("empty-editor").classList.remove("hidden");
      editorView.setState(makeEditorState("", "untitled.txt"));
      document.getElementById("status-lang").textContent = "AdCode";
      document.getElementById("status-cursor").textContent = "Siap";
    }
  }
  renderTabs();
  updateSaveButton();
}

async function saveActiveFile() {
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
    showToast(`Tersimpan: ${tab.name}`);
    logPanel(`Disimpan (${content.length} byte): ${activePath}`);
  } catch (err) {
    showToast(`Gagal simpan: ${err}`);
    logPanel(`Error simpan ${activePath}: ${err}`);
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
  if (expandedDirs.size > 0) {
    expandedDirs.add(workspaceRoot);
  }
}

/* Entry Modal Helpers */
function openEntryModal(cfg) {
  entryModalConfig = cfg;
  document.getElementById("entry-modal-title").textContent = cfg.title;
  document.getElementById("entry-modal-desc").textContent = cfg.desc || "";
  const input = document.getElementById("entry-modal-input");
  const targetBox = document.getElementById("entry-target-box");
  const submitBtn = document.getElementById("btn-submit-entry");

  submitBtn.textContent = cfg.submitLabel || "Simpan";
  submitBtn.className = cfg.danger ? "btn-danger" : "btn-primary";

  if (cfg.hideInput) {
    input.classList.add("hidden");
  } else {
    input.classList.remove("hidden");
    input.value = cfg.initialValue || "";
    input.placeholder = cfg.placeholder || "";
  }

  const updatePreview = () => {
    if (!cfg.previewFn) {
      targetBox.classList.add("hidden");
      return;
    }
    targetBox.classList.remove("hidden");
    targetBox.textContent = cfg.previewFn(input.value.trim());
  };
  input.oninput = updatePreview;
  updatePreview();

  openModal("entry-modal");
  if (!cfg.hideInput) {
    setTimeout(() => input.focus(), 60);
  }
}

function openCreateFileModal(baseDir) {
  const dir = normPath(baseDir || selectedDir || workspaceRoot);
  openEntryModal({
    title: "Buat File Baru",
    desc: "Ketik nama file (boleh pakai subfolder, contoh: utils/helper.js).",
    placeholder: "contoh: index.html atau app.py",
    submitLabel: "Buat File",
    previewFn: (val) => `Lokasi: ${joinPath(dir, val || "<nama-file>")}`,
    onSubmit: async (val) => {
      if (!val) return showToast("Nama file tidak boleh kosong");
      const full = joinPath(dir, val);
      const created = await invoke("create_file", { path: full });
      expandParents(created);
      await refreshFiles();
      await openFile(created, baseName(created));
      toggleDrawer(false);
      showToast(`File dibuat: ${baseName(created)}`);
      logPanel(`File dibuat: ${created}`);
    },
  });
}

function openCreateDirModal(baseDir) {
  const dir = normPath(baseDir || selectedDir || workspaceRoot);
  openEntryModal({
    title: "Buat Folder Baru",
    desc: "Ketik nama folder baru (bisa bersarang, contoh: src/components).",
    placeholder: "contoh: components",
    submitLabel: "Buat Folder",
    previewFn: (val) => `Lokasi: ${joinPath(dir, val || "<nama-folder>")}`,
    onSubmit: async (val) => {
      if (!val) return showToast("Nama folder tidak boleh kosong");
      const full = joinPath(dir, val);
      const created = await invoke("create_dir", { path: full });
      expandParents(created);
      expandedDirs.add(created);
      selectedDir = created;
      await refreshFiles();
      showToast(`Folder dibuat: ${baseName(created)}`);
      logPanel(`Folder dibuat: ${created}`);
    },
  });
}

function openRenameModal(entry) {
  const dir = parentPath(entry.path);
  openEntryModal({
    title: `Ganti Nama ${entry.is_dir ? "Folder" : "File"}`,
    desc: "Masukkan nama baru:",
    initialValue: entry.name,
    submitLabel: "Ganti Nama",
    previewFn: (val) => `Hasil: ${joinPath(dir, val || entry.name)}`,
    onSubmit: async (val) => {
      if (!val || val === entry.name) return;
      const target = joinPath(dir, val);
      await invoke("rename_entry", { oldPath: entry.path, newPath: target });
      if (tabs.has(entry.path)) {
        const t = tabs.get(entry.path);
        tabs.delete(entry.path);
        t.path = target;
        t.name = baseName(target);
        tabs.set(target, t);
        if (activePath === entry.path) activePath = target;
        renderTabs();
      }
      await refreshFiles();
      showToast("Berhasil diganti nama");
      logPanel(`Rename: ${entry.path} -> ${target}`);
    },
  });
}

function openActionSheetConfirm(title, desc, btnLabel, onConfirm) {
  openEntryModal({
    title,
    desc,
    hideInput: true,
    danger: true,
    submitLabel: btnLabel,
    onSubmit: async () => {
      await onConfirm();
    },
  });
}

function openActionSheet(entry) {
  document.getElementById("action-title").textContent = entry.name;
  document.getElementById("action-path").textContent = entry.path;
  const list = document.getElementById("action-list");
  list.innerHTML = "";

  const items = [];
  if (entry.is_dir) {
    items.push({
      label: "Buat File di dalam folder ini",
      fn: () => openCreateFileModal(entry.path),
    });
    items.push({
      label: "Buat Subfolder di dalam folder ini",
      fn: () => openCreateDirModal(entry.path),
    });
    items.push({
      label: "Cari di dalam folder ini",
      fn: () => {
        toggleDrawer(false);
        openSearchModal(entry.rel_path);
      },
    });
  }
  items.push({
    label: "Ganti Nama",
    fn: () => openRenameModal(entry),
  });
  items.push({
    label: "Salin Path Lengkap",
    fn: () => copyText(entry.path),
  });
  items.push({
    label: `Hapus ${entry.is_dir ? "Folder" : "File"}`,
    danger: true,
    fn: () =>
      openActionSheetConfirm(
        `Hapus "${entry.name}"?`,
        entry.is_dir
          ? "Semua isi di dalam folder ini akan terhapus permanen dari penyimpanan HP."
          : "File akan terhapus permanen dari penyimpanan HP.",
        "Hapus",
        async () => {
          await invoke("delete_entry", { path: entry.path });
          for (const key of [...tabs.keys()]) {
            if (key === entry.path || key.startsWith(entry.path + "/")) {
              closeTab(key, true);
            }
          }
          await refreshFiles();
          showToast("Berhasil dihapus");
          logPanel(`Dihapus: ${entry.path}`);
        }
      ),
  });

  items.forEach((it) => {
    const btn = document.createElement("button");
    btn.className = "sheet-item" + (it.danger ? " danger" : "");
    btn.textContent = it.label;
    btn.addEventListener("click", () => {
      closeModal("action-modal");
      it.fn();
    });
    list.appendChild(btn);
  });

  openModal("action-modal");
}

/* Search Modal */
function updateSearchScopeDropdown(preselectRel = "") {
  const select = document.getElementById("search-scope");
  const current = preselectRel || select.value || "";
  select.innerHTML = "";

  const rootOpt = document.createElement("option");
  rootOpt.value = "";
  rootOpt.textContent = `Seluruh proyek (${baseName(workspaceRoot) || "-"})`;
  select.appendChild(rootOpt);

  entries
    .filter((e) => e.is_dir)
    .sort((a, b) => a.rel_path.localeCompare(b.rel_path))
    .forEach((dir) => {
      const opt = document.createElement("option");
      opt.value = dir.rel_path;
      opt.textContent = dir.rel_path;
      select.appendChild(opt);
    });

  select.value = [...select.options].some((o) => o.value === current) ? current : "";
}

function openSearchModal(scopeRel = "") {
  if (!workspaceRoot) {
    showToast("Buka folder proyek terlebih dahulu");
    return;
  }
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
    meta.textContent = scopeRel
      ? `Cakupan folder: ${scopeRel}`
      : `Cakupan: seluruh proyek (${baseName(workspaceRoot)})`;
    box.innerHTML = '<div class="modal-item"><small>Ketik kata kunci untuk mulai mencari.</small></div>';
    return;
  }

  try {
    const hits = await invoke("search_in_workspace", {
      root: workspaceRoot,
      scopeRel,
      query: q,
      mode: searchMode,
    });
    meta.textContent = `${hits.length} hasil ditemukan${scopeRel ? ` di "${scopeRel}"` : ""}`;
    box.innerHTML = "";

    if (!hits.length) {
      box.innerHTML = '<div class="modal-item"><small>Tidak ada hasil yang cocok.</small></div>';
      return;
    }

    hits.forEach((h) => {
      const item = document.createElement("div");
      item.className = "modal-item";
      const badge = h.is_file_match ? (h.is_dir ? "Folder" : "File") : `Baris ${h.line}`;
      item.innerHTML = `
        <div class="modal-item-top">
          <strong>${escapeHtml(baseName(h.path))}</strong>
          <span class="hit-badge">${escapeHtml(badge)}</span>
        </div>
        <small>${escapeHtml(h.rel_path)}</small>
        ${h.is_file_match ? "" : `<small>${escapeHtml(h.preview)}</small>`}
      `;
      item.addEventListener("click", async () => {
        closeModal("search-modal");
        if (h.is_dir) {
          expandedDirs.add(h.path);
          selectedDir = h.path;
          renderTree();
          toggleDrawer(true);
          return;
        }
        await openFile(h.path, baseName(h.path));
        if (!h.is_file_match && editorView) {
          const lineNum = Math.min(Math.max(1, h.line), editorView.state.doc.lines);
          const lineInfo = editorView.state.doc.line(lineNum);
          editorView.dispatch({
            selection: { anchor: lineInfo.from },
            scrollIntoView: true,
          });
          editorView.focus();
        }
      });
      box.appendChild(item);
    });
  } catch (err) {
    meta.textContent = `Error: ${err}`;
  }
}

/* Folder Browser Modal */
function renderBrowserShortcuts() {
  const bar = document.getElementById("browser-shortcuts");
  bar.innerHTML = "";
  const list = [
    { label: "AdCode", path: storageStatus.primary_root },
    { label: "Memori HP", path: storageStatus.storage_base },
    { label: "Download", path: `${storageStatus.storage_base}/Download` },
    { label: "Documents", path: `${storageStatus.storage_base}/Documents` },
  ];
  if (storageStatus.fallback_root) {
    list.push({ label: "Internal App", path: storageStatus.fallback_root });
  }
  list.forEach((s) => {
    const b = document.createElement("button");
    b.className = "chip-btn";
    b.textContent = s.label;
    b.addEventListener("click", () => loadBrowserDir(s.path));
    bar.appendChild(b);
  });
}

async function loadBrowserDir(dir) {
  const target = normPath(dir);
  const listBox = document.getElementById("browser-list");
  const pathLabel = document.getElementById("browser-current-path");
  pathLabel.textContent = target;
  browserCurrentPath = target;

  try {
    const dirs = await invoke("list_directories", { path: target });
    listBox.innerHTML = "";
    if (!dirs.length) {
      listBox.innerHTML =
        '<div class="modal-item"><small>Tidak ada subfolder di sini. Ketuk "Pilih Folder Ini" atau "+ Folder".</small></div>';
      return;
    }
    dirs.forEach((d) => {
      const row = document.createElement("div");
      row.className = "browser-row";
      row.innerHTML = `${SVG_FOLDER}<span>${escapeHtml(d.name)}</span>`;
      row.addEventListener("click", () => loadBrowserDir(d.path));
      listBox.appendChild(row);
    });
  } catch (err) {
    listBox.innerHTML = `<div class="modal-item"><small>Tidak bisa membaca folder: ${escapeHtml(
      String(err)
    )}</small></div>`;
  }
}

function openFolderBrowser(purpose) {
  browserPurpose = purpose;
  document.getElementById("browser-title").textContent =
    purpose === "pick_base" ? "Pilih Lokasi Induk Proyek" : "Buka Folder yang Ada";
  renderBrowserShortcuts();
  const start =
    purpose === "pick_base"
      ? projectBaseDir || storageStatus.primary_root
      : storageStatus.has_primary_access
        ? storageStatus.primary_root
        : storageStatus.fallback_root;
  openModal("browser-modal");
  loadBrowserDir(start);
}

/* New Project Modal */
function openNewProjectModal() {
  if (!projectBaseDir) {
    projectBaseDir = storageStatus.has_primary_access
      ? storageStatus.primary_root
      : storageStatus.fallback_root;
  }
  document.getElementById("project-base-preview").textContent = projectBaseDir;
  const input = document.getElementById("project-name-input");
  input.value = "";
  openModal("project-modal");
  setTimeout(() => input.focus(), 60);
}

/* Command Palette */
const commands = [
  { label: "Buat Folder Proyek Baru", action: () => openNewProjectModal() },
  { label: "Buka Folder yang Ada", action: () => openFolderBrowser("open") },
  { label: "Simpan File Aktif", action: () => saveActiveFile() },
  { label: "Buat File Baru", action: () => workspaceRoot && openCreateFileModal(selectedDir || workspaceRoot) },
  { label: "Buat Folder Baru", action: () => workspaceRoot && openCreateDirModal(selectedDir || workspaceRoot) },
  { label: "Cari File & Kode di Folder", action: () => openSearchModal("") },
  {
    label: "Find & Replace di File Aktif",
    action: () => activePath && editorView && openSearchPanel(editorView),
  },
  {
    label: "Tutup Panel Find di File",
    action: () => editorView && closeSearchPanel(editorView),
  },
  {
    label: "Ganti Tema (Dark / Light)",
    action: () => applyTheme(currentTheme === "dark" ? "light" : "dark"),
  },
  {
    label: "Buka / Tutup Panel Log & Path",
    action: () => document.getElementById("bottom-panel").classList.toggle("hidden"),
  },
  { label: "Kembali ke Layar Awal AdCode", action: () => showWelcomeView() },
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
      item.addEventListener("click", () => {
        closeModal("palette-modal");
        cmd.action();
      });
      list.appendChild(item);
    });
}

function setupAccessoryBar() {
  const bar = document.getElementById("accessory-bar");
  bar.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (!editorView || !activePath) return;
      const ins = btn.dataset.insert;
      const act = btn.dataset.action;
      if (ins !== undefined) {
        editorView.dispatch(editorView.state.replaceSelection(ins));
      } else if (act === "tab") {
        editorView.dispatch(editorView.state.replaceSelection("  "));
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
  // Tap outside any modal card closes the modal
  ["search-modal", "palette-modal", "project-modal", "browser-modal", "entry-modal", "action-modal"].forEach(
    (id) => {
      const modal = document.getElementById(id);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal(id);
      });
    }
  );

  // Escape closes top-most overlay
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeTopOverlay();
  });

  // Topbar
  document.getElementById("btn-explorer").onclick = () => toggleDrawer();
  document.getElementById("btn-close-drawer").onclick = () => toggleDrawer(false);
  document.getElementById("drawer-backdrop").onclick = () => toggleDrawer(false);
  document.getElementById("btn-save").onclick = () => saveActiveFile();
  document.getElementById("btn-theme").onclick = () =>
    applyTheme(currentTheme === "dark" ? "light" : "dark");
  document.getElementById("btn-search").onclick = () => openSearchModal("");
  document.getElementById("btn-palette").onclick = () => {
    renderPalette("");
    const input = document.getElementById("palette-input");
    input.value = "";
    openModal("palette-modal");
    setTimeout(() => input.focus(), 60);
  };

  // Welcome
  document.getElementById("btn-recheck-storage").onclick = async () => {
    await refreshStorageStatus();
    showToast(
      storageStatus.has_primary_access
        ? "Izin penyimpanan aktif"
        : "Izin belum aktif di Pengaturan HP"
    );
  };
  document.getElementById("btn-welcome-new").onclick = () => openNewProjectModal();
  document.getElementById("btn-welcome-open").onclick = () => openFolderBrowser("open");

  // Empty editor buttons
  document.getElementById("btn-empty-explorer").onclick = () => toggleDrawer(true);
  document.getElementById("btn-empty-newfile").onclick = () => openCreateFileModal(workspaceRoot);

  // Drawer buttons
  document.getElementById("btn-new-file").onclick = () =>
    openCreateFileModal(selectedDir || workspaceRoot);
  document.getElementById("btn-new-dir").onclick = () =>
    openCreateDirModal(selectedDir || workspaceRoot);
  document.getElementById("btn-drawer-refresh").onclick = () => {
    refreshFiles();
    showToast("Daftar file diperbarui");
  };
  document.getElementById("btn-switch-workspace").onclick = () => {
    toggleDrawer(false);
    openFolderBrowser("open");
  };
  document.getElementById("btn-go-welcome").onclick = () => showWelcomeView();
  document.getElementById("drawer-ws-path").onclick = () =>
    workspaceRoot && copyText(workspaceRoot);

  // Bottom panel
  document.getElementById("btn-panel-toggle").onclick = () =>
    document.getElementById("bottom-panel").classList.toggle("hidden");
  document.getElementById("btn-close-panel").onclick = () =>
    document.getElementById("bottom-panel").classList.add("hidden");
  document.getElementById("btn-copy-ws-path").onclick = () =>
    workspaceRoot && copyText(workspaceRoot);

  // Search modal
  document.getElementById("btn-close-search").onclick = () => closeModal("search-modal");
  document.getElementById("btn-done-search").onclick = () => closeModal("search-modal");
  document.getElementById("search-scope").onchange = () => runWorkspaceSearch();
  document.getElementById("btn-clear-search").onclick = () => {
    const input = document.getElementById("search-input");
    input.value = "";
    runWorkspaceSearch();
    input.focus();
  };
  document.getElementById("search-input").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runWorkspaceSearch, 140);
  });
  document.querySelectorAll("[data-search-mode]").forEach((btn) => {
    btn.onclick = () => {
      searchMode = btn.dataset.searchMode;
      document
        .querySelectorAll("[data-search-mode]")
        .forEach((b) => b.classList.toggle("active", b === btn));
      runWorkspaceSearch();
    };
  });

  // Palette modal
  document.getElementById("btn-close-palette").onclick = () => closeModal("palette-modal");
  document.getElementById("btn-done-palette").onclick = () => closeModal("palette-modal");
  document.getElementById("palette-input").addEventListener("input", (e) =>
    renderPalette(e.target.value)
  );

  // New project modal
  document.getElementById("btn-close-project").onclick = () => closeModal("project-modal");
  document.getElementById("btn-cancel-project").onclick = () => closeModal("project-modal");
  document.getElementById("btn-pick-project-base").onclick = () => openFolderBrowser("pick_base");
  document.querySelectorAll("#template-pills .tpl-btn").forEach((btn) => {
    btn.onclick = () => {
      selectedTemplate = btn.dataset.tpl;
      document
        .querySelectorAll("#template-pills .tpl-btn")
        .forEach((b) => b.classList.toggle("active", b === btn));
    };
  });
  document.getElementById("btn-submit-project").onclick = async () => {
    const name = document.getElementById("project-name-input").value.trim();
    if (!name) return showToast("Isi nama folder proyek dulu");
    try {
      const createdPath = await invoke("create_project_folder", {
        baseDir: projectBaseDir,
        name,
        template: selectedTemplate,
      });
      closeModal("project-modal");
      await openWorkspace(createdPath);
      showToast(`Proyek dibuat di ${createdPath}`);
    } catch (err) {
      showToast(`Gagal buat proyek: ${err}`);
      logPanel(`Error buat proyek: ${err}`);
    }
  };

  // Folder browser modal
  document.getElementById("btn-close-browser").onclick = () => closeModal("browser-modal");
  document.getElementById("btn-cancel-browser").onclick = () => closeModal("browser-modal");
  document.getElementById("btn-browser-up").onclick = () =>
    loadBrowserDir(parentPath(browserCurrentPath));
  document.getElementById("btn-browser-mkdir").onclick = () => {
    openEntryModal({
      title: "Buat Folder di Sini",
      desc: "Folder akan langsung dibuat di penyimpanan HP:",
      placeholder: "nama-folder",
      submitLabel: "Buat",
      previewFn: (val) => `Lokasi: ${joinPath(browserCurrentPath, val || "<nama-folder>")}`,
      onSubmit: async (val) => {
        if (!val) return;
        const created = await invoke("create_dir", {
          path: joinPath(browserCurrentPath, val),
        });
        await loadBrowserDir(created);
        showToast(`Folder dibuat: ${baseName(created)}`);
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

  // Entry modal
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
      logPanel(`Error: ${err}`);
    }
  };

  // Action sheet
  document.getElementById("btn-close-action").onclick = () => closeModal("action-modal");

  // Re-check storage when returning from Android Settings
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
  applyTheme(currentTheme);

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
