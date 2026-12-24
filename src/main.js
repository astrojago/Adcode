import "./style.css";
import { invoke } from "@tauri-apps/api/core";
import { basicSetup, EditorView } from "codemirror";
import { Compartment, EditorState } from "@codemirror/state";
import { StreamLanguage, foldAll, unfoldAll, indentUnit } from "@codemirror/language";
import { keymap, highlightWhitespace, highlightTrailingWhitespace } from "@codemirror/view";
import {
  undo,
  redo,
  cursorCharLeft,
  cursorCharRight,
  toggleComment,
  copyLineUp,
  copyLineDown,
  moveLineUp,
  moveLineDown,
  deleteLine,
  indentMore,
  indentLess,
  selectAll,
} from "@codemirror/commands";
import { openSearchPanel, closeSearchPanel, selectNextOccurrence } from "@codemirror/search";
import { vscodeDark, vscodeLight } from "./theme.js";
import { createSyntaxLinter } from "./lint.js";

const langComp = new Compartment();
const themeComp = new Compartment();
const wrapComp = new Compartment();
const tabComp = new Compartment();
const lintComp = new Compartment();
const wsComp = new Compartment();

const SETTINGS_KEY = "adcode_settings";
const RECENT_KEY = "adcode_recent_workspaces";
const TABS_KEY_PREFIX = "adcode_tabs_";
const TERM_MODE_KEY = "adcode_term_mode";
const TERM_HIST_KEY = "adcode_term_history";
const TERMUX_CFG_KEY = "adcode_termux_cfg";
const GIT_CFG_PREFIX = "adcode_git_cfg_";
const GIT_LAST_TOKEN_KEY = "adcode_git_last_token";
const SIDEBAR_OPEN_KEY = "adcode_desktop_sidebar";

const RUNNABLE_EXTS = new Set([
  "py", "js", "mjs", "cjs", "ts", "rs", "c", "cpp", "sh", "bash",
  "go", "php", "rb", "lua", "java", "kt", "dart",
]);

const PREVIEWABLE_EXTS = new Set(["html", "htm", "md"]);

// Lazy-loaded language definitions to keep startup RAM & JS parse time ultra-light
const langCache = new Map();
const langLoading = new Map();

const loadLegacyMode = (loader) => loader().then((mode) => StreamLanguage.define(mode));

