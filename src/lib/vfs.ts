// Virtual File System berbasis memori + persist ke localStorage.
// Pada build Tauri, hook `native` meneruskan perubahan ke backend Rust.
import { useSyncExternalStore } from "react";
import { basename, dirname, isInside, normalize } from "./path";

export type VfsEvent =
  | { type: "write"; path: string }
  | { type: "remove"; path: string }
  | { type: "rename"; path: string; to: string }
  | { type: "mkdir"; path: string };

export interface NativeHooks {
  isMounted(path: string): boolean;
  write(path: string, content: string): void;
  mkdir(path: string): void;
  remove(path: string): void;
  rename(from: string, to: string): void;
}

export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
}

const KEY = "adcode.vfs.v2";

class VFS {
  files = new Map<string, string>();
  dirs = new Set<string>(["/"]);
  version = 0;
  native: NativeHooks | null = null;
  persistError = false;
  locked = false;
  private subs = new Set<() => void>();
  private evSubs = new Set<(e: VfsEvent) => void>();
  private timer: number | undefined;
  private entriesCache = new Map<string, Entry[]>();
  private cacheVersion = -1;

  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  };
  getVersion = () => this.version;
  onEvent(fn: (e: VfsEvent) => void) {
    this.evSubs.add(fn);
    return () => this.evSubs.delete(fn);
  }

  private bump(e?: VfsEvent, persist = true) {
    this.version++;
    if (e) this.evSubs.forEach((f) => f(e));
    this.subs.forEach((f) => f());
    if (persist) this.schedulePersist();
  }

  // ---------- query ----------
  exists(p: string) {
    p = normalize(p);
    return this.files.has(p) || this.dirs.has(p);
  }
  isDir(p: string) {
    return this.dirs.has(normalize(p));
  }
  isFile(p: string) {
    return this.files.has(normalize(p));
  }
  read(p: string): string | undefined {
    return this.files.get(normalize(p));
  }
  size(p: string) {
    return this.files.get(normalize(p))?.length ?? 0;
  }

  list(dir: string): Entry[] {
    dir = normalize(dir);
    if (this.cacheVersion !== this.version) {
      this.entriesCache.clear();
      this.cacheVersion = this.version;
    }
    const hit = this.entriesCache.get(dir);
    if (hit) return hit;
    const out: Entry[] = [];
    const prefix = dir === "/" ? "/" : dir + "/";
    for (const d of this.dirs) {
      if (d !== dir && d.startsWith(prefix) && !d.slice(prefix.length).includes("/"))
        out.push({ name: d.slice(prefix.length), path: d, isDir: true });
    }
    for (const f of this.files.keys()) {
      if (f.startsWith(prefix) && !f.slice(prefix.length).includes("/"))
        out.push({ name: f.slice(prefix.length), path: f, isDir: false });
    }
    out.sort((a, b) =>
      a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
    );
    this.entriesCache.set(dir, out);
    return out;
  }

  /** Semua file di bawah root (path absolut), terurut. */
  walkFiles(root: string): string[] {
    root = normalize(root);
    const out: string[] = [];
    for (const f of this.files.keys()) if (isInside(root, f)) out.push(f);
    return out.sort();
  }
  walkDirs(root: string): string[] {
    root = normalize(root);
    const out: string[] = [];
    for (const d of this.dirs) if (d !== root && isInside(root, d)) out.push(d);
    return out.sort();
  }

  // ---------- mutate ----------
  mkdir(p: string) {
    p = normalize(p);
    if (this.files.has(p)) throw new Error(`'${p}' sudah ada sebagai file`);
    let cur = "";
    for (const seg of p.split("/").filter(Boolean)) {
      cur += "/" + seg;
      if (this.files.has(cur)) throw new Error(`'${cur}' adalah file`);
      this.dirs.add(cur);
    }
    this.native?.isMounted(p) && this.native.mkdir(p);
    this.bump({ type: "mkdir", path: p });
  }

  write(p: string, content: string) {
    p = normalize(p);
    if (this.dirs.has(p)) throw new Error(`'${p}' adalah folder`);
    const parent = dirname(p);
    if (!this.dirs.has(parent)) this.mkdir(parent);
    this.files.set(p, content);
    this.native?.isMounted(p) && this.native.write(p, content);
    this.bump({ type: "write", path: p });
  }

  /** Tulis tanpa memicu event (dipakai saat hydrate dari native). */
  writeSilent(p: string, content: string) {
    p = normalize(p);
    let cur = "";
    for (const seg of dirname(p).split("/").filter(Boolean)) {
      cur += "/" + seg;
      this.dirs.add(cur);
    }
    this.files.set(p, content);
  }
  touchSilent() {
    this.bump(undefined, false);
  }

  remove(p: string) {
    p = normalize(p);
    if (p === "/") throw new Error("Tidak bisa menghapus root");
    if (!this.exists(p)) throw new Error(`'${p}' tidak ditemukan`);
    for (const f of [...this.files.keys()]) if (isInside(p, f)) this.files.delete(f);
    for (const d of [...this.dirs]) if (isInside(p, d)) this.dirs.delete(d);
    this.native?.isMounted(p) && this.native.remove(p);
    this.bump({ type: "remove", path: p });
  }

  rename(from: string, to: string) {
    from = normalize(from);
    to = normalize(to);
    if (from === to) return;
    if (!this.exists(from)) throw new Error(`'${from}' tidak ditemukan`);
    if (this.exists(to)) throw new Error(`'${basename(to)}' sudah ada`);
    if (isInside(from, to)) throw new Error("Tidak bisa memindahkan folder ke dalam dirinya sendiri");
    if (!this.dirs.has(dirname(to))) this.mkdir(dirname(to));
    const moveKey = (k: string) => to + k.slice(from.length);
    for (const [f, c] of [...this.files]) {
      if (isInside(from, f)) {
        this.files.delete(f);
        this.files.set(moveKey(f), c);
      }
    }
    for (const d of [...this.dirs]) {
      if (isInside(from, d)) {
        this.dirs.delete(d);
        this.dirs.add(moveKey(d));
      }
    }
    this.native?.isMounted(from) && this.native.rename(from, to);
    this.bump({ type: "rename", path: from, to });
  }

  copy(from: string, to: string) {
    from = normalize(from);
    to = normalize(to);
    if (!this.exists(from)) throw new Error(`'${from}' tidak ditemukan`);
    if (this.exists(to)) throw new Error(`'${basename(to)}' sudah ada`);
    if (isInside(from, to)) throw new Error("Tidak bisa menyalin folder ke dalam dirinya sendiri");
    if (this.files.has(from)) {
      this.write(to, this.files.get(from)!);
      return;
    }
    this.mkdir(to);
    for (const d of this.walkDirs(from)) this.mkdir(to + d.slice(from.length));
    for (const f of this.walkFiles(from)) this.write(to + f.slice(from.length), this.files.get(f)!);
  }

  uniqueName(dir: string, name: string): string {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let n = name;
    let i = 1;
    while (this.exists(normalize(dir + "/" + n))) n = `${stem}-${i++}${ext}`;
    return n;
  }

  // ---------- persistence ----------
  private schedulePersist() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.persist(), 500);
  }
  persist() {
    if (this.locked) return;
    try {
      const nativeSkip = (p: string) => this.native?.isMounted(p);
      const files: Record<string, string> = {};
      for (const [k, v] of this.files) if (!nativeSkip(k)) files[k] = v;
      const dirs = [...this.dirs].filter((d) => !nativeSkip(d));
      localStorage.setItem(KEY, JSON.stringify({ files, dirs }));
      this.persistError = false;
    } catch {
      this.persistError = true;
    }
  }
  load(): boolean {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return false;
      const data = JSON.parse(raw) as { files: Record<string, string>; dirs: string[] };
      this.files = new Map(Object.entries(data.files));
      this.dirs = new Set(["/", ...data.dirs]);
      this.version++;
      return true;
    } catch {
      return false;
    }
  }
  usedBytes() {
    let n = 0;
    for (const v of this.files.values()) n += v.length;
    return n;
  }
}

export const vfs = new VFS();
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => vfs.persist());
}

/** Hook React: re-render setiap kali isi VFS berubah. Mengembalikan nomor versi. */
export const useVfs = () => useSyncExternalStore(vfs.subscribe, vfs.getVersion);
