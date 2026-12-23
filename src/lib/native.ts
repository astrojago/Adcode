// Jembatan ke backend Rust (Tauri v2). Tanpa dependensi @tauri-apps/api: cukup memakai
// window.__TAURI_INTERNALS__.invoke. Di browser biasa semua fungsi ini no-op.
import { vfs } from "./vfs";
import { basename, isInside, normalize } from "./path";
import { setState, toast, log } from "./store";

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const tauri = (): { invoke: Invoke } | null => {
  const w = window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } };
  return w.__TAURI_INTERNALS__ ?? null;
};

export const isNative = () => !!tauri();
export const invoke = <T>(cmd: string, args?: Record<string, unknown>) => {
  const t = tauri();
  if (!t) return Promise.reject(new Error("Bukan lingkungan Tauri"));
  return t.invoke(cmd, args) as Promise<T>;
};

interface Mount {
  virt: string; // path di VFS, mis. /native/proyek
  real: string; // path asli di disk
}
const mounts: Mount[] = [];

export const mountOf = (virt: string) => mounts.find((m) => isInside(m.virt, virt));
export const toReal = (virt: string) => {
  const m = mountOf(virt);
  return m ? m.real + normalize(virt).slice(m.virt.length) : null;
};

const swallow = (p: Promise<unknown>) => p.catch((e) => toast(String(e), "err"));

export function installNativeHooks() {
  if (!isNative()) return;
  setState({ nativeMode: true });
  vfs.native = {
    isMounted: (p) => !!mountOf(p),
    write: (p, c) => void swallow(invoke("write_file", { path: toReal(p), content: c })),
    mkdir: (p) => void swallow(invoke("create_dir", { path: toReal(p) })),
    remove: (p) => void swallow(invoke("delete_entry", { path: toReal(p) })),
    rename: (a, b) => void swallow(invoke("rename_entry", { oldPath: toReal(a), newPath: toReal(b) })),
  };
}

export async function defaultNativeRoot(): Promise<string> {
  try {
    const st = await invoke<{ primary_root: string }>("check_storage_status");
    return st.primary_root;
  } catch {
    return "/";
  }
}

interface FileEntry {
  name: string;
  path: string;
  rel_path: string;
  is_dir: boolean;
}

/** Muat folder nyata ke VFS (hanya file teks ≤ 1.5 MB), lalu tandai sebagai ter-mount. */
export async function mountNativeFolder(real: string): Promise<string> {
  real = real.replace(/\/+$/, "") || "/";
  const virt = "/native/" + basename(real);
  const old = mounts.findIndex((m) => m.virt === virt);
  if (old >= 0) mounts.splice(old, 1);
  const entries = await invoke<FileEntry[]>("list_files", { root: real });
  const saved = vfs.native;
  vfs.native = null; // hydrate tanpa menulis balik ke disk
  try {
    if (!vfs.exists(virt)) vfs.mkdir(virt);
    for (const e of entries.filter((x) => x.is_dir)) if (!vfs.isDir(`${virt}/${e.rel_path}`)) vfs.mkdir(`${virt}/${e.rel_path}`);
    const seen = new Set<string>();
    let skipped = 0;
    await Promise.all(
      entries
        .filter((x) => !x.is_dir)
        .map(async (e) => {
          const vp = normalize(`${virt}/${e.rel_path}`);
          seen.add(vp);
          try {
            const content = await invoke<string>("read_file", { path: e.path });
            if (vfs.read(vp) !== content) vfs.write(vp, content); // memicu reload tab yang bersih
          } catch {
            skipped++; // biner / tidak terbaca
          }
        }),
    );
    for (const f of vfs.walkFiles(virt)) if (!seen.has(f) && vfs.exists(f)) vfs.remove(f);
    if (skipped) log(`${skipped} file biner dilewati saat membuka ${real}`, "dim");
  } finally {
    vfs.native = saved;
  }
  mounts.push({ virt, real });
  return virt;
}

export interface RegexHit {
  rel_path: string;
  path: string;
  line: number;
  col: number;
  len: number;
  preview: string;
}

export async function nativeSearch(real: string, query: string, opts: { caseSensitive: boolean; wholeWord: boolean; regex: boolean }) {
  return invoke<RegexHit[]>("search_regex", {
    root: real,
    query,
    caseSensitive: opts.caseSensitive,
    wholeWord: opts.wholeWord,
    useRegex: opts.regex,
    maxResults: 500,
  });
}

export interface ShellResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  cwd: string;
  timed_out: boolean;
  cancelled: boolean;
}
export const nativeShell = (cmd: string, cwd: string) => invoke<ShellResult>("run_local_shell", { cmd, cwd });
export const nativeStop = () => invoke<void>("stop_shell_command");