const LANG_META = {
  rs: { label: "Rust", color: "#dea584", load: () => import("@codemirror/lang-rust").then((m) => m.rust()) },
  py: { label: "Python", color: "#3572a5", load: () => import("@codemirror/lang-python").then((m) => m.python()) },
  js: { label: "JavaScript", color: "#f1e05a", load: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })) },
  mjs: { label: "JavaScript", color: "#f1e05a", load: () => import("@codemirror/lang-javascript").then((m) => m.javascript()) },
  cjs: { label: "JavaScript", color: "#f1e05a", load: () => import("@codemirror/lang-javascript").then((m) => m.javascript()) },
  jsx: { label: "JSX", color: "#61dafb", load: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })) },
  ts: { label: "TypeScript", color: "#3178c6", load: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ typescript: true })) },
  tsx: { label: "TSX", color: "#3178c6", load: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ typescript: true, jsx: true })) },
  c: { label: "C", color: "#a8b9cc", load: () => import("@codemirror/lang-cpp").then((m) => m.cpp()) },
  h: { label: "C Header", color: "#a8b9cc", load: () => import("@codemirror/lang-cpp").then((m) => m.cpp()) },
  cpp: { label: "C++", color: "#f34b7d", load: () => import("@codemirror/lang-cpp").then((m) => m.cpp()) },
  hpp: { label: "C++ Header", color: "#f34b7d", load: () => import("@codemirror/lang-cpp").then((m) => m.cpp()) },
  java: { label: "Java", color: "#b07219", load: () => import("@codemirror/lang-java").then((m) => m.java()) },
  kt: { label: "Kotlin", color: "#a97bff", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/clike").then((m) => m.kotlin)) },
  dart: { label: "Dart", color: "#00b4ab", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/clike").then((m) => m.dart)) },
  cs: { label: "C#", color: "#178600", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/clike").then((m) => m.csharp)) },
  go: { label: "Go", color: "#00add8", load: () => import("@codemirror/lang-go").then((m) => m.go()) },
  php: { label: "PHP", color: "#777bb4", load: () => import("@codemirror/lang-php").then((m) => m.php()) },
  html: { label: "HTML", color: "#e34c26", load: () => import("@codemirror/lang-html").then((m) => m.html()) },
  htm: { label: "HTML", color: "#e34c26", load: () => import("@codemirror/lang-html").then((m) => m.html()) },
  css: { label: "CSS", color: "#563d7c", load: () => import("@codemirror/lang-css").then((m) => m.css()) },
  json: { label: "JSON", color: "#cbcb41", load: () => import("@codemirror/lang-json").then((m) => m.json()) },
  sql: { label: "SQL", color: "#e38c00", load: () => import("@codemirror/lang-sql").then((m) => m.sql()) },
  md: { label: "Markdown", color: "#083fa1", load: () => import("@codemirror/lang-markdown").then((m) => m.markdown()) },
  xml: { label: "XML", color: "#e37933", load: () => import("@codemirror/lang-xml").then((m) => m.xml()) },
  svg: { label: "SVG", color: "#ffb13b", load: () => import("@codemirror/lang-xml").then((m) => m.xml()) },
  sh: { label: "Shell", color: "#89e051", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/shell").then((m) => m.shell)) },
  bash: { label: "Bash", color: "#89e051", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/shell").then((m) => m.shell)) },
  rb: { label: "Ruby", color: "#cc342d", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/ruby").then((m) => m.ruby)) },
  lua: { label: "Lua", color: "#000080", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/lua").then((m) => m.lua)) },
  yaml: { label: "YAML", color: "#cb171e", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/yaml").then((m) => m.yaml)) },
  yml: { label: "YAML", color: "#cb171e", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/yaml").then((m) => m.yaml)) },
  toml: { label: "TOML", color: "#9c4221", load: () => loadLegacyMode(() => import("@codemirror/legacy-modes/mode/toml").then((m) => m.toml)) },
};

const defaultSettings = {
  theme: "dark",
  fontSize: 13,
  tabSize: 2,
  wordWrap: false,
  autoSave: false,
  trimTrailingWhitespace: false,
  insertFinalNewline: true,
  renderWhitespace: false,
  lint: true,
  strictLint: false,
};

let settings = { ...defaultSettings };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  settings = { ...defaultSettings, ...saved };
} catch {}

let desktopSidebarOpen = localStorage.getItem(SIDEBAR_OPEN_KEY) !== "false";
let termMode = localStorage.getItem(TERM_MODE_KEY) === "termux" ? "termux" : "local";
let termuxConfig = { url: "http://127.0.0.1:7878", token: "" };
try {
  const savedTx = JSON.parse(localStorage.getItem(TERMUX_CFG_KEY) || "{}");
  if (savedTx.url) termuxConfig.url = String(savedTx.url);
  if (savedTx.token) termuxConfig.token = String(savedTx.token);
} catch {}

let termHistory = [];
try {
  const savedH = JSON.parse(localStorage.getItem(TERM_HIST_KEY) || "[]");
  if (Array.isArray(savedH)) termHistory = savedH.slice(-80);
} catch {}
let termHistIdx = termHistory.length;
let termCwd = "/storage/emulated/0/AdCode";
let termRunning = false;
let bridgeOnline = null; // null | true | false

let storageStatus = {
  primary_root: "/storage/emulated/0/AdCode",
  storage_base: "/storage/emulated/0",
  downloads_dir: "/storage/emulated/0/Download",
  documents_dir: "/storage/emulated/0/Documents",
  platform: "android",
  has_primary_access: false,
  error: "",
};

let workspaceRoot = "";
let entries = [];
let activePath = null;
let selectedDir = "";
let expandedDirs = new Set();
const tabs = new Map(); // path -> { name, path, savedDoc, dirty, state, diagnostics }
let editorView = null;
let autoSaveTimer = null;
let panelTab = "terminal"; // "terminal" | "problems" | "log"
let drawerTab = "files"; // "files" | "git" | "outline"
let currentPreviewUrl = "";
let closedTabsStack = [];
let draggedTabPath = null;
let outlineTimer = null;
let localGitBranch = "";
let zenMode = false;

let gitConfig = { repo: "", branch: "main", token: "" };
let gitChanges = []; // [{ rel_path, status: "M" | "U" | "D", localSha }]
let gitStatusMap = new Map(); // rel_path -> "M" | "U" | "D"
let gitRemoteTreeMap = new Map(); // rel_path -> { sha, size }
let gitLastCommitSha = "";
let gitLastTreeSha = "";
let gitIsEmptyRepo = false;
let gitBusy = false;

let searchMode = "both";
let searchTimer = null;
let selectedTemplate = "web";
let projectBaseDir = "";
let browserCurrentPath = "";
let browserPurpose = "open"; // "open" | "pick_base" | "pick_zip"
let entryModalConfig = null;
let entryModalSettled = false;

let quickItems = [];
let quickSelectedIdx = 0;
let paletteItems = [];
let paletteSelectedIdx = 0;

const SVG_CHEVRON =
  '<svg class="tree-chevron" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
const SVG_FOLDER =
  '<svg class="folder-icon" viewBox="0 0 24 24"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>';
const SVG_ZIP =
  '<svg class="folder-icon" viewBox="0 0 24 24"><path d="M4 6h16v12H4z"/><path d="M12 6v12M10 9h4M10 12h4M10 15h4"/></svg>';
const SVG_SEARCH_SM =
  '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>';
const SVG_MORE =
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/></svg>';

const isDesktopViewport = () => window.innerWidth >= 768;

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
const getExt = (filename) => {
  const parts = String(filename || "").split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
};
const shQuote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function detectLanguage(filename) {
  const lower = String(filename || "").toLowerCase();
  if (lower === "dockerfile") return { label: "Dockerfile", color: "#38bdf8", badge: "DK", ext: [] };
  if (lower === "makefile") return { label: "Makefile", color: "#a3e635", badge: "MK", ext: [] };
  if (lower.startsWith(".git")) return { label: "Git Config", color: "#f97316", badge: "GT", ext: [] };
  const ext = getExt(filename);
  const meta = LANG_META[ext];
  if (!meta) return { label: "Plain Text", color: "#8b949e", badge: "≡", ext: [] };
  const BADGE_MAP = {
    rs: "RS", py: "PY", js: "JS", mjs: "JS", cjs: "JS", jsx: "JX",
    ts: "TS", tsx: "TX", c: "C", h: "H", cpp: "C+", hpp: "H+",
    java: "JV", kt: "KT", dart: "DT", cs: "C#", go: "GO", php: "PH",
    html: "<>", htm: "<>", css: "#", json: "{}", sql: "SQ", md: "MD",
    xml: "<>", svg: "SV", sh: "$", bash: "$", rb: "RB", lua: "LU",
    yaml: "YM", yml: "YM", toml: "TM",
  };
  return {
    label: meta.label,
    color: meta.color,
    badge: BADGE_MAP[ext] || ext.slice(0, 2).toUpperCase() || "≡",
    ext: langCache.get(ext) || [],
  };
}

function fileIconHtml(filename) {
  const info = detectLanguage(filename);
  return `<span class="file-icon" style="color:${info.color}">${esc(info.badge)}</span>`;
}

async function loadLanguageExtension(filename) {
  const ext = getExt(filename);
  const meta = LANG_META[ext];
  if (!meta) return [];
  if (langCache.has(ext)) return langCache.get(ext);
  if (langLoading.has(ext)) return langLoading.get(ext);

  const p = meta
    .load()
    .then((loaded) => {
      langCache.set(ext, loaded);
      langLoading.delete(ext);
      return loaded;
    })
    .catch(() => {
      langLoading.delete(ext);
      return [];
    });
  langLoading.set(ext, p);
  return p;
}

async function ensureTabLanguage(tab) {
  if (!tab) return;
  const extKey = getExt(tab.name);
  if (!LANG_META[extKey]) {
    if (activePath === tab.path && editorView) {
      editorView.dispatch({ effects: langComp.reconfigure([]) });
    } else if (tab.state) {
      tab.state = tab.state.update({ effects: langComp.reconfigure([]) }).state;
    }
    return;
  }
  const loaded = await loadLanguageExtension(tab.name);
  if (!tabs.has(tab.path)) return;
  if (activePath === tab.path && editorView) {
    editorView.dispatch({ effects: langComp.reconfigure(loaded) });
    tab.state = editorView.state;
  } else if (tab.state) {
    tab.state = tab.state.update({ effects: langComp.reconfigure(loaded) }).state;
  }
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2300);
}

function logPanel(msg) {
  const out = document.getElementById("panel-output");
  const d = new Date();
  const ts = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
  out.textContent += `[${ts}] ${msg}\n`;
  out.scrollTop = out.scrollHeight;
}

async function copyText(text, label = "Disalin ke clipboard") {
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
  showToast(label);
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
  const fontSel = document.getElementById("set-font-size");
  if (![...fontSel.options].some((o) => Number(o.value) === settings.fontSize)) {
    const opt = document.createElement("option");
    opt.value = String(settings.fontSize);
    opt.textContent = `${settings.fontSize} px`;
    fontSel.appendChild(opt);
  }
  fontSel.value = String(settings.fontSize);
  document.getElementById("set-tab-size").value = String(settings.tabSize);
  document.getElementById("set-word-wrap").checked = !!settings.wordWrap;
  document.getElementById("set-auto-save").checked = !!settings.autoSave;
  document.getElementById("set-trim-ws").checked = !!settings.trimTrailingWhitespace;
  document.getElementById("set-final-nl").checked = !!settings.insertFinalNewline;
  document.getElementById("set-render-ws").checked = !!settings.renderWhitespace;
  document.getElementById("set-lint").checked = !!settings.lint;
  document.getElementById("set-strict-lint").checked = !!settings.strictLint;
  document.getElementById("btn-wrap-toggle").textContent = settings.wordWrap ? "Wrap: On" : "Wrap";
  document.getElementById("status-indent").textContent = `Spaces: ${settings.tabSize}`;
}

function makeSyntaxLinter(filePath, filename) {
  return createSyntaxLinter(
    () => filename,
    () => !!settings.lint,
    (diags) => {
      if (!activePath || activePath !== filePath || !tabs.has(activePath)) return;
      const tab = tabs.get(activePath);
      tab.diagnostics = diags;
      renderTabs();
      renderTree();
      renderProblemsUI();
    },
    () => !!settings.strictLint
  );
}

function getTabSizeExt() {
  return [EditorState.tabSize.of(settings.tabSize), indentUnit.of(" ".repeat(settings.tabSize))];
}

function getThemeExt() {
  return settings.theme === "dark" ? vscodeDark : vscodeLight;
}

function getWrapExt() {
  return settings.wordWrap ? EditorView.lineWrapping : [];
}

function getWhitespaceExt() {
  return settings.renderWhitespace ? [highlightWhitespace(), highlightTrailingWhitespace()] : [];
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
      wsComp.reconfigure(getWhitespaceExt()),
      lintComp.reconfigure(activeTab ? makeSyntaxLinter(activeTab.path, activeTab.name) : []),
    ],
  });
  if (!settings.lint) {
    for (const tab of tabs.values()) tab.diagnostics = [];
    renderTabs();
    renderTree();
    renderProblemsUI();
  }
}

function adjustFontSize(delta) {
  if (delta === 0) settings.fontSize = 13;
  else settings.fontSize = Math.max(11, Math.min(22, Number(settings.fontSize || 13) + delta));
  saveSettings();
  applySettingsToUI();
  showToast(`Ukuran font: ${settings.fontSize}px`);
}

function toggleZenMode(force) {
  zenMode = typeof force === "boolean" ? force : !zenMode;
  document.getElementById("app").classList.toggle("zen", zenMode);
  showToast(zenMode ? "Zen Mode aktif (tekan Esc atau Alt+Z untuk keluar)" : "Zen Mode nonaktif");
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
    if (!workspaceRoot && termCwd === "/storage/emulated/0/AdCode") {
      termCwd = storageStatus.primary_root;
      updateTermUI();
    }
    const plat = storageStatus.platform || "android";
    document.documentElement.setAttribute("data-platform", plat);
    const rootLbl = document.getElementById("welcome-root-label");
    if (rootLbl) rootLbl.textContent = `Workspace root: ${storageStatus.primary_root}`;
    if (plat !== "android") {
      termMode = "local";
      localStorage.setItem(TERM_MODE_KEY, termMode);
      const localBtn = document.getElementById("btn-term-mode-local");
      if (localBtn) localBtn.textContent = "Linux Shell";
      updateTermUI();
    }
    const banner = document.getElementById("storage-banner");
    const txt = document.getElementById("storage-text");
    if (storageStatus.has_primary_access) {
      banner.classList.add("hidden");
    } else {
      banner.classList.remove("hidden");
      txt.textContent = plat === "android"
        ? `Izin Akses semua file belum aktif untuk ${storageStatus.primary_root}. Aktifkan di Pengaturan HP > Aplikasi > AdCode > Izin.`
        : `Tidak bisa menulis ke ${storageStatus.primary_root}. Cek izin folder di sistem Linux kamu.`;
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
    const frame = document.getElementById("preview-frame");
    frame.removeAttribute("srcdoc");
    frame.src = "about:blank";
  }
  if (id === "entry-modal" && entryModalConfig && !entryModalSettled) {
    entryModalSettled = true;
    const cancelFn = entryModalConfig.onCancel;
    entryModalConfig = null;
    if (cancelFn) cancelFn();
  }
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}

function closeTopOverlay() {
  const imgOverlay = document.getElementById("adcode-img-preview-overlay");
  if (imgOverlay) {
    imgOverlay.remove();
    return true;
  }
  const ids = [
    "action-modal",
    "entry-modal",
    "preview-modal",
    "termux-modal",
    "git-config-modal",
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
  if (!isDesktopViewport() && !document.getElementById("explorer-drawer").classList.contains("hidden")) {
    toggleDrawer(false);
    return true;
  }
  if (zenMode) {
    toggleZenMode(false);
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

function updateStatusBranchUI() {
  const branchBtn = document.getElementById("status-branch");
  if (!workspaceRoot) {
    branchBtn.classList.add("hidden");
    return;
  }
  const br = gitConfig.repo ? gitConfig.branch || "main" : localGitBranch;
  if (br) {
    branchBtn.textContent = `⎇ ${br}`;
    branchBtn.classList.remove("hidden");
  } else {
    branchBtn.classList.add("hidden");
  }
}

function updateTopbarAndBreadcrumbs() {
  const titleEl = document.getElementById("topbar-title");
  const ccLabel = document.getElementById("command-center-label");
  const crumbsEl = document.getElementById("breadcrumbs");
  const previewBtn = document.getElementById("btn-preview-html");
  const runBtn = document.getElementById("btn-run-code");
  const sizeEl = document.getElementById("status-size");
  const indentEl = document.getElementById("status-indent");
  const encEl = document.getElementById("status-enc");
  const eolEl = document.getElementById("status-eol");

  updateStatusBranchUI();

  if (!workspaceRoot) {
    titleEl.textContent = "AdCode";
    ccLabel.textContent = "AdCode — Quick Open (Ctrl+P)";
    crumbsEl.classList.add("hidden");
    previewBtn.classList.add("hidden");
    runBtn.classList.add("hidden");
    sizeEl.classList.add("hidden");
    indentEl.classList.add("hidden");
    encEl.classList.add("hidden");
    eolEl.classList.add("hidden");
    return;
  }
  if (!activePath || !tabs.has(activePath)) {
    const wsName = baseName(workspaceRoot);
    titleEl.textContent = wsName;
    ccLabel.textContent = `${wsName} — Cari file (Ctrl+P)`;
    crumbsEl.classList.add("hidden");
    previewBtn.classList.add("hidden");
    runBtn.classList.add("hidden");
    sizeEl.classList.add("hidden");
    indentEl.classList.add("hidden");
    encEl.classList.add("hidden");
    eolEl.classList.add("hidden");
    return;
  }
  const tab = tabs.get(activePath);
  const wsName = baseName(workspaceRoot);
  titleEl.textContent = tab.name;
  ccLabel.textContent = `${wsName} — ${tab.name}`;
  const ext = getExt(tab.name);
  previewBtn.classList.toggle("hidden", !PREVIEWABLE_EXTS.has(ext));
  runBtn.classList.toggle("hidden", !RUNNABLE_EXTS.has(ext));

  const docLen = editorView ? editorView.state.doc.length : tab.state.doc.length;
  sizeEl.textContent = formatBytes(docLen);
  sizeEl.classList.remove("hidden");
  indentEl.textContent = `Spaces: ${settings.tabSize}`;
  indentEl.classList.remove("hidden");
  encEl.classList.remove("hidden");
  eolEl.textContent = tab.eol || "LF";
  eolEl.classList.remove("hidden");

  const rel = relToRoot(activePath);
  const parts = [wsName, ...(rel ? rel.split("/") : [])];
  crumbsEl.innerHTML = "";
  crumbsEl.classList.remove("hidden");
  parts.forEach((seg, idx) => {
    if (idx > 0) {
      const sep = document.createElement("span");
      sep.className = "crumb-sep";
      sep.textContent = "›";
      crumbsEl.appendChild(sep);
    }
    const sp = document.createElement("span");
    const isLast = idx === parts.length - 1;
    sp.className = "crumb" + (isLast ? " last" : "");
    sp.textContent = seg;
    sp.onclick = () => {
      if (isLast) {
        openQuickModal("@");
      } else {
        const subRel = parts.slice(1, idx + 1).join("/");
        const dirPath = subRel ? joinPath(workspaceRoot, subRel) : workspaceRoot;
        if (dirPath !== workspaceRoot) {
          expandParents(joinPath(dirPath, "_"));
          expandedDirs.add(dirPath);
        }
        selectedDir = dirPath;
        setDrawerTab("files");
        toggleDrawer(true);
        updateTargetDirBar();
        renderTree();
      }
    };
    crumbsEl.appendChild(sp);
  });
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
  const sel = state.selection.main;
  const pos = sel.head;
  const line = state.doc.lineAt(pos);
  let label = `Ln ${line.number}, Col ${pos - line.from + 1}`;
  if (state.selection.ranges.length > 1) {
    label += ` (${state.selection.ranges.length} cursors)`;
  } else if (!sel.empty) {
    label += ` (${sel.to - sel.from} selected)`;
  }
  document.getElementById("status-cursor").textContent = label;
  const sizeEl = document.getElementById("status-size");
  if (activePath && !sizeEl.classList.contains("hidden")) {
    sizeEl.textContent = formatBytes(state.doc.length);
  }
}

function syncStatusPanelHighlights() {
  const panelOpen = !document.getElementById("bottom-panel").classList.contains("hidden");
  document.getElementById("btn-problems-toggle").classList.toggle("active", panelOpen && panelTab === "problems");
  document.getElementById("btn-terminal-toggle").classList.toggle("active", panelOpen && panelTab === "terminal");
  document.getElementById("btn-output-toggle").classList.toggle("active", panelOpen && panelTab === "log");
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
        editorView.dispatch({ selection: { anchor: clampedPos }, scrollIntoView: true });
        editorView.focus();
      }
    });
    listEl.appendChild(item);
  });
}

function setPanelTab(name) {
  panelTab = name;
  document.getElementById("tab-btn-terminal").classList.toggle("active", name === "terminal");
  document.getElementById("tab-btn-problems").classList.toggle("active", name === "problems");
  document.getElementById("tab-btn-log").classList.toggle("active", name === "log");
  document.getElementById("terminal-pane").classList.toggle("hidden", name !== "terminal");
  document.getElementById("problems-list").classList.toggle("hidden", name !== "problems");
  document.getElementById("panel-output").classList.toggle("hidden", name !== "log");
  syncStatusPanelHighlights();
}

function openBottomPanel(tabName) {
  document.getElementById("bottom-panel").classList.remove("hidden");
  setPanelTab(tabName || panelTab);
}

function toggleBottomPanelTab(tabName) {
  const bp = document.getElementById("bottom-panel");
  if (!bp.classList.contains("hidden") && panelTab === tabName) {
    bp.classList.add("hidden");
    syncStatusPanelHighlights();
  } else {
    openBottomPanel(tabName);
    if (tabName === "terminal") {
      setTimeout(() => document.getElementById("term-input").focus(), 40);
    }
  }
}

function syncActivityBar() {
  const drawerVisible = !document.getElementById("explorer-drawer").classList.contains("hidden");
  document.querySelectorAll("#activity-bar .act-btn").forEach((btn) => {
    const v = btn.dataset.view;
    const isSidebarView = v === "files" || v === "git" || v === "outline";
    btn.classList.toggle("active", isSidebarView && drawerVisible && drawerTab === v);
  });
  const titleGroup = document.querySelector(".drawer-title-group");
  if (titleGroup) {
    titleGroup.setAttribute(
      "data-title",
      drawerTab === "git" ? "SOURCE CONTROL" : drawerTab === "outline" ? "OUTLINE" : "EXPLORER"
    );
  }
}

function setDrawerTab(name) {
  drawerTab = name;
  document.getElementById("drawer-tab-files").classList.toggle("active", name === "files");
  document.getElementById("drawer-tab-git").classList.toggle("active", name === "git");
  document.getElementById("drawer-tab-outline").classList.toggle("active", name === "outline");
  document.getElementById("drawer-files-pane").classList.toggle("hidden", name !== "files");
  document.getElementById("drawer-git-pane").classList.toggle("hidden", name !== "git");
  document.getElementById("drawer-outline-pane").classList.toggle("hidden", name !== "outline");
  if (name === "outline") renderOutlinePane();
  syncActivityBar();
}

/* Terminal Engine (Local shell + Termux Bridge) */
function saveTermuxConfig() {
  localStorage.setItem(TERMUX_CFG_KEY, JSON.stringify(termuxConfig));
}

function updateTermUI() {
  document.getElementById("btn-term-mode-local").classList.toggle("active", termMode === "local");
  document.getElementById("btn-term-mode-termux").classList.toggle("active", termMode === "termux");
  document.getElementById("term-cwd").textContent = termCwd || workspaceRoot || storageStatus.primary_root;
  document.getElementById("btn-term-stop").classList.toggle("hidden", !termRunning);
  const dot = document.getElementById("term-bridge-dot");
  dot.classList.remove("online", "offline");
  if (bridgeOnline === true) dot.classList.add("online");
  if (bridgeOnline === false) dot.classList.add("offline");
}

function appendTermMeta(text, cls = "meta") {
  const out = document.getElementById("term-output");
  const div = document.createElement("div");
  div.className = `term-line ${cls}`;
  div.textContent = text;
  out.appendChild(div);
  out.scrollTop = out.scrollHeight;
}

const ERR_LINK_RE =
  /File "([^"]+)", line (\d+)|([./\w-]+\.(?:py|js|mjs|cjs|jsx|ts|tsx|rs|c|h|cpp|hpp|java|kt|dart|go|php|rb|lua|sh|html|css|json)):(\d+)(?::(\d+))?/g;

async function jumpToErrorLocation(rawFile, lineNum, colNum) {
  let target = null;
  const clean = rawFile.replace(/\\/g, "/");
  if (clean.startsWith("/")) {
    target = normPath(clean);
  } else {
    const tryCwd = joinPath(termCwd || workspaceRoot, clean);
    const tryRoot = workspaceRoot ? joinPath(workspaceRoot, clean) : "";
    const matchEntry =
      entries.find((e) => !e.is_dir && e.path === tryCwd) ||
      entries.find((e) => !e.is_dir && e.path === tryRoot) ||
      entries.find((e) => !e.is_dir && (e.rel_path === clean || e.rel_path.endsWith("/" + clean)));
    target = matchEntry ? matchEntry.path : tryCwd;
  }
  await openFile(target, baseName(target));
  if (editorView) {
    const maxLine = editorView.state.doc.lines;
    const ln = Math.min(Math.max(1, parseInt(lineNum, 10) || 1), maxLine);
    const info = editorView.state.doc.line(ln);
    const col = Math.max(0, (parseInt(colNum, 10) || 1) - 1);
    const pos = Math.min(info.from + col, info.to);
    editorView.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    editorView.focus();
  }
}

function appendTermOutput(text, cls = "") {
  if (!text) return;
  const out = document.getElementById("term-output");
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();

  lines.forEach((line) => {
    const div = document.createElement("div");
    div.className = `term-line ${cls}`.trim();
    ERR_LINK_RE.lastIndex = 0;
    let lastIdx = 0;
    let m;
    let hasMatch = false;
    while ((m = ERR_LINK_RE.exec(line)) !== null) {
      hasMatch = true;
      if (m.index > lastIdx) {
        div.appendChild(document.createTextNode(line.slice(lastIdx, m.index)));
      }
      const fileStr = m[1] || m[3];
      const lineStr = m[2] || m[4];
      const colStr = m[5] || "1";
      const span = document.createElement("span");
      span.className = "term-err-link";
      span.textContent = m[0];
      span.title = "Ketuk untuk buka baris error";
      span.addEventListener("click", () => jumpToErrorLocation(fileStr, lineStr, colStr));
      div.appendChild(span);
      lastIdx = m.index + m[0].length;
    }
    if (!hasMatch) {
      div.textContent = line;
    } else if (lastIdx < line.length) {
      div.appendChild(document.createTextNode(line.slice(lastIdx)));
    }
    out.appendChild(div);
  });
  out.scrollTop = out.scrollHeight;
}

