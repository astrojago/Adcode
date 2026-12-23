// Store mini (±40 baris) berbasis useSyncExternalStore — pengganti Redux/Zustand agar tetap ringan.
import { useSyncExternalStore } from "react";

export type SidebarView = "explorer" | "search" | "git";
export type PanelView = "terminal" | "problems" | "output";

export interface Settings {
  theme: "dark" | "light";
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  autoSave: boolean;
  lineNumbers: boolean;
  lint: boolean;
  formatOnSave: boolean;
  renderWhitespace: boolean;
  minimap: boolean;
}

export interface Diag {
  from: number;
  to: number;
  line: number;
  col: number;
  message: string;
  severity: "error" | "warning" | "info";
}

export interface MenuItem {
  label?: string;
  shortcut?: string;
  separator?: boolean;
  disabled?: boolean;
  danger?: boolean;
  action?: () => void;
}

export type Dialog =
  | { kind: "prompt"; title: string; label?: string; value: string; placeholder?: string; okLabel?: string; validate?: (v: string) => string | null; resolve: (v: string | null) => void }
  | { kind: "confirm"; title: string; message: string; okLabel: string; altLabel?: string; danger?: boolean; resolve: (v: "ok" | "alt" | null) => void }
  | { kind: "newproject"; resolve: (v: { template: string; name: string } | null) => void };

export interface OutLine {
  text: string;
  cls?: "err" | "warn" | "info" | "dim" | "ok";
}

export interface AppState {
  workspace: string | null;
  tabs: string[];
  active: string | null;
  dirty: Record<string, true>;
  sidebarView: SidebarView | null;
  panel: PanelView | null;
  settings: Settings;
  diagnostics: Record<string, Diag[]>;
  cursor: { line: number; col: number; sel: number; lines: number };
  palette: { mode: "files" | "commands" | "line" | "symbols" | "projects"; initial?: string } | null;
  dialog: Dialog | null;
  menu: { x: number; y: number; items: MenuItem[] } | null;
  previewPath: string | null;
  diffPath: string | null;
  output: OutLine[];
  toasts: { id: number; text: string; kind?: "err" | "ok" }[];
  running: boolean;
  nativeMode: boolean;
  selected: string | null;
  mobileSidebar: boolean;
}

export const defaultSettings: Settings = {
  theme: "dark",
  fontSize: 14,
  tabSize: 2,
  wordWrap: false,
  autoSave: false,
  lineNumbers: true,
  lint: true,
  formatOnSave: false,
  renderWhitespace: false,
  minimap: true,
};

const UI_KEY = "adcode.ui.v2";

function loadPersisted(): Partial<AppState> {
  try {
    return JSON.parse(localStorage.getItem(UI_KEY) || "{}");
  } catch {
    return {};
  }
}

const saved = loadPersisted();
const wide = typeof window !== "undefined" && window.innerWidth >= 768;

let state: AppState = {
  workspace: saved.workspace ?? null,
  tabs: saved.tabs ?? ["adcode://welcome"],
  active: saved.active ?? "adcode://welcome",
  dirty: {},
  sidebarView: saved.sidebarView === undefined ? (wide ? "explorer" : null) : saved.sidebarView,
  panel: saved.panel ?? null,
  settings: { ...defaultSettings, ...(saved.settings ?? {}) },
  diagnostics: {},
  cursor: { line: 1, col: 1, sel: 0, lines: 1 },
  palette: null,
  dialog: null,
  menu: null,
  previewPath: null,
  diffPath: null,
  output: [{ text: "AdCode siap. Output eksekusi akan tampil di sini.", cls: "dim" }],
  toasts: [],
  running: false,
  nativeMode: false,
  selected: null,
  mobileSidebar: false,
};

const subs = new Set<() => void>();
let persistTimer: number | undefined;

export const getState = () => state;

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...p };
  subs.forEach((f) => f());
  window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    const { workspace, tabs, active, sidebarView, panel, settings } = state;
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ workspace, tabs, active, sidebarView, panel, settings }));
    } catch {
      /* quota */
    }
  }, 300);
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => selector(state),
  );
}

let toastId = 1;
export function toast(text: string, kind?: "err" | "ok") {
  const id = toastId++;
  setState((s) => ({ toasts: [...s.toasts, { id, text, kind }].slice(-4) }));
  window.setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 2800);
}

export function log(text: string, cls?: OutLine["cls"]) {
  setState((s) => ({ output: [...s.output, { text, cls }].slice(-500) }));
}
