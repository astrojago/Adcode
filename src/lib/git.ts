// Source control ringan berbasis snapshot (tanpa git asli): init → ubah → commit / discard.
import { useSyncExternalStore } from "react";
import { vfs } from "./vfs";
import { relative } from "./path";

export interface CommitInfo {
  id: string;
  msg: string;
  time: number;
  changed: number;
}
interface GitData {
  branch: string;
  head: Record<string, string>;
  log: CommitInfo[];
}
export type ChangeStatus = "M" | "U" | "D";
export interface Change {
  rel: string;
  status: ChangeStatus;
}

const KEY = (ws: string) => "adcode.git.v1:" + ws;
let version = 0;
const subs = new Set<() => void>();
const cache = new Map<string, GitData | null>();
const emit = () => {
  version++;
  subs.forEach((f) => f());
};
export const useGitVersion = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => version,
  );

function load(ws: string): GitData | null {
  if (cache.has(ws)) return cache.get(ws)!;
  let d: GitData | null = null;
  try {
    const raw = localStorage.getItem(KEY(ws));
    d = raw ? (JSON.parse(raw) as GitData) : null;
  } catch {
    d = null;
  }
  cache.set(ws, d);
  return d;
}
function save(ws: string, d: GitData | null) {
  cache.set(ws, d);
  try {
    if (d) localStorage.setItem(KEY(ws), JSON.stringify(d));
    else localStorage.removeItem(KEY(ws));
  } catch {
    /* quota */
  }
  emit();
}

function snapshot(ws: string) {
  const out: Record<string, string> = {};
  for (const f of vfs.walkFiles(ws)) out[relative(ws, f)] = vfs.read(f) ?? "";
  return out;
}

const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16).padStart(8, "0");
};

export const isRepo = (ws: string) => !!load(ws);
export const branchOf = (ws: string) => load(ws)?.branch ?? null;
export const logOf = (ws: string) => load(ws)?.log ?? [];

export function initRepo(ws: string) {
  const head = snapshot(ws);
  const time = Date.now();
  save(ws, {
    branch: "main",
    head,
    log: [{ id: hash("init" + time), msg: "Initial commit", time, changed: Object.keys(head).length }],
  });
}

export function status(ws: string): Change[] {
  const d = load(ws);
  if (!d) return [];
  const now = snapshot(ws);
  const out: Change[] = [];
  for (const [rel, c] of Object.entries(now)) {
    if (!(rel in d.head)) out.push({ rel, status: "U" });
    else if (d.head[rel] !== c) out.push({ rel, status: "M" });
  }
  for (const rel of Object.keys(d.head)) if (!(rel in now)) out.push({ rel, status: "D" });
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

export function headContent(ws: string, rel: string): string | null {
  return load(ws)?.head[rel] ?? null;
}

export function commit(ws: string, msg: string): number {
  const d = load(ws);
  if (!d) throw new Error("Bukan repository");
  const changes = status(ws);
  if (!changes.length) throw new Error("Tidak ada perubahan untuk di-commit");
  const time = Date.now();
  save(ws, {
    ...d,
    head: snapshot(ws),
    log: [{ id: hash(msg + time), msg, time, changed: changes.length }, ...d.log].slice(0, 100),
  });
  return changes.length;
}

export function discard(ws: string, rel: string) {
  const d = load(ws);
  if (!d) return;
  const full = ws === "/" ? "/" + rel : `${ws}/${rel}`;
  if (rel in d.head) vfs.write(full, d.head[rel]);
  else vfs.remove(full);
  emit();
}

export function refreshGit() {
  emit();
}

// ---------- diff baris ----------
export interface DiffLine {
  t: " " | "+" | "-";
  text: string;
  a?: number;
  b?: number;
}

export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length - 1;
  let eb = b.length - 1;
  while (ea >= s && eb >= s && a[ea] === b[eb]) {
    ea--;
    eb--;
  }
  const out: DiffLine[] = [];
  for (let i = 0; i < s; i++) out.push({ t: " ", text: a[i], a: i + 1, b: i + 1 });
  const n = ea - s + 1;
  const m = eb - s + 1;
  if (n * m > 4_000_000) {
    for (let i = s; i <= ea; i++) out.push({ t: "-", text: a[i], a: i + 1 });
    for (let j = s; j <= eb; j++) out.push({ t: "+", text: b[j], b: j + 1 });
  } else if (n > 0 || m > 0) {
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * w + j] = a[s + i] === b[s + j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[s + i] === b[s + j]) {
        out.push({ t: " ", text: a[s + i], a: s + i + 1, b: s + j + 1 });
        i++;
        j++;
      } else if (i < n && (j >= m || dp[(i + 1) * w + j] >= dp[i * w + j + 1])) {
        out.push({ t: "-", text: a[s + i], a: s + i + 1 });
        i++;
      } else {
        out.push({ t: "+", text: b[s + j], b: s + j + 1 });
        j++;
      }
    }
  }
  for (let i = ea + 1; i < a.length; i++) out.push({ t: " ", text: a[i], a: i + 1, b: eb + 2 + (i - ea - 1) });
  return out;
}