async function checkTermuxBridgeSilent() {
  try {
    await invoke("check_termux_bridge", { url: termuxConfig.url, token: termuxConfig.token });
    bridgeOnline = true;
  } catch {
    bridgeOnline = false;
  }
  updateTermUI();
}

function updateBridgeCmdPreview() {
  const tokenVal = document.getElementById("termux-token").value.trim();
  const base = `python3 ${storageStatus.primary_root}/adcode_bridge.py`;
  document.getElementById("termux-cmd-preview").textContent = tokenVal
    ? `ADCODE_TOKEN=${tokenVal} ${base}`
    : base;
}

function openTermuxModal() {
  document.getElementById("termux-url").value = termuxConfig.url;
  document.getElementById("termux-token").value = termuxConfig.token;
  document.getElementById("termux-conn-status").textContent =
    bridgeOnline === true
      ? "Status: Termux Bridge terhubung"
      : bridgeOnline === false
      ? "Status: Tidak terhubung (jalankan skrip di Termux)"
      : "Status: Belum dicek";
  updateBridgeCmdPreview();
  openModal("termux-modal");
}

function buildRunCommand(filePath, ext) {
  const q = shQuote(filePath);
  const binOut = '"${TMPDIR:-/tmp}/adcode_bin"';
  switch (ext) {
    case "sh":
    case "bash":
      return `sh ${q}`;
    case "py":
      return `python3 ${q}`;
    case "js":
    case "mjs":
    case "cjs":
      return `node ${q}`;
    case "ts":
      return `npx tsx ${q}`;
    case "rs":
      if (entries.some((e) => !e.is_dir && e.rel_path === "Cargo.toml")) {
        return "cargo run";
      }
      return `rustc ${q} -o ${binOut} && ${binOut}`;
    case "c":
      return `gcc ${q} -o ${binOut} && ${binOut}`;
    case "cpp":
      return `g++ -std=c++17 ${q} -o ${binOut} && ${binOut}`;
    case "go":
      return `go run ${q}`;
    case "php":
      return `php ${q}`;
    case "rb":
      return `ruby ${q}`;
    case "lua":
      return `lua ${q}`;
    case "java":
      return `java ${q}`;
    case "kt":
      return `kotlinc ${q} -include-runtime -d "\${TMPDIR:-/tmp}/adcode.jar" && java -jar "\${TMPDIR:-/tmp}/adcode.jar"`;
    case "dart":
      return `dart run ${q}`;
    default:
      return "";
  }
}

async function executeTermCommand(rawCmd) {
  const cmd = String(rawCmd || "").trim();
  if (!cmd) return;
  openBottomPanel("terminal");

  if (cmd === "clear") {
    document.getElementById("term-output").innerHTML = "";
    return;
  }

  if (termHistory[termHistory.length - 1] !== cmd) {
    termHistory.push(cmd);
    if (termHistory.length > 80) termHistory = termHistory.slice(-80);
    localStorage.setItem(TERM_HIST_KEY, JSON.stringify(termHistory));
  }
  termHistIdx = termHistory.length;

  appendTermMeta(`[${termMode}] $ ${cmd}`, "cmd");
  termRunning = true;
  updateTermUI();

  try {
    let res;
    if (termMode === "termux") {
      res = await invoke("run_termux_bridge", {
        url: termuxConfig.url,
        token: termuxConfig.token,
        cmd,
        cwd: termCwd || workspaceRoot || storageStatus.primary_root,
      });
      bridgeOnline = true;
    } else {
      res = await invoke("run_local_shell", {
        cmd,
        cwd: termCwd || workspaceRoot || storageStatus.primary_root,
      });
    }
    if (res.cwd) termCwd = res.cwd;
    if (res.stdout) appendTermOutput(res.stdout, "");
    if (res.stderr) appendTermOutput(res.stderr, "err");
    if (res.cancelled) appendTermMeta("(dihentikan)", "meta");
    else if (res.timed_out) appendTermMeta("(timeout 60 detik)", "err");
    else if (res.exit_code !== 0) appendTermMeta(`(exit ${res.exit_code})`, "err");
  } catch (err) {
    if (termMode === "termux") bridgeOnline = false;
    appendTermOutput(String(err), "err");
    if (termMode === "termux") {
      appendTermMeta("Tip: Buka tombol Bridge lalu jalankan adcode_bridge.py di Termux.", "meta");
    }
  } finally {
    termRunning = false;
    updateTermUI();
  }
}

async function runActiveFile() {
  if (!activePath || !tabs.has(activePath)) return;
  const tab = tabs.get(activePath);
  const ext = getExt(tab.name);
  const cmd = buildRunCommand(activePath, ext);
  if (!cmd) return showToast(`File .${ext} tidak bisa dijalankan langsung`);
  if (tab.dirty) await saveActiveFile(true);

  if (storageStatus.platform === "android" && termMode === "local" && ext !== "sh" && ext !== "bash") {
    await checkTermuxBridgeSilent();
    if (bridgeOnline) {
      termMode = "termux";
      localStorage.setItem(TERM_MODE_KEY, termMode);
      updateTermUI();
      appendTermMeta("Beralih otomatis ke mode Termux untuk menjalankan kode.", "meta");
    } else {
      openBottomPanel("terminal");
      appendTermMeta(
        `File .${ext} membutuhkan Termux Bridge (mode Local Android hanya mendukung shell sh).`,
        "err"
      );
      openTermuxModal();
      return;
    }
  }
  await executeTermCommand(cmd);
}

/* Source Control (GitHub Sync via Git Blob SHA-1 + Git Data API) */
function loadGitConfigForWorkspace(wsPath) {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(GIT_CFG_PREFIX + wsPath) || "{}");
  } catch {}
  gitConfig = {
    repo: saved.repo || "",
    branch: saved.branch || "main",
    token: saved.token || localStorage.getItem(GIT_LAST_TOKEN_KEY) || "",
  };
  document.getElementById("git-repo-label").textContent = gitConfig.repo
    ? `${gitConfig.repo} (${gitConfig.branch})`
    : "Belum disetel";
  gitChanges = [];
  gitStatusMap = new Map();
  gitRemoteTreeMap = new Map();
  gitLastCommitSha = "";
  gitLastTreeSha = "";
  gitIsEmptyRepo = false;
  localGitBranch = "";
  renderGitUI();
  updateStatusBranchUI();
}

async function detectWorkspaceGitInfo(wsPath) {
  try {
    const info = await invoke("detect_local_git_info", { root: wsPath });
    if (workspaceRoot !== wsPath) return;
    if (info && info.has_git) {
      localGitBranch = info.branch || "";
      if (!gitConfig.repo && info.repo_slug) {
        gitConfig.repo = info.repo_slug;
        if (info.branch) gitConfig.branch = info.branch;
        document.getElementById("git-repo-label").textContent = `${gitConfig.repo} (${gitConfig.branch})`;
        renderGitUI();
      }
    }
    updateStatusBranchUI();
  } catch {}
}

function saveGitConfigForWorkspace() {
  if (!workspaceRoot) return;
  localStorage.setItem(GIT_CFG_PREFIX + workspaceRoot, JSON.stringify(gitConfig));
  if (gitConfig.token) localStorage.setItem(GIT_LAST_TOKEN_KEY, gitConfig.token);
  document.getElementById("git-repo-label").textContent = gitConfig.repo
    ? `${gitConfig.repo} (${gitConfig.branch})`
    : "Belum disetel";
  updateStatusBranchUI();
}

function setGitStatusMsg(msg) {
  document.getElementById("git-status-msg").textContent = msg;
}

function renderGitUI() {
  const badge = document.getElementById("git-badge");
  const actBadge = document.getElementById("act-git-badge");
  const list = document.getElementById("git-changes-list");
  const countStr = String(gitChanges.length);
  badge.textContent = countStr;
  badge.classList.toggle("hidden", gitChanges.length === 0);
  if (actBadge) {
    actBadge.textContent = countStr;
    actBadge.classList.toggle("hidden", gitChanges.length === 0);
  }

  if (!gitConfig.repo) {
    list.innerHTML = '<div class="tree-empty">Ketuk Config untuk menyambungkan repository GitHub.</div>';
    return;
  }
  if (!gitChanges.length) {
    list.innerHTML = '<div class="tree-empty">Tidak ada perubahan lokal (atau ketuk Scan).</div>';
    return;
  }
  list.innerHTML = "";
  gitChanges.forEach((ch) => {
    const row = document.createElement("div");
    row.className = "git-change-row";
    row.innerHTML = `<span class="git-change-path">${esc(ch.rel_path)}</span><span class="git-badge-inline ${ch.status}">${ch.status}</span>`;
    row.onclick = async () => {
      if (ch.status === "D") {
        showToast(`File "${ch.rel_path}" telah dihapus secara lokal`);
        return;
      }
      await openFile(joinPath(workspaceRoot, ch.rel_path), baseName(ch.rel_path));
      closeDrawerOnMobile();
    };
    list.appendChild(row);
  });
}

async function ghFetch(path, options = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    ...(options.headers || {}),
  };
  if (gitConfig.token) {
    headers.Authorization = `Bearer ${gitConfig.token}`;
  }
  const resp = await fetch(`https://api.github.com${path}`, { ...options, headers });
  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!resp.ok) {
    const msg = (data && data.message) || text || `HTTP ${resp.status}`;
    throw new Error(`GitHub ${resp.status}: ${msg}`);
  }
  return data;
}

function cleanRepoSlug(repo) {
  return String(repo || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
}

function encodeRepoPath(relPath) {
  return String(relPath || "").split("/").map(encodeURIComponent).join("/");
}

async function scanGitStatus() {
  if (!workspaceRoot) return;
  const repo = cleanRepoSlug(gitConfig.repo);
  if (!repo || !repo.includes("/")) {
    setGitStatusMsg("Isi repository dengan format owner/nama di Config.");
    openModal("git-config-modal");
    return;
  }
  if (gitBusy) return;
  gitBusy = true;
  setGitStatusMsg("Memindai status file terhadap GitHub...");
  try {
    const branch = gitConfig.branch || "main";
    let isEmpty = false;
    try {
      const refData = await ghFetch(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
      gitLastCommitSha = refData.object.sha;
      const commitData = await ghFetch(`/repos/${repo}/git/commits/${gitLastCommitSha}`);
      gitLastTreeSha = commitData.tree.sha;
      const treeData = await ghFetch(`/repos/${repo}/git/trees/${gitLastTreeSha}?recursive=1`);

      gitRemoteTreeMap = new Map();
      if (treeData && Array.isArray(treeData.tree)) {
        treeData.tree.forEach((item) => {
          if (item.type === "blob") {
            gitRemoteTreeMap.set(item.path, { sha: item.sha, size: item.size || 0 });
          }
        });
      }
      gitIsEmptyRepo = false;
    } catch (refErr) {
      const msgLower = String(refErr.message || "").toLowerCase();
      if (msgLower.includes("409") || msgLower.includes("empty")) {
        isEmpty = true;
        gitIsEmptyRepo = true;
        gitLastCommitSha = "";
        gitLastTreeSha = "";
        gitRemoteTreeMap = new Map();
      } else {
        throw refErr;
      }
    }

    const localBlobs = await invoke("compute_git_blobs", { root: workspaceRoot });
    gitChanges = [];
    gitStatusMap = new Map();
    const localPathSet = new Set();
    localBlobs.forEach((b) => {
      localPathSet.add(b.rel_path);
      const rem = gitRemoteTreeMap.get(b.rel_path);
      if (!rem) {
        gitChanges.push({ rel_path: b.rel_path, status: "U", localSha: b.sha });
        gitStatusMap.set(b.rel_path, "U");
      } else if (rem.sha !== b.sha) {
        gitChanges.push({ rel_path: b.rel_path, status: "M", localSha: b.sha });
        gitStatusMap.set(b.rel_path, "M");
      }
    });
    if (!isEmpty && gitRemoteTreeMap) {
      gitRemoteTreeMap.forEach((_, relPath) => {
        if (!localPathSet.has(relPath)) {
          gitChanges.push({ rel_path: relPath, status: "D", localSha: "" });
          gitStatusMap.set(relPath, "D");
        }
      });
    }
    gitChanges.sort((a, b) => a.rel_path.localeCompare(b.rel_path));
    if (isEmpty) {
      setGitStatusMsg(`Repo GitHub masih kosong (${gitChanges.length} file siap initial push).`);
    } else {
      setGitStatusMsg(
        gitChanges.length
          ? `${gitChanges.length} file (baru/berubah/hapus) dibanding ${repo}@${branch}.`
          : `Sinkron dengan ${repo}@${branch}.`
      );
    }
    renderGitUI();
    renderTree();
  } catch (err) {
    setGitStatusMsg(`Gagal scan: ${err.message}`);
    logPanel(`Git scan error: ${err.message}`);
  } finally {
    gitBusy = false;
  }
}

function prepareContentForSave(raw, eol = "LF") {
  let out = raw;
  if (settings.trimTrailingWhitespace) {
    out = out
      .split("\n")
      .map((l) => l.replace(/[ \t\r]+$/, (m) => (m.endsWith("\r") ? "\r" : "")))
      .join("\n");
  }
  if (settings.insertFinalNewline && out.length > 0 && !out.endsWith("\n")) {
    out += eol === "CRLF" ? "\r\n" : "\n";
  }
  if (eol === "CRLF") {
    out = out.replace(/\r?\n/g, "\r\n");
  }
  return out;
}

async function saveAllDirtyTabs() {
  clearTimeout(autoSaveTimer);
  for (const [p, t] of tabs.entries()) {
    if (t.dirty) {
      const st = p === activePath && editorView ? editorView.state : t.state;
      const content = prepareContentForSave(st.doc.toString(), t.eol || "LF");
      await invoke("write_file", { path: p, content });
      t.savedDoc = st.doc;
      const latest = p === activePath && editorView ? editorView.state : t.state;
      t.dirty = !latest.doc.eq(t.savedDoc);
      t.state = latest;
    }
  }
  renderTabs();
  updateSaveButton();
}

async function pushGitChanges() {
  const repo = cleanRepoSlug(gitConfig.repo);
  const branch = gitConfig.branch || "main";
  if (!repo || !gitConfig.token) {
    showToast("Atur repo dan token GitHub di Config dulu");
    openGitConfigModal();
    return;
  }
  const msg = document.getElementById("git-commit-msg").value.trim();
  if (!msg) return showToast("Tulis pesan commit dulu");
  if (gitBusy) return;

  await saveAllDirtyTabs();
  if ((!gitLastCommitSha && !gitIsEmptyRepo) || !gitChanges.length) {
    await scanGitStatus();
  }
  if (!gitChanges.length) {
    showToast("Tidak ada perubahan untuk di-push");
    return;
  }

  gitBusy = true;
  try {
    let remaining = [...gitChanges];
    if (gitIsEmptyRepo) {
      remaining = remaining.filter((ch) => ch.status !== "D");
      if (!remaining.length) {
        showToast("Tidak ada file baru untuk inisialisasi repo kosong");
        return;
      }
      const pushedCount = remaining.length;
      const first = remaining.shift();
      setGitStatusMsg(`Inisialisasi repo (1/${pushedCount}): ${first.rel_path}`);
      const firstB64 = await invoke("read_file_base64", { path: joinPath(workspaceRoot, first.rel_path) });
      const initRes = await ghFetch(`/repos/${repo}/contents/${encodeRepoPath(first.rel_path)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, content: firstB64, branch }),
      });
      gitLastCommitSha = initRes.commit.sha;
      const commitData = await ghFetch(`/repos/${repo}/git/commits/${gitLastCommitSha}`);
      gitLastTreeSha = commitData.tree.sha;
      gitIsEmptyRepo = false;
    }

    const pushedCount = gitChanges.length;
    if (remaining.length > 0) {
      const treeEntries = [];
      for (let i = 0; i < remaining.length; i++) {
        const ch = remaining[i];
        const step = pushedCount - remaining.length + i + 1;
        if (ch.status === "D") {
          setGitStatusMsg(`Hapus ${step}/${pushedCount}: ${ch.rel_path}`);
          treeEntries.push({
            path: ch.rel_path,
            mode: "100644",
            type: "blob",
            sha: null,
          });
          continue;
        }
        setGitStatusMsg(`Upload ${step}/${pushedCount}: ${ch.rel_path}`);
        const b64 = await invoke("read_file_base64", { path: joinPath(workspaceRoot, ch.rel_path) });
        const blob = await ghFetch(`/repos/${repo}/git/blobs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: b64, encoding: "base64" }),
        });
        treeEntries.push({
          path: ch.rel_path,
          mode: "100644",
          type: "blob",
          sha: blob.sha,
        });
      }

      setGitStatusMsg("Membuat commit di GitHub...");
      const newTree = await ghFetch(`/repos/${repo}/git/trees`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base_tree: gitLastTreeSha, tree: treeEntries }),
      });
      const newCommit = await ghFetch(`/repos/${repo}/git/commits`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: msg,
          tree: newTree.sha,
          parents: [gitLastCommitSha],
        }),
      });
      await ghFetch(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sha: newCommit.sha }),
      });
      gitLastCommitSha = newCommit.sha;
      gitLastTreeSha = newTree.sha;
    }

    document.getElementById("git-commit-msg").value = "";
    gitChanges = [];
    gitStatusMap = new Map();
    renderGitUI();
    renderTree();
    setGitStatusMsg(`Push sukses (${pushedCount} perubahan) · ${gitLastCommitSha.slice(0, 7)}`);
    logPanel(`Git push sukses: ${repo}@${branch} (${gitLastCommitSha.slice(0, 7)})`);
    showToast("Commit & Push berhasil!");
  } catch (err) {
    setGitStatusMsg(`Gagal push: ${err.message}`);
    logPanel(`Git push error: ${err.message}`);
    showToast(`Gagal push: ${err.message}`);
  } finally {
    gitBusy = false;
  }
}

async function pullFromGitHub() {
  const repo = cleanRepoSlug(gitConfig.repo);
  if (!repo) return openGitConfigModal();
  openConfirmModal(
    "Pull dari GitHub?",
    `File lokal di proyek ini yang berbeda dengan ${repo}@${gitConfig.branch} akan ditimpa versi terbaru dari GitHub.`,
    "Pull",
    async () => {
      await scanGitStatus();
      if (!gitRemoteTreeMap.size) return;
      gitBusy = true;
      try {
        const localBlobs = await invoke("compute_git_blobs", { root: workspaceRoot });
        const localMap = new Map(localBlobs.map((b) => [b.rel_path, b.sha]));
        const toFetch = [];
        for (const [rel, rem] of gitRemoteTreeMap.entries()) {
          if (localMap.get(rel) !== rem.sha) toFetch.push({ rel, sha: rem.sha });
        }
        if (!toFetch.length) {
          setGitStatusMsg("Sudah versi terbaru dari GitHub.");
          showToast("Sudah up to date");
          return;
        }
        for (let i = 0; i < toFetch.length; i++) {
          const item = toFetch[i];
          setGitStatusMsg(`Pull ${i + 1}/${toFetch.length}: ${item.rel}`);
          const blob = await ghFetch(`/repos/${repo}/git/blobs/${item.sha}`);
          const full = joinPath(workspaceRoot, item.rel);
          await invoke("write_file_base64", { path: full, contentB64: blob.content || "" });
          if (tabs.has(full)) {
            const fresh = await invoke("read_file", { path: full });
            const st = makeEditorState(fresh, baseName(full), full);
            const t = tabs.get(full);
            t.savedDoc = st.doc;
            t.dirty = false;
            t.state = st;
            ensureTabLanguage(t);
            if (activePath === full) switchTab(full);
          }
        }
        await refreshFiles();
        gitChanges = [];
        gitStatusMap = new Map();
        renderGitUI();
        renderTree();
        setGitStatusMsg(`Pull selesai (${toFetch.length} file diperbarui).`);
        showToast(`Pull selesai: ${toFetch.length} file`);
      } catch (err) {
        setGitStatusMsg(`Gagal pull: ${err.message}`);
        showToast(`Gagal pull: ${err.message}`);
      } finally {
        gitBusy = false;
      }
    }
  );
}

function openGitConfigModal() {
  document.getElementById("git-cfg-repo").value = gitConfig.repo;
  document.getElementById("git-cfg-branch").value = gitConfig.branch || "main";
  document.getElementById("git-cfg-token").value = gitConfig.token || "";
  openModal("git-config-modal");
}

/* Editor State (Zero-allocation rope equality check on keystroke) */
function makeEditorState(content, filename, filePath = "") {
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
        {
          key: "Mod-Shift-s",
          run: () => {
            saveAllDirtyTabs().then(() => showToast("Semua tab tersimpan"));
            return true;
          },
        },
        {
          key: "Shift-Alt-f",
          run: () => {
            formatActiveDocument();
            return true;
          },
        },
        { key: "Mod-d", run: selectNextOccurrence },
        { key: "Alt-ArrowUp", run: moveLineUp },
        { key: "Alt-ArrowDown", run: moveLineDown },
        { key: "Shift-Alt-ArrowUp", run: copyLineUp },
        { key: "Shift-Alt-ArrowDown", run: copyLineDown },
        { key: "Mod-Shift-k", run: deleteLine },
        { key: "Mod-/", run: toggleComment },
      ]),
      langComp.of(lang.ext),
      themeComp.of(getThemeExt()),
      wrapComp.of(getWrapExt()),
      tabComp.of(getTabSizeExt()),
      wsComp.of(getWhitespaceExt()),
      lintComp.of(makeSyntaxLinter(filePath, filename)),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && activePath) {
          const tab = tabs.get(activePath);
          if (tab) {
            const wasDirty = tab.dirty;
            tab.dirty = !update.state.doc.eq(tab.savedDoc);
            tab.state = update.state;
            if (wasDirty !== tab.dirty) {
              renderTabs();
              updateSaveButton();
            }
            if (settings.autoSave && tab.dirty) {
              clearTimeout(autoSaveTimer);
              autoSaveTimer = setTimeout(() => saveActiveFile(true), 1500);
            }
            if (drawerTab === "outline") {
              clearTimeout(outlineTimer);
              outlineTimer = setTimeout(renderOutlinePane, 500);
            }
          }
        }
        if (update.selectionSet || update.docChanged) {
          updateCursorStatus(update.state);
        }
      }),
    ],
  });
}

function syncWorkbenchDrawer() {
  const drawer = document.getElementById("explorer-drawer");
  const backdrop = document.getElementById("drawer-backdrop");
  const actBar = document.getElementById("activity-bar");
  const inWelcome = !workspaceRoot || !document.getElementById("welcome-view").classList.contains("hidden");

  if (inWelcome) {
    drawer.classList.add("hidden");
    backdrop.classList.add("hidden");
    if (actBar) actBar.classList.add("hidden");
    return;
  }
  if (actBar) actBar.classList.remove("hidden");
  if (isDesktopViewport()) {
    drawer.classList.toggle("hidden", !desktopSidebarOpen);
    backdrop.classList.add("hidden");
  } else {
    backdrop.classList.toggle("hidden", drawer.classList.contains("hidden"));
  }
  syncActivityBar();
}

function showWelcomeView() {
  document.getElementById("welcome-view").classList.remove("hidden");
  document.getElementById("workspace-view").classList.add("hidden");
  document.getElementById("btn-save").classList.add("hidden");
  document.getElementById("btn-preview-html").classList.add("hidden");
  document.getElementById("btn-run-code").classList.add("hidden");
  document.getElementById("status-size").classList.add("hidden");
  document.getElementById("status-indent").classList.add("hidden");
  document.getElementById("status-enc").classList.add("hidden");
  document.getElementById("status-eol").classList.add("hidden");
  document.getElementById("status-branch").classList.add("hidden");
  document.getElementById("status-cursor").textContent = "Ready";
  document.getElementById("status-lang").textContent = "AdCode";
  document.getElementById("topbar-title").textContent = "AdCode";
  document.getElementById("command-center-label").textContent = "AdCode — Quick Open (Ctrl+P)";
  syncWorkbenchDrawer();
  renderRecent();
}

function showWorkspaceView() {
  document.getElementById("welcome-view").classList.add("hidden");
  document.getElementById("workspace-view").classList.remove("hidden");
  document.getElementById("tree-root-name").textContent = baseName(workspaceRoot);
  document.getElementById("drawer-ws-path").textContent = workspaceRoot;
  if (!isDesktopViewport()) {
    document.getElementById("explorer-drawer").classList.add("hidden");
    document.getElementById("drawer-backdrop").classList.add("hidden");
  }
  syncWorkbenchDrawer();
  updateTargetDirBar();
  updateTopbarAndBreadcrumbs();
  updateSaveButton();
  syncStatusPanelHighlights();
}

function toggleDrawer(open) {
  if (!workspaceRoot || !document.getElementById("welcome-view").classList.contains("hidden")) {
    if (workspaceRoot) {
      showWorkspaceView();
      if (!isDesktopViewport()) toggleDrawer(true);
    }
    return;
  }
  const drawer = document.getElementById("explorer-drawer");
  const show = open ?? drawer.classList.contains("hidden");
  if (isDesktopViewport()) {
    desktopSidebarOpen = show;
    localStorage.setItem(SIDEBAR_OPEN_KEY, String(desktopSidebarOpen));
    drawer.classList.toggle("hidden", !show);
    document.getElementById("drawer-backdrop").classList.add("hidden");
  } else {
    drawer.classList.toggle("hidden", !show);
    document.getElementById("drawer-backdrop").classList.toggle("hidden", !show);
  }
  syncActivityBar();
  if (show) {
    updateTargetDirBar();
    if (drawerTab === "outline") renderOutlinePane();
  }
}

function closeDrawerOnMobile() {
  if (!isDesktopViewport()) {
    toggleDrawer(false);
  }
}

async function openWorkspace(path) {
  const p = normPath(path);
  const primaryNorm = normPath(storageStatus.primary_root);
  const isParentRoot =
    p === primaryNorm || p === "/storage/emulated/0/AdCode" || p === "/sdcard/AdCode";
  if (isParentRoot && workspaceRoot !== p) {
    const okParent = await askConfirmModal(
      "Buka Folder Induk AdCode?",
      `Membuka folder induk (${p}) dapat mencampur semua sub-proyek saat Git Push. Tetap buka folder ini?`,
      "Tetap Buka",
      false
    );
    if (!okParent) return;
  }

  if (workspaceRoot && workspaceRoot !== p) {
    const dirtyTabs = [...tabs.values()].filter((t) => t.dirty);
    if (dirtyTabs.length > 0) {
      const saveFirst = await askConfirmModal(
        `Simpan ${dirtyTabs.length} File Sebelum Pindah?`,
        "Ada perubahan belum disimpan di workspace saat ini. Simpan semua sebelum membuka folder baru?",
        "Simpan & Pindah",
        false
      );
      if (saveFirst) {
        await saveAllDirtyTabs();
      }
    }
  }

  clearTimeout(autoSaveTimer);
  try {
    const list = await invoke("list_files", { root: p });
    workspaceRoot = p;
    termCwd = p;
    entries = list;
    selectedDir = p;
    tabs.clear();
    closedTabsStack = [];
    activePath = null;
    expandedDirs = new Set();
    addRecentWorkspace(p);
    loadGitConfigForWorkspace(p);
    detectWorkspaceGitInfo(p);
    showWorkspaceView();
    updateTermUI();
    document.getElementById("empty-editor").classList.remove("hidden");
    renderTabs();
    renderTree();
    renderProblemsUI();
    updateSearchScopeDropdown();
    logPanel(`Workspace: ${p} (${list.length} item)`);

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
      const firstFile = list.find((e) => !e.is_dir && !IMAGE_EXT_RE.test(e.name) && !BINARY_EXT_RE.test(e.name));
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
      closeDrawerOnMobile();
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
    const errs = tabs.has(f.path) ? (tabs.get(f.path).diagnostics || []).length : 0;
    const gitSt = gitStatusMap.get(f.rel_path) || "";

    const row = document.createElement("div");
    row.className =
      "tree-row" +
      (activePath === f.path ? " active" : "") +
      (errs > 0 ? " has-error" : "") +
      (gitSt === "M" ? " git-m" : gitSt === "U" ? " git-u" : gitSt === "D" ? " git-d" : "");
    row.style.paddingLeft = `${20 + depth * 12}px`;

    const main = document.createElement("div");
    main.className = "tree-main";
    const errHtml = errs > 0 ? `<span class="err-count">${errs}</span>` : "";
    const gitHtml = gitSt
      ? `<span class="git-badge-inline ${gitSt}"${errs > 0 ? ' style="margin-left:2px"' : ""}>${gitSt}</span>`
      : "";
    main.innerHTML = `${fileIconHtml(f.name)}<span class="tree-label">${esc(
      f.name
    )}</span>${errHtml}${gitHtml}`;
    main.addEventListener("click", async () => {
      await openFile(f.path, f.name);
      closeDrawerOnMobile();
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

function reorderTabsMap(fromPath, toPath) {
  if (!fromPath || !toPath || fromPath === toPath || !tabs.has(fromPath) || !tabs.has(toPath)) return;
  const entriesArr = [...tabs.entries()];
  const fromIdx = entriesArr.findIndex(([k]) => k === fromPath);
  const toIdx = entriesArr.findIndex(([k]) => k === toPath);
  if (fromIdx < 0 || toIdx < 0) return;
  const [moved] = entriesArr.splice(fromIdx, 1);
  entriesArr.splice(toIdx, 0, moved);
  tabs.clear();
  for (const [k, v] of entriesArr) tabs.set(k, v);
  renderTabs();
  saveOpenTabsState();
}

function renderTabs() {
  const bar = document.getElementById("tab-bar");
  bar.innerHTML = "";
  let activeEl = null;
  for (const [path, tab] of tabs.entries()) {
    const errCount = (tab.diagnostics || []).length;
    const isActive = path === activePath;
    const el = document.createElement("div");
    el.className =
      "tab" +
      (isActive ? " active" : "") +
      (tab.dirty ? " dirty" : "") +
      (errCount > 0 ? " has-error" : "");
    el.title = relToRoot(path) || tab.name;
    el.draggable = true;
    el.addEventListener("click", () => switchTab(path));
    el.addEventListener("auxclick", (e) => {
      if (e.button === 1) {
        e.preventDefault();
        closeTab(path);
      }
    });
    el.addEventListener("dragstart", (e) => {
      draggedTabPath = path;
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    });
    el.addEventListener("dragover", (e) => {
      if (!draggedTabPath || draggedTabPath === path) return;
      e.preventDefault();
      el.classList.add("drag-over");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drag-over"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      el.classList.remove("drag-over");
      const src = draggedTabPath;
      draggedTabPath = null;
      reorderTabsMap(src, path);
    });
    el.addEventListener("dragend", () => {
      draggedTabPath = null;
      el.classList.remove("drag-over");
    });

    const iconWrap = document.createElement("span");
    iconWrap.innerHTML = fileIconHtml(tab.name);
    el.appendChild(iconWrap.firstChild);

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
    if (isActive) activeEl = el;
  }
  if (activeEl) {
    activeEl.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg|ico)$/i;
const BINARY_EXT_RE = /\.(zip|apk|deb|tar|gz|7z|rar|wasm|bin|exe|so|dll|dylib|o|a|rlib|sqlite3?|db|pdf|mp3|mp4|wav|ogg|ttf|woff2?)$/i;

async function showImagePreviewModal(path, name) {
  try {
    const ext = (name.split(".").pop() || "png").toLowerCase();
    const mime =
      ext === "svg"
        ? "image/svg+xml"
        : ext === "jpg" || ext === "jpeg"
        ? "image/jpeg"
        : ext === "ico"
        ? "image/x-icon"
        : "image/" + ext;
    const b64 = await invoke("read_file_base64", { path });
    const old = document.getElementById("adcode-img-preview-overlay");
    if (old) old.remove();
    const ov = document.createElement("div");
    ov.id = "adcode-img-preview-overlay";
    ov.style.cssText =
      "position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.88);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;";
    ov.innerHTML = `
      <div style="color:#e2e8f0;font-size:13px;margin-bottom:10px;display:flex;gap:12px;align-items:center;">
        <span>${esc(name)}</span>
        <button id="adcode-img-close" style="background:#334155;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;">Tutup</button>
      </div>
      <img src="data:${mime};base64,${b64}" style="max-width:92vw;max-height:78vh;border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,0.45);background:#0f172a;" />
    `;
    document.body.appendChild(ov);
    ov.querySelector("#adcode-img-close").onclick = () => ov.remove();
    ov.onclick = (e) => {
      if (e.target === ov) ov.remove();
    };
  } catch (err) {
    showToast(`Gagal memuat gambar: ${err}`);
  }
}

async function openFile(path, name, silentSwitch = false) {
  if (IMAGE_EXT_RE.test(name) && !silentSwitch) {
    await showImagePreviewModal(path, name);
    return;
  }
  if (BINARY_EXT_RE.test(name)) {
    if (!silentSwitch) showToast(`File biner (${name}) tidak bisa dibuka di editor teks`);
    return;
  }
  const p = normPath(path);
  if (tabs.has(p)) {
    if (!silentSwitch) switchTab(p);
    return;
  }
  try {
    const rawContent = await invoke("read_file", { path: p });
    const eol = rawContent.includes("\r\n") ? "CRLF" : "LF";
    const content = eol === "CRLF" ? rawContent.replace(/\r\n/g, "\n") : rawContent;
    const state = makeEditorState(content, name, p);
    const tab = { name, path: p, eol, savedDoc: state.doc, dirty: false, state, diagnostics: [] };
    tabs.set(p, tab);
    switchTab(p);
    ensureTabLanguage(tab);
    saveOpenTabsState();
    if (!silentSwitch) logPanel(`Dibuka: ${p}`);
  } catch (err) {
    if (!silentSwitch) showToast(`${err}`);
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
  const lang = detectLanguage(tab.name);
  editorView.dispatch({
    effects: [
      langComp.reconfigure(lang.ext),
      themeComp.reconfigure(getThemeExt()),
      wrapComp.reconfigure(getWrapExt()),
      tabComp.reconfigure(getTabSizeExt()),
      wsComp.reconfigure(getWhitespaceExt()),
      lintComp.reconfigure(makeSyntaxLinter(tab.path, tab.name)),
    ],
  });
  ensureTabLanguage(tab);
  document.getElementById("status-lang").textContent = lang.label;
  updateCursorStatus(editorView.state);
  updateTopbarAndBreadcrumbs();
  updateSaveButton();
  renderTabs();
  renderTree();
  renderProblemsUI();
  if (drawerTab === "outline") renderOutlinePane();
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
  if (activePath === path) {
    clearTimeout(autoSaveTimer);
  }
  closedTabsStack = [path, ...closedTabsStack.filter((p) => p !== path)].slice(0, 15);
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
      if (drawerTab === "outline") renderOutlinePane();
    }
  }
  renderTabs();
  renderTree();
  renderProblemsUI();
  updateSaveButton();
  saveOpenTabsState();
}

async function reopenClosedTab() {
  while (closedTabsStack.length > 0) {
    const nextPath = closedTabsStack.shift();
    if (!tabs.has(nextPath)) {
      await openFile(nextPath, baseName(nextPath));
      if (tabs.has(nextPath)) return;
    }
  }
  showToast("Tidak ada tab tertutup untuk dibuka kembali");
}

async function saveActiveFile(isAuto = false) {
  if (!activePath || !tabs.has(activePath) || !editorView) return;
  clearTimeout(autoSaveTimer);
  const tab = tabs.get(activePath);
  const rawDoc = editorView.state.doc.toString();
  let normalized = rawDoc;
  if (settings.trimTrailingWhitespace) {
    normalized = normalized
      .split("\n")
      .map((l) => l.replace(/[ \t]+$/, ""))
      .join("\n");
  }
  if (settings.insertFinalNewline && normalized.length > 0 && !normalized.endsWith("\n")) {
    normalized += "\n";
  }
  if (!isAuto && normalized !== rawDoc) {
    const head = Math.min(editorView.state.selection.main.head, normalized.length);
    editorView.dispatch({
      changes: { from: 0, to: editorView.state.doc.length, insert: normalized },
      selection: { anchor: head },
    });
  }
  const savedState = editorView.state;
  const diskContent =
    (tab.eol || "LF") === "CRLF"
      ? savedState.doc.toString().replace(/\r?\n/g, "\r\n")
      : savedState.doc.toString();
  try {
    await invoke("write_file", { path: activePath, content: diskContent });
    tab.savedDoc = savedState.doc;
    tab.dirty = !editorView.state.doc.eq(tab.savedDoc);
    tab.state = editorView.state;
    renderTabs();
    updateSaveButton();
    if (!isAuto) showToast(`Tersimpan: ${tab.name}`);
  } catch (err) {
    showToast(`Gagal simpan: ${err}`);
    logPanel(`Error simpan: ${err}`);
  }
}

/* Built-in Lightweight Document Formatter */
function formatActiveDocument() {
  if (!activePath || !editorView || !tabs.has(activePath)) return;
  const tab = tabs.get(activePath);
  const ext = getExt(tab.name);
  const raw = editorView.state.doc.toString();
  let formatted = raw;

  if (ext === "json") {
    try {
      formatted = JSON.stringify(JSON.parse(raw), null, settings.tabSize) + "\n";
    } catch (err) {
      showToast(`JSON belum valid: ${err.message}`);
      return;
    }
  } else {
    const spaces = " ".repeat(settings.tabSize);
    formatted = raw
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(/\t/g, spaces).replace(/[ \t]+$/, ""))
      .join("\n");
    if (formatted.length > 0 && !formatted.endsWith("\n")) {
      formatted += "\n";
    }
  }

  if (formatted === raw) {
    showToast("Dokumen sudah rapi");
    return;
  }
  const cursor = Math.min(editorView.state.selection.main.head, formatted.length);
  editorView.dispatch({
    changes: { from: 0, to: editorView.state.doc.length, insert: formatted },
    selection: { anchor: cursor },
  });
  showToast("Dokumen dirapikan");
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

/* Export & Import ZIP */
function openExportZipModal() {
  if (!workspaceRoot) return;
  const downloadDir = storageStatus.downloads_dir || `${storageStatus.storage_base}/Download`;
  const defaultZip = `${baseName(workspaceRoot)}.zip`;
  openEntryModal({
    title: "Export ZIP Proyek",
    desc: "Folder .git, node_modules, target, .venv, dan .gradle otomatis dilewati.",
    initialValue: defaultZip,
    placeholder: "nama-proyek.zip",
    submitLabel: "Export",
    previewFn: (v) => {
      const name = (v || defaultZip).endsWith(".zip") ? v || defaultZip : `${v}.zip`;
      return `Tujuan: ${joinPath(downloadDir, name)}`;
    },
    onSubmit: async (val) => {
      let name = val || defaultZip;
      if (!name.toLowerCase().endsWith(".zip")) name += ".zip";
      const destZip = joinPath(downloadDir, name);
      const res = await invoke("export_project_zip", { root: workspaceRoot, destZip });
      showToast(`ZIP dibuat: ${res.file_count} file (${formatBytes(res.total_bytes)})`);
      logPanel(`Export ZIP sukses: ${res.zip_path} (${res.file_count} file)`);
    },
  });
}

function openImportZipPrompt(zipPath) {
  const defaultFolder = baseName(zipPath).replace(/\.zip$/i, "") || "imported-project";
  const baseDir = storageStatus.primary_root;
  openEntryModal({
    title: "Import ZIP Project",
    desc: `Ekstrak ${baseName(zipPath)} ke folder baru:`,
    initialValue: defaultFolder,
    placeholder: "nama-folder-proyek",
    submitLabel: "Ekstrak & Buka",
    previewFn: (v) => `Tujuan: ${joinPath(baseDir, v || defaultFolder)}`,
    onSubmit: async (val) => {
      const folder = val || defaultFolder;
      const destDir = joinPath(baseDir, folder);
      const res = await invoke("import_project_zip", { zipPath, destDir });
      showToast(`Ekstrak selesai (${res.file_count} file)`);
      logPanel(`Import ZIP: ${zipPath} -> ${res.dest_dir} (${res.file_count} file)`);
      await openWorkspace(res.dest_dir);
    },
  });
}

/* Entry Modal & Async Confirm Helpers */
function openEntryModal(cfg) {
  entryModalConfig = cfg;
  entryModalSettled = false;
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

function openConfirmModal(title, desc, btnLabel, onConfirm, danger = true) {
  openEntryModal({
    title,
    desc,
    hideInput: true,
    danger,
    submitLabel: btnLabel,
    onSubmit: async () => await onConfirm(),
  });
}

function askConfirmModal(title, desc, btnLabel = "Lanjutkan", danger = false) {
  return new Promise((resolve) => {
    openEntryModal({
      title,
      desc,
      hideInput: true,
      danger,
      submitLabel: btnLabel,
      onSubmit: async () => resolve(true),
      onCancel: () => resolve(false),
    });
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
      closeDrawerOnMobile();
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
      const oldRoot = entry.path;
      const target = await invoke("rename_entry", {
        oldPath: oldRoot,
        newPath: joinPath(dir, val),
      });

      // Sinkronkan tab yang terbuka baik untuk file tunggal maupun isi folder
      const movedEntries = [];
      for (const [k, t] of tabs.entries()) {
        if (k === oldRoot) {
          movedEntries.push({ oldKey: k, newKey: target, tab: t });
        } else if (k.startsWith(oldRoot + "/")) {
          movedEntries.push({
            oldKey: k,
            newKey: target + k.slice(oldRoot.length),
            tab: t,
          });
        }
      }
      for (const { oldKey, newKey, tab } of movedEntries) {
        tabs.delete(oldKey);
        tab.path = newKey;
        tab.name = baseName(newKey);
        tabs.set(newKey, tab);
        ensureTabLanguage(tab);
        if (activePath === oldKey) {
          activePath = newKey;
        }
      }

      if (selectedDir === oldRoot) selectedDir = target;
      else if (selectedDir.startsWith(oldRoot + "/")) {
        selectedDir = target + selectedDir.slice(oldRoot.length);
      }

      const nextExpanded = new Set();
      for (const d of expandedDirs) {
        if (d === oldRoot) nextExpanded.add(target);
        else if (d.startsWith(oldRoot + "/")) nextExpanded.add(target + d.slice(oldRoot.length));
        else nextExpanded.add(d);
      }
      expandedDirs = nextExpanded;

      if (activePath && tabs.has(activePath)) {
        switchTab(activePath);
      } else {
        renderTabs();
        updateTopbarAndBreadcrumbs();
        saveOpenTabsState();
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
        closeDrawerOnMobile();
        openSearchModal(entry.rel_path);
      },
    });
  } else {
    items.push({
      label: "Duplicate File",
      fn: async () => {
        try {
          const dupPath = await invoke("duplicate_entry", { path: entry.path });
          await refreshFiles();
          await openFile(dupPath, baseName(dupPath));
          showToast(`Diduplikasi: ${baseName(dupPath)}`);
        } catch (err) {
          showToast(`Gagal duplikasi: ${err}`);
        }
      },
    });
  }
  items.push({ label: "Rename", fn: () => openRenameModal(entry) });
  items.push({ label: "Copy Path", fn: () => copyText(entry.path, "Path disalin") });
  items.push({
    label: `Delete ${entry.is_dir ? "Folder" : "File"}`,
    danger: true,
    fn: () =>
      openConfirmModal(
        `Hapus "${entry.name}"?`,
        "Data akan terhapus permanen dari penyimpanan.",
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
    { label: "Save All Tabs", fn: () => saveAllDirtyTabs().then(() => showToast("Semua tab tersimpan")) },
    { label: "Format Document", fn: () => formatActiveDocument() },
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

/* Search, Quick Open, & Go to Symbol (@) */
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

async function runWorkspaceReplaceAll() {
  if (!workspaceRoot) return;
  const query = document.getElementById("search-input").value;
  const replacement = document.getElementById("replace-input").value;
  const scopeRel = document.getElementById("search-scope").value;
  if (!query) return showToast("Isi teks yang ingin dicari terlebih dahulu");

  const ok = await askConfirmModal(
    "Replace All di Proyek?",
    `Ganti semua kemunculan "${query}" menjadi "${replacement}" pada ${scopeRel ? `folder "${scopeRel}"` : "seluruh proyek"}?`,
    "Replace All",
    true
  );
  if (!ok) return;

  try {
    await saveAllDirtyTabs();
    const res = await invoke("replace_in_workspace", {
      root: workspaceRoot,
      scopeRel,
      query,
      replacement,
    });
    for (const p of res.changed_paths || []) {
      if (tabs.has(p)) {
        const fresh = await invoke("read_file", { path: p });
        const eol = fresh.includes("\r\n") ? "CRLF" : "LF";
        const clean = eol === "CRLF" ? fresh.replace(/\r\n/g, "\n") : fresh;
        const st = makeEditorState(clean, baseName(p), p);
        const t = tabs.get(p);
        t.eol = eol;
        t.savedDoc = st.doc;
        t.dirty = false;
        t.state = st;
        ensureTabLanguage(t);
        if (activePath === p) switchTab(p);
      }
    }
    await runWorkspaceSearch();
    showToast(`Diganti ${res.replacements} teks di ${res.files_changed} file`);
    logPanel(`Replace All: ${res.replacements} perubahan di ${res.files_changed} file`);
  } catch (err) {
    showToast(`Gagal replace: ${err}`);
  }
}

const SYM_STYLE = {
  fn: { badge: "ƒ", color: "#dcdcaa" },
  func: { badge: "ƒ", color: "#dcdcaa" },
  def: { badge: "ƒ", color: "#dcdcaa" },
  type: { badge: "T", color: "#4ec9b0" },
  class: { badge: "C", color: "#4ec9b0" },
  impl: { badge: "I", color: "#4ec9b0" },
  const: { badge: "v", color: "#4fc1ff" },
  Heading: { badge: "#", color: "#569cd6" },
};

function renderOutlinePane() {
  const fileEl = document.getElementById("outline-file");
  const listEl = document.getElementById("outline-list");
  const q = (document.getElementById("outline-filter")?.value || "").trim().toLowerCase();
  if (!activePath || !tabs.has(activePath)) {
    fileEl.textContent = "Tidak ada file aktif";
    listEl.innerHTML = '<div class="tree-empty">Buka file kode atau Markdown untuk melihat Outline.</div>';
    return;
  }
  fileEl.textContent = relToRoot(activePath) || tabs.get(activePath).name;
  const syms = extractDocumentSymbols().filter((s) => !q || s.name.toLowerCase().includes(q));
  if (!syms.length) {
    listEl.innerHTML = '<div class="tree-empty">Tidak ada simbol terdeteksi.</div>';
    return;
  }
  listEl.innerHTML = "";
  syms.forEach((s) => {
    const st = SYM_STYLE[s.kind] || { badge: "•", color: "#9cdcfe" };
    const row = document.createElement("div");
    row.className = "tree-row";
    row.style.paddingLeft = "10px";
    row.innerHTML = `
      <div class="tree-main">
        <span class="sym-kind" style="color:${st.color};background:${st.color}22">${esc(st.badge)}</span>
        <span class="tree-label">${esc(s.name)}</span>
        <span class="sym-line">:${s.line}</span>
      </div>
    `;
    row.onclick = () => {
      if (editorView) {
        const info = editorView.state.doc.line(Math.min(s.line, editorView.state.doc.lines));
        editorView.dispatch({ selection: { anchor: info.from }, scrollIntoView: true });
        editorView.focus();
      }
      closeDrawerOnMobile();
    };
    listEl.appendChild(row);
  });
}

function extractDocumentSymbols() {
  if (!activePath || !editorView || !tabs.has(activePath)) return [];
  const doc = editorView.state.doc;
  if (doc.length > 300000) return [];
  const ext = getExt(tabs.get(activePath).name);
  const lines = doc.toString().split("\n");
  const out = [];

  const patterns =
    ext === "md"
      ? [{ kind: "Heading", re: /^(#{1,6})\s+(.+)$/, idx: 2 }]
      : [
          { kind: "fn", re: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/, idx: 1 },
          { kind: "type", re: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|type|mod)\s+([A-Za-z_]\w*)/, idx: 1 },
          { kind: "impl", re: /^\s*impl(?:<[^>]+>)?\s+([A-Za-z_][\w:<>, ]*?)(?:\s*\{|$)/, idx: 1 },
          { kind: "def", re: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, idx: 1 },
          { kind: "class", re: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, idx: 1 },
          { kind: "func", re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/, idx: 1 },
          { kind: "func", re: /^\s*func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)/, idx: 1 },
          { kind: "const", re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/, idx: 1 },
        ];

  for (let i = 0; i < lines.length && out.length < 150; i++) {
    const line = lines[i];
    for (const p of patterns) {
      const m = line.match(p.re);
      if (m && m[p.idx]) {
        out.push({ name: m[p.idx].trim(), kind: p.kind, line: i + 1 });
        break;
      }
    }
  }
  return out;
}

function updateModalListSelection(listEl, idx) {
  const rows = listEl.querySelectorAll(".modal-item[data-selectable='1']");
  rows.forEach((r, i) => {
    const sel = i === idx;
    r.classList.toggle("selected", sel);
    if (sel) r.scrollIntoView({ block: "nearest" });
  });
}

function openQuickModal(initialValue = "") {
  if (!workspaceRoot && !initialValue.startsWith(">") && !initialValue.startsWith("@") && !initialValue.startsWith(":")) {
    return document.getElementById("btn-palette").click();
  }
  const inp = document.getElementById("quick-input");
  inp.value = initialValue;
  renderQuickOpen(initialValue);
  openModal("quick-open-modal");
  setTimeout(() => {
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }, 60);
}

function renderQuickOpen(filter = "") {
  const list = document.getElementById("quick-list");
  list.innerHTML = "";
  quickItems = [];
  quickSelectedIdx = 0;

  const raw = String(filter || "");

  // Unified ">" Command Mode (VS Code style)
  if (raw.startsWith(">")) {
    const cmdQ = raw.slice(1).trim().toLowerCase();
    const matchedCmds = commands.filter((c) => !cmdQ || c.label.toLowerCase().includes(cmdQ));
    if (!matchedCmds.length) {
      list.innerHTML = '<div class="modal-item"><small>Perintah tidak ditemukan.</small></div>';
      return;
    }
    matchedCmds.forEach((cmd, idx) => {
      const action = () => {
        closeModal("quick-open-modal");
        cmd.action();
      };
      quickItems.push(action);
      const row = document.createElement("div");
      row.className = "modal-item" + (idx === 0 ? " selected" : "");
      row.dataset.selectable = "1";
      row.textContent = cmd.label;
      row.onclick = action;
      list.appendChild(row);
    });
    return;
  }

  // Unified ":line" Go-to-Line Mode (VS Code style)
  if (raw.startsWith(":")) {
    const max = editorView && activePath ? editorView.state.doc.lines : 0;
    const n = parseInt(raw.slice(1).trim(), 10);
    if (!activePath || !editorView) {
      list.innerHTML = '<div class="modal-item"><small>Buka file terlebih dahulu untuk lompat ke baris.</small></div>';
      return;
    }
    const targetLn = n && n >= 1 ? Math.min(n, max) : 1;
    const action = () => {
      closeModal("quick-open-modal");
      const info = editorView.state.doc.line(targetLn);
      editorView.dispatch({ selection: { anchor: info.from }, scrollIntoView: true });
      editorView.focus();
    };
    quickItems.push(action);
    const row = document.createElement("div");
    row.className = "modal-item selected";
    row.dataset.selectable = "1";
    row.innerHTML = `<strong>Lompat ke Baris ${targetLn}</strong><small>Rentang baris file aktif: 1 - ${max}</small>`;
    row.onclick = action;
    list.appendChild(row);
    return;
  }
  if (raw.startsWith("@")) {
    const symQuery = raw.slice(1).trim().toLowerCase();
    const syms = extractDocumentSymbols().filter(
      (s) => !symQuery || s.name.toLowerCase().includes(symQuery)
    );
    if (!syms.length) {
      list.innerHTML = '<div class="modal-item"><small>Tidak ada simbol ditemukan di file aktif.</small></div>';
      return;
    }
    syms.forEach((s, idx) => {
      const action = () => {
        closeModal("quick-open-modal");
        if (editorView) {
          const info = editorView.state.doc.line(Math.min(s.line, editorView.state.doc.lines));
          editorView.dispatch({ selection: { anchor: info.from }, scrollIntoView: true });
          editorView.focus();
        }
      };
      quickItems.push(action);
      const row = document.createElement("div");
      row.className = "modal-item" + (idx === 0 ? " selected" : "");
      row.dataset.selectable = "1";
      row.innerHTML = `
        <div class="modal-item-top">
          <strong>${esc(s.name)}</strong>
          <span class="hit-badge">${esc(s.kind)} · Ln ${s.line}</span>
        </div>
      `;
      row.onclick = action;
      list.appendChild(row);
    });
    return;
  }

  const q = raw.trim().toLowerCase();
  const matched = entries
    .filter((e) => !e.is_dir && (!q || e.rel_path.toLowerCase().includes(q)))
    .slice(0, 80);
  if (!matched.length) {
    list.innerHTML = '<div class="modal-item"><small>File tidak ditemukan.</small></div>';
    return;
  }
  matched.forEach((f, idx) => {
    const action = async () => {
      closeModal("quick-open-modal");
      await openFile(f.path, f.name);
    };
    quickItems.push(action);
    const row = document.createElement("div");
    row.className = "modal-item" + (idx === 0 ? " selected" : "");
    row.dataset.selectable = "1";
    row.innerHTML = `<div class="modal-item-top"><span style="display:inline-flex;align-items:center;gap:6px">${fileIconHtml(f.name)}<strong>${esc(f.name)}</strong></span></div><small>${esc(f.rel_path)}</small>`;
    row.onclick = action;
    list.appendChild(row);
  });
}

/* Built-in Zero-Dependency Markdown Renderer & Rust Live Server HTML Preview */
function renderMarkdownToHtml(mdText) {
  const isDark = settings.theme === "dark";
  const lines = String(mdText || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inCode = false;
  let codeBuf = [];
  let inList = false;

  const fmtInline = (s) =>
    esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        out.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    const hMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${fmtInline(hMatch[2])}</h${lvl}>`);
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      closeList();
      out.push("<hr/>");
      continue;
    }
    const liMatch = line.match(/^\s*[-*+]\s+(.+)$/);
    if (liMatch) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${fmtInline(liMatch[1])}</li>`);
      continue;
    }
    if (line.startsWith("> ")) {
      closeList();
      out.push(`<blockquote>${fmtInline(line.slice(2))}</blockquote>`);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    closeList();
    out.push(`<p>${fmtInline(line)}</p>`);
  }
  closeList();
  if (inCode) out.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`);

  return `<!doctype html><html><head><meta charset="utf-8"/><style>
    body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.6;padding:20px 24px;max-width:760px;margin:0 auto;background:${isDark ? "#1f1f1f" : "#ffffff"};color:${isDark ? "#e2e8f0" : "#1f2937"};}
    h1,h2,h3{margin:1.1em 0 0.45em;line-height:1.25;}
    h1,h2{border-bottom:1px solid ${isDark ? "#333" : "#e5e7eb"};padding-bottom:6px;}
    p,ul,blockquote,pre{margin:0.65em 0;}
    ul{padding-left:22px;}
    code{font-family:monospace;background:${isDark ? "#2d2d30" : "#f3f4f6"};padding:2px 5px;border-radius:4px;font-size:0.9em;}
    pre{background:${isDark ? "#161618" : "#f3f4f6"};padding:12px;border-radius:6px;overflow-x:auto;}
    pre code{background:none;padding:0;}
    blockquote{border-left:3px solid #0078d4;padding-left:12px;color:${isDark ? "#9ca3af" : "#4b5563"};}
    a{color:#3794ff;}
    hr{border:none;border-top:1px solid ${isDark ? "#333" : "#e5e7eb"};margin:16px 0;}
  </style></head><body>${out.join("\n")}</body></html>`;
}

async function openHtmlPreview() {
  if (!activePath || !editorView || !tabs.has(activePath)) return;
  const tab = tabs.get(activePath);
  const ext = getExt(tab.name);
  const frame = document.getElementById("preview-frame");
  const urlBtn = document.getElementById("btn-preview-url");
  currentPreviewUrl = "";
  urlBtn.classList.add("hidden");

  if (ext === "md") {
    document.getElementById("preview-title").textContent = `Markdown: ${tab.name}`;
    frame.setAttribute("sandbox", "allow-scripts allow-forms allow-modals");
    frame.removeAttribute("src");
    frame.srcdoc = renderMarkdownToHtml(editorView.state.doc.toString());
    openModal("preview-modal");
    return;
  }

  // Gunakan Rust Built-in Live Server jika berada di dalam workspace
  if (workspaceRoot && activePath.startsWith(workspaceRoot + "/")) {
    try {
      await saveAllDirtyTabs();
      const baseUrl = await invoke("start_live_server", { root: workspaceRoot });
      const rel = relToRoot(activePath);
      const liveUrl = `${baseUrl}/${encodeRepoPath(rel)}`;
      currentPreviewUrl = liveUrl;

      document.getElementById("preview-title").textContent = `Live: ${tab.name}`;
      urlBtn.textContent = baseUrl.replace(/^http:\/\//, "");
      urlBtn.classList.remove("hidden");

      frame.removeAttribute("srcdoc");
      frame.setAttribute("sandbox", "allow-scripts allow-forms allow-same-origin allow-modals");
      frame.src = `${liveUrl}?t=${Date.now()}`;
      openModal("preview-modal");
      return;
    } catch (err) {
      logPanel(`Fallback preview srcdoc (${err})`);
    }
  }

  // Fallback srcdoc aman (pakai callback replacement agar pola $& di JS/CSS tidak rusak)
  const dir = parentPath(activePath);
  let built = editorView.state.doc.toString();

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
    if (cssText !== null) built = built.replace(m[0], () => `<style>\n${cssText}\n</style>`);
  }

  const jsMatches = [...built.matchAll(/<script[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi)];
  for (const m of jsMatches) {
    const jsText = await readLocal(m[1]);
    if (jsText !== null) {
      const safe = jsText.replace(/<\/script/gi, "<\\/script");
      built = built.replace(m[0], () => `<script>\n${safe}\n</script>`);
    }
  }

  document.getElementById("preview-title").textContent = `Preview: ${baseName(activePath)}`;
  frame.setAttribute("sandbox", "allow-scripts allow-forms allow-modals");
  frame.removeAttribute("src");
  frame.srcdoc = built;
  openModal("preview-modal");
}

/* Folder & ZIP Browser */
function renderBrowserShortcuts() {
  const bar = document.getElementById("browser-shortcuts");
  bar.innerHTML = "";
  const list = [
    { label: "AdCode", path: storageStatus.primary_root },
    { label: "Home/Storage", path: storageStatus.storage_base },
    { label: "Download", path: storageStatus.downloads_dir || `${storageStatus.storage_base}/Download` },
    { label: "Documents", path: storageStatus.documents_dir || `${storageStatus.storage_base}/Documents` },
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
    if (browserPurpose === "pick_zip") {
      const items = await invoke("list_dir_and_zips", { path: target });
      box.innerHTML = "";
      if (!items.length) {
        box.innerHTML = '<div class="modal-item"><small>Tidak ada folder atau file .zip di sini.</small></div>';
        return;
      }
      items.forEach((it) => {
        const row = document.createElement("div");
        row.className = "browser-row" + (it.is_dir ? "" : " is-zip");
        row.innerHTML = `${it.is_dir ? SVG_FOLDER : SVG_ZIP}<span>${esc(it.name)}</span>`;
        row.onclick = () => {
          if (it.is_dir) {
            loadBrowserDir(it.path);
          } else {
            closeModal("browser-modal");
            openImportZipPrompt(it.path);
          }
        };
        box.appendChild(row);
      });
    } else {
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
    }
  } catch (err) {
    box.innerHTML = `<div class="modal-item"><small>${esc(String(err))}</small></div>`;
  }
}

function openFolderBrowser(purpose) {
  browserPurpose = purpose;
  const titleEl = document.getElementById("browser-title");
  const selectBtn = document.getElementById("btn-select-browser");
  if (purpose === "pick_base") {
    titleEl.textContent = "Pilih Lokasi Induk";
    selectBtn.textContent = "Pilih Folder";
    selectBtn.classList.remove("hidden");
  } else if (purpose === "pick_zip") {
    titleEl.textContent = "Pilih File ZIP Proyek";
    selectBtn.classList.add("hidden");
  } else {
    titleEl.textContent = "Open Folder";
    selectBtn.textContent = "Pilih Folder";
    selectBtn.classList.remove("hidden");
  }
  renderBrowserShortcuts();
  const start =
    purpose === "pick_zip"
      ? storageStatus.downloads_dir || `${storageStatus.storage_base}/Download`
      : purpose === "pick_base"
      ? projectBaseDir || storageStatus.primary_root
      : storageStatus.primary_root;
  openModal("browser-modal");
  loadBrowserDir(start);
}

function openNewProjectModal() {
  if (!storageStatus.has_primary_access) {
    showToast("Aktifkan izin penyimpanan terlebih dahulu");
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
  { label: "Open Terminal (Ctrl+`)", action: () => openBottomPanel("terminal") },
  { label: "Open Output Log", action: () => openBottomPanel("log") },
  { label: "Open Problems Panel", action: () => openBottomPanel("problems") },
  { label: "Run Active File (F5)", action: () => runActiveFile() },
  { label: "Live Preview HTML / Markdown", action: () => activePath && openHtmlPreview() },
  { label: "Format Document (Shift+Alt+F)", action: () => formatActiveDocument() },
  { label: "Go to Symbol in File (Ctrl+Shift+O)", action: () => activePath && openQuickModal("@") },
  { label: "Show Document Outline", action: () => { if (workspaceRoot) { setDrawerTab("outline"); toggleDrawer(true); } } },
  { label: "Go to Line (Ctrl+G)", action: () => openGoToLineModal() },
  { label: "Quick Open File (Ctrl+P)", action: () => openQuickModal("") },
  { label: "Reopen Closed Tab (Ctrl+Shift+T)", action: () => reopenClosedTab() },
  { label: "Search & Replace in Folder (Ctrl+Shift+F)", action: () => openSearchModal("") },
  { label: "Save File (Ctrl+S)", action: () => saveActiveFile(false) },
  { label: "Save All Tabs (Ctrl+Shift+S)", action: () => saveAllDirtyTabs().then(() => showToast("Semua tab tersimpan")) },
  { label: "New File", action: () => workspaceRoot && openCreateFileModal(selectedDir || workspaceRoot) },
  { label: "New Folder", action: () => workspaceRoot && openCreateDirModal(selectedDir || workspaceRoot) },
  { label: "Explorer Sidebar (Ctrl+Shift+E)", action: () => { if (workspaceRoot) { setDrawerTab("files"); toggleDrawer(true); } } },
  { label: "Source Control (Ctrl+Shift+G)", action: () => { if (workspaceRoot) { setDrawerTab("git"); toggleDrawer(true); } } },
  { label: "GitHub Sync Config", action: () => openGitConfigModal() },
  { label: "Setup Termux Bridge", action: () => openTermuxModal() },
  { label: "Export Project ZIP", action: () => openExportZipModal() },
  { label: "Import ZIP Project", action: () => openFolderBrowser("pick_zip") },
  { label: "New Project Folder", action: () => openNewProjectModal() },
  { label: "Open Folder", action: () => openFolderBrowser("open") },
  { label: "Find & Replace in File (Ctrl+F)", action: () => activePath && openSearchPanel(editorView) },
  { label: "Close Find Panel", action: () => editorView && closeSearchPanel(editorView) },
  { label: "Select Next Occurrence (Ctrl+D)", action: () => activePath && selectNextOccurrence(editorView) },
  { label: "Toggle Comment Line (Ctrl+/)", action: () => activePath && toggleComment(editorView) },
  { label: "Move Line Up (Alt+Up)", action: () => activePath && moveLineUp(editorView) },
  { label: "Move Line Down (Alt+Down)", action: () => activePath && moveLineDown(editorView) },
  { label: "Duplicate Line (Shift+Alt+Down)", action: () => activePath && copyLineDown(editorView) },
  { label: "Delete Line (Ctrl+Shift+K)", action: () => activePath && deleteLine(editorView) },
  { label: "Select All", action: () => activePath && selectAll(editorView) },
  { label: "Fold All", action: () => activePath && foldAll(editorView) },
  { label: "Unfold All", action: () => activePath && unfoldAll(editorView) },
  { label: "Toggle Zen Mode (Alt+Z)", action: () => toggleZenMode() },
  { label: "Zoom In (Ctrl+=)", action: () => adjustFontSize(1) },
  { label: "Zoom Out (Ctrl+-)", action: () => adjustFontSize(-1) },
  { label: "Reset Zoom (Ctrl+0)", action: () => adjustFontSize(0) },
  {
    label: "Toggle Render Whitespace",
    action: () => {
      settings.renderWhitespace = !settings.renderWhitespace;
      saveSettings();
      reconfigureEditorSettings();
    },
  },
  {
    label: "Toggle Word Wrap",
    action: () => {
      settings.wordWrap = !settings.wordWrap;
      saveSettings();
      reconfigureEditorSettings();
    },
  },
  { label: "Editor Settings (Ctrl+,)", action: () => openModal("settings-modal") },
  { label: "Back to Welcome", action: () => showWelcomeView() },
];

function renderPalette(filter = "") {
  const list = document.getElementById("palette-list");
  list.innerHTML = "";
  paletteItems = [];
  paletteSelectedIdx = 0;
  const q = filter.toLowerCase();
  commands
    .filter((c) => c.label.toLowerCase().includes(q))
    .forEach((cmd, idx) => {
      const run = () => {
        closeModal("palette-modal");
        cmd.action();
      };
      paletteItems.push(run);
      const item = document.createElement("div");
      item.className = "modal-item" + (idx === 0 ? " selected" : "");
      item.dataset.selectable = "1";
      item.textContent = cmd.label;
      item.onclick = run;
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

function setupBottomPanelResizer() {
  const resizer = document.getElementById("panel-resizer");
  const panel = document.getElementById("bottom-panel");
  if (!resizer || !panel) return;

  let dragging = false;
  resizer.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    dragging = true;
    panel.classList.remove("maximized");
    resizer.setPointerCapture(e.pointerId);
  });
  resizer.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const wsRect = document.getElementById("workspace-view").getBoundingClientRect();
    const newH = Math.max(110, Math.min(wsRect.height * 0.8, wsRect.bottom - e.clientY - 24));
    document.documentElement.style.setProperty("--panel-h", `${Math.round(newH)}px`);
  });
  const stopDrag = () => {
    dragging = false;
  };
  resizer.addEventListener("pointerup", stopDrag);
  resizer.addEventListener("pointercancel", stopDrag);
}

function bindEvents() {
  [
    "search-modal", "quick-open-modal", "palette-modal", "project-modal",
    "browser-modal", "entry-modal", "action-modal", "settings-modal",
    "termux-modal", "git-config-modal", "preview-modal",
  ].forEach((id) => {
    const m = document.getElementById(id);
    m.addEventListener("click", (e) => {
      if (e.target === m) closeModal(id);
    });
  });

  // Horizontal mouse-wheel scroll on tab strip for Desktop/Linux
  document.getElementById("tab-bar").addEventListener(
    "wheel",
    (e) => {
      if (e.deltaY !== 0) {
        e.currentTarget.scrollLeft += e.deltaY;
      }
    },
    { passive: true }
  );

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (closeTopOverlay()) e.preventDefault();
      return;
    }
    if (e.key === "F5") {
      e.preventDefault();
      runActiveFile();
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const ak = e.key.toLowerCase();
      if (ak === "w" && activePath) {
        e.preventDefault();
        closeTab(activePath);
        return;
      }
      if (ak === "z") {
        e.preventDefault();
        toggleZenMode();
        return;
      }
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === "p" && e.shiftKey) {
      e.preventDefault();
      document.getElementById("btn-palette").click();
    } else if (k === "p" && !e.shiftKey) {
      e.preventDefault();
      openQuickModal("");
    } else if (k === "o" && e.shiftKey) {
      e.preventDefault();
      if (activePath) openQuickModal("@");
    } else if (k === "t" && e.shiftKey) {
      e.preventDefault();
      reopenClosedTab();
    } else if (k === "e" && e.shiftKey) {
      e.preventDefault();
      if (workspaceRoot) {
        setDrawerTab("files");
        toggleDrawer(true);
      }
    } else if (k === "g" && e.shiftKey) {
      e.preventDefault();
      if (workspaceRoot) {
        setDrawerTab("git");
        toggleDrawer(true);
      }
    } else if (k === "g" && !e.shiftKey) {
      e.preventDefault();
      openGoToLineModal();
    } else if (k === "w" && !e.shiftKey) {
      if (activePath) {
        e.preventDefault();
        closeTab(activePath);
      }
    } else if (k === "f" && e.shiftKey) {
      e.preventDefault();
      openSearchModal("");
    } else if (k === "b" && !e.shiftKey) {
      e.preventDefault();
      toggleDrawer();
    } else if (e.key === ",") {
      e.preventDefault();
      openModal("settings-modal");
    } else if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      adjustFontSize(1);
    } else if (e.key === "-") {
      e.preventDefault();
      adjustFontSize(-1);
    } else if (e.key === "0") {
      e.preventDefault();
      adjustFontSize(0);
    } else if (e.key === "`") {
      e.preventDefault();
      toggleBottomPanelTab("terminal");
    }
  });

  // Topbar & Command Center & Activity Bar
  document.getElementById("command-center").onclick = () => openQuickModal("");
  document.querySelectorAll("#activity-bar .act-btn").forEach((btn) => {
    btn.onclick = () => {
      const view = btn.dataset.view;
      if (view === "files" || view === "git" || view === "outline") {
        if (!workspaceRoot) return;
        const drawer = document.getElementById("explorer-drawer");
        const isOpen = !drawer.classList.contains("hidden");
        if (isOpen && drawerTab === view) {
          toggleDrawer(false);
        } else {
          setDrawerTab(view);
          toggleDrawer(true);
        }
      } else if (view === "search") {
        openSearchModal("");
      } else if (view === "run") {
        if (activePath && tabs.has(activePath) && RUNNABLE_EXTS.has(getExt(tabs.get(activePath).name))) {
          runActiveFile();
        } else {
          toggleBottomPanelTab("terminal");
        }
      } else if (view === "palette") {
        document.getElementById("btn-palette").click();
      } else if (view === "settings") {
        openModal("settings-modal");
      }
    };
  });
  document.getElementById("btn-explorer").onclick = () => toggleDrawer();
  document.getElementById("btn-close-drawer").onclick = () => toggleDrawer(false);
  document.getElementById("drawer-backdrop").onclick = () => toggleDrawer(false);
  document.getElementById("btn-save").onclick = () => saveActiveFile(false);
  document.getElementById("btn-search").onclick = () => openSearchModal("");
  document.getElementById("btn-run-code").onclick = () => runActiveFile();
  document.getElementById("btn-preview-html").onclick = () => openHtmlPreview();
  document.getElementById("btn-settings").onclick = () => openModal("settings-modal");
  document.getElementById("btn-quick-open").onclick = () => openQuickModal("");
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
  document.getElementById("btn-welcome-import-zip").onclick = () => openFolderBrowser("pick_zip");
  document.getElementById("btn-welcome-settings").onclick = () => openModal("settings-modal");

  // Drawer Switcher, Outline & Files
  document.getElementById("drawer-tab-files").onclick = () => setDrawerTab("files");
  document.getElementById("drawer-tab-git").onclick = () => setDrawerTab("git");
  document.getElementById("drawer-tab-outline").onclick = () => setDrawerTab("outline");
  document.getElementById("outline-filter").addEventListener("input", () => renderOutlinePane());
  document.getElementById("btn-collapse-all").onclick = () => {
    expandedDirs.clear();
    selectedDir = workspaceRoot;
    updateTargetDirBar();
    renderTree();
  };
  document.getElementById("btn-reveal-active").onclick = () => {
    if (!activePath || !workspaceRoot) return;
    expandParents(activePath);
    const parent = parentPath(activePath);
    selectedDir = parent.startsWith(workspaceRoot) ? parent : workspaceRoot;
    updateTargetDirBar();
    renderTree();
    const activeRow = document.querySelector("#file-tree .tree-row.active");
    if (activeRow) activeRow.scrollIntoView({ block: "nearest" });
  };
  document.getElementById("btn-tab-menu").onclick = () => openTabMenu();
  document.getElementById("btn-empty-explorer").onclick = () => toggleDrawer(true);
  document.getElementById("btn-empty-newfile").onclick = () => openCreateFileModal(workspaceRoot);
  document.getElementById("btn-new-file").onclick = () => openCreateFileModal(selectedDir || workspaceRoot);
  document.getElementById("btn-new-dir").onclick = () => openCreateDirModal(selectedDir || workspaceRoot);
  document.getElementById("btn-drawer-refresh").onclick = () => {
    refreshFiles();
    showToast("Diperbarui");
  };
  document.getElementById("btn-switch-workspace").onclick = () => {
    closeDrawerOnMobile();
    openFolderBrowser("open");
  };
  document.getElementById("btn-go-welcome").onclick = () => showWelcomeView();
  document.getElementById("btn-export-zip").onclick = () => openExportZipModal();
  document.getElementById("drawer-ws-path").onclick = () =>
    workspaceRoot && copyText(workspaceRoot, "Path disalin");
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

  // Git Pane
  document.getElementById("btn-git-config").onclick = () => openGitConfigModal();
  document.getElementById("btn-git-refresh").onclick = () => scanGitStatus();
  document.getElementById("btn-git-push").onclick = () => pushGitChanges();
  document.getElementById("btn-git-pull").onclick = () => pullFromGitHub();
  document.getElementById("btn-close-git-cfg").onclick = () => closeModal("git-config-modal");
  document.getElementById("btn-cancel-git-cfg").onclick = () => closeModal("git-config-modal");
  document.getElementById("btn-save-git-cfg").onclick = () => {
    gitConfig = {
      repo: cleanRepoSlug(document.getElementById("git-cfg-repo").value),
      branch: document.getElementById("git-cfg-branch").value.trim() || "main",
      token: document.getElementById("git-cfg-token").value.trim(),
    };
    saveGitConfigForWorkspace();
    closeModal("git-config-modal");
    showToast("Konfigurasi GitHub disimpan");
    if (gitConfig.repo) scanGitStatus();
  };

  // Bottom Panel & Statusbar
  document.getElementById("btn-problems-toggle").onclick = () => toggleBottomPanelTab("problems");
  document.getElementById("btn-terminal-toggle").onclick = () => toggleBottomPanelTab("terminal");
  document.getElementById("btn-output-toggle").onclick = () => toggleBottomPanelTab("log");
  document.getElementById("tab-btn-terminal").onclick = () => setPanelTab("terminal");
  document.getElementById("tab-btn-problems").onclick = () => setPanelTab("problems");
  document.getElementById("tab-btn-log").onclick = () => setPanelTab("log");
  document.getElementById("btn-max-panel").onclick = () => {
    document.getElementById("bottom-panel").classList.toggle("maximized");
  };
  document.getElementById("btn-close-panel").onclick = () => {
    document.getElementById("bottom-panel").classList.add("hidden");
    syncStatusPanelHighlights();
  };
  document.getElementById("btn-copy-ws-path").onclick = () =>
    workspaceRoot && copyText(workspaceRoot, "Path disalin");
  document.getElementById("btn-goto-line").onclick = () => openGoToLineModal();
  document.getElementById("status-branch").onclick = () => {
    if (!workspaceRoot) return;
    setDrawerTab("git");
    toggleDrawer(true);
  };
  document.getElementById("status-indent").onclick = () => {
    settings.tabSize = settings.tabSize === 2 ? 4 : 2;
    saveSettings();
    reconfigureEditorSettings();
    showToast(`Indentasi: ${settings.tabSize} spasi`);
  };
  document.getElementById("status-eol").onclick = () => {
    if (!activePath || !tabs.has(activePath)) return;
    const tab = tabs.get(activePath);
    tab.eol = (tab.eol || "LF") === "LF" ? "CRLF" : "LF";
    tab.dirty = true;
    document.getElementById("status-eol").textContent = tab.eol;
    renderTabs();
    updateSaveButton();
    showToast(`Baris baru diubah ke ${tab.eol} (simpan untuk menerapkan)`);
  };
  document.getElementById("btn-wrap-toggle").onclick = () => {
    settings.wordWrap = !settings.wordWrap;
    saveSettings();
    reconfigureEditorSettings();
    showToast(settings.wordWrap ? "Word Wrap aktif" : "Word Wrap nonaktif");
  };

  // Terminal Events
  document.getElementById("btn-term-mode-local").onclick = () => {
    termMode = "local";
    localStorage.setItem(TERM_MODE_KEY, termMode);
    updateTermUI();
    appendTermMeta(
      storageStatus.platform === "android" ? "Mode: Local (/system/bin/sh)" : "Mode: Linux Shell",
      "meta"
    );
  };
  document.getElementById("btn-term-mode-termux").onclick = () => {
    termMode = "termux";
    localStorage.setItem(TERM_MODE_KEY, termMode);
    updateTermUI();
    checkTermuxBridgeSilent();
    appendTermMeta("Mode: Termux Bridge (" + termuxConfig.url + ")", "meta");
  };
  document.getElementById("btn-termux-setup").onclick = () => openTermuxModal();
  document.getElementById("btn-term-stop").onclick = async () => {
    try {
      if (termMode === "local") {
        await invoke("stop_shell_command");
      } else {
        await invoke("stop_termux_bridge", {
          url: termuxConfig.url,
          token: termuxConfig.token,
        });
      }
      showToast("Menghentikan proses...");
    } catch (err) {
      showToast(`Gagal hentikan: ${err}`);
    }
  };
  document.getElementById("btn-term-clear").onclick = () => {
    document.getElementById("term-output").innerHTML = "";
  };
  document.querySelectorAll("#term-chips button").forEach((b) => {
    b.onclick = () => executeTermCommand(b.dataset.cmd);
  });
  const termInput = document.getElementById("term-input");
  const submitTerm = () => {
    const val = termInput.value;
    termInput.value = "";
    executeTermCommand(val);
  };
  document.getElementById("btn-term-send").onclick = submitTerm;
  termInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitTerm();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (termHistIdx > 0) {
        termHistIdx--;
        termInput.value = termHistory[termHistIdx] || "";
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (termHistIdx < termHistory.length - 1) {
        termHistIdx++;
        termInput.value = termHistory[termHistIdx] || "";
      } else {
        termHistIdx = termHistory.length;
        termInput.value = "";
      }
    }
  });
  document.getElementById("btn-term-prev").onclick = () => {
    if (termHistIdx > 0) {
      termHistIdx--;
      termInput.value = termHistory[termHistIdx] || "";
    }
  };
  document.getElementById("btn-term-next").onclick = () => {
    if (termHistIdx < termHistory.length - 1) {
      termHistIdx++;
      termInput.value = termHistory[termHistIdx] || "";
    } else {
      termHistIdx = termHistory.length;
      termInput.value = "";
    }
  };

  // Termux Setup Modal
  document.getElementById("btn-close-termux").onclick = () => closeModal("termux-modal");
  document.getElementById("termux-token").addEventListener("input", updateBridgeCmdPreview);
  document.getElementById("btn-save-bridge-script").onclick = async () => {
    try {
      const saved = await invoke("save_termux_bridge_script", { destDir: storageStatus.primary_root });
      const tok = document.getElementById("termux-token").value.trim();
      const cmd = tok ? `ADCODE_TOKEN=${tok} python3 ${saved}` : `python3 ${saved}`;
      document.getElementById("termux-cmd-preview").textContent = cmd;
      showToast("adcode_bridge.py tersimpan!");
    } catch (err) {
      showToast(`Gagal simpan skrip: ${err}`);
    }
  };
  document.getElementById("btn-copy-bridge-cmd").onclick = () => {
    copyText(document.getElementById("termux-cmd-preview").textContent, "Perintah disalin");
  };
  document.getElementById("btn-test-termux").onclick = async () => {
    termuxConfig.url = document.getElementById("termux-url").value.trim() || "http://127.0.0.1:7878";
    termuxConfig.token = document.getElementById("termux-token").value.trim();
    saveTermuxConfig();
    const stEl = document.getElementById("termux-conn-status");
    stEl.textContent = "Status: Mengecek koneksi...";
    try {
      const res = await invoke("check_termux_bridge", {
        url: termuxConfig.url,
        token: termuxConfig.token,
      });
      bridgeOnline = true;
      stEl.textContent = `Status: Terhubung (${res})`;
      termMode = "termux";
      localStorage.setItem(TERM_MODE_KEY, termMode);
      updateTermUI();
      showToast("Termux Bridge terhubung!");
    } catch (err) {
      bridgeOnline = false;
      stEl.textContent = `Status: Gagal (${err})`;
      updateTermUI();
    }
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
  document.getElementById("btn-replace-all").onclick = () => runWorkspaceReplaceAll();

  // Quick Open & Palette (with ArrowUp/ArrowDown/Enter navigation)
  document.getElementById("btn-close-quick").onclick = () => closeModal("quick-open-modal");
  document.getElementById("btn-done-quick").onclick = () => closeModal("quick-open-modal");
  const quickInp = document.getElementById("quick-input");
  quickInp.addEventListener("input", (e) => renderQuickOpen(e.target.value));
  quickInp.addEventListener("keydown", (e) => {
    if (!quickItems.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      quickSelectedIdx = (quickSelectedIdx + 1) % quickItems.length;
      updateModalListSelection(document.getElementById("quick-list"), quickSelectedIdx);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      quickSelectedIdx = (quickSelectedIdx - 1 + quickItems.length) % quickItems.length;
      updateModalListSelection(document.getElementById("quick-list"), quickSelectedIdx);
    } else if (e.key === "Enter") {
      e.preventDefault();
      quickItems[quickSelectedIdx]?.();
    }
  });

  document.getElementById("btn-close-palette").onclick = () => closeModal("palette-modal");
  document.getElementById("btn-done-palette").onclick = () => closeModal("palette-modal");
  const palInp = document.getElementById("palette-input");
  palInp.addEventListener("input", (e) => renderPalette(e.target.value));
  palInp.addEventListener("keydown", (e) => {
    if (!paletteItems.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      paletteSelectedIdx = (paletteSelectedIdx + 1) % paletteItems.length;
      updateModalListSelection(document.getElementById("palette-list"), paletteSelectedIdx);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      paletteSelectedIdx = (paletteSelectedIdx - 1 + paletteItems.length) % paletteItems.length;
      updateModalListSelection(document.getElementById("palette-list"), paletteSelectedIdx);
    } else if (e.key === "Enter") {
      e.preventDefault();
      paletteItems[paletteSelectedIdx]?.();
    }
  });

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

  // Folder / ZIP browser
  document.getElementById("btn-close-browser").onclick = () => closeModal("browser-modal");
  document.getElementById("btn-cancel-browser").onclick = () => closeModal("browser-modal");
  document.getElementById("btn-browser-up").onclick = () => loadBrowserDir(parentPath(browserCurrentPath));
  document.getElementById("btn-browser-mkdir").onclick = () => {
    openEntryModal({
      title: "New Folder di Sini",
      desc: "Folder dibuat langsung di penyimpanan:",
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
    } else if (browserPurpose === "open") {
      await openWorkspace(browserCurrentPath);
    }
  };

  // Entry modal & action sheet
  document.getElementById("btn-close-entry").onclick = () => closeModal("entry-modal");
  document.getElementById("btn-cancel-entry").onclick = () => closeModal("entry-modal");
  const submitEntry = async () => {
    if (!entryModalConfig) return;
    const cfg = entryModalConfig;
    const val = document.getElementById("entry-modal-input").value.trim();
    try {
      entryModalSettled = true;
      await cfg.onSubmit(val);
      entryModalConfig = null;
      closeModal("entry-modal");
    } catch (err) {
      entryModalSettled = false;
      showToast(`Gagal: ${err}`);
    }
  };
  document.getElementById("btn-submit-entry").onclick = submitEntry;
  document.getElementById("entry-modal-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitEntry();
    }
  });
  document.getElementById("btn-close-action").onclick = () => closeModal("action-modal");

  // Settings
  document.getElementById("btn-close-settings").onclick = () => closeModal("settings-modal");
  document.getElementById("btn-done-settings").onclick = () => closeModal("settings-modal");
  document.getElementById("set-theme").onchange = (e) => { settings.theme = e.target.value; saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-font-size").onchange = (e) => { settings.fontSize = Number(e.target.value); saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-tab-size").onchange = (e) => { settings.tabSize = Number(e.target.value); saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-word-wrap").onchange = (e) => { settings.wordWrap = e.target.checked; saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-auto-save").onchange = (e) => { settings.autoSave = e.target.checked; saveSettings(); };
  document.getElementById("set-trim-ws").onchange = (e) => { settings.trimTrailingWhitespace = e.target.checked; saveSettings(); };
  document.getElementById("set-final-nl").onchange = (e) => { settings.insertFinalNewline = e.target.checked; saveSettings(); };
  document.getElementById("set-render-ws").onchange = (e) => { settings.renderWhitespace = e.target.checked; saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-lint").onchange = (e) => { settings.lint = e.target.checked; saveSettings(); reconfigureEditorSettings(); };
  document.getElementById("set-strict-lint").onchange = (e) => { settings.strictLint = e.target.checked; saveSettings(); reconfigureEditorSettings(); };

  // HTML / Markdown Preview
  document.getElementById("btn-close-preview").onclick = () => closeModal("preview-modal");
  document.getElementById("btn-reload-preview").onclick = () => openHtmlPreview();
  document.getElementById("btn-preview-url").onclick = () => {
    if (currentPreviewUrl) {
      copyText(currentPreviewUrl, `URL Live Server disalin: ${currentPreviewUrl}`);
    }
  };

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshStorageStatus();
  });
  const onResize = () => {
    syncViewportHeight();
    syncWorkbenchDrawer();
  };
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewportHeight);
    window.visualViewport.addEventListener("scroll", syncViewportHeight);
  }
  window.addEventListener("resize", onResize);
}

async function init() {
  syncViewportHeight();
  applySettingsToUI();

  editorView = new EditorView({
    state: makeEditorState("", "untitled.txt"),
    parent: document.getElementById("editor-container"),
  });

  setupAccessoryBar();
  setupBottomPanelResizer();
  bindEvents();
  await refreshStorageStatus();
  updateTermUI();
  if (storageStatus.platform === "android") {
    appendTermMeta("AdCode Terminal siap. Mode Local jalan offline; pilih Termux + Bridge untuk python3/node/cargo/git.", "meta");
    checkTermuxBridgeSilent();
  } else {
    appendTermMeta("AdCode Linux Shell siap. python3/node/cargo/gcc/git langsung jalan lokal.", "meta");
  }
  showWelcomeView();
}

init();
