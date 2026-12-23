// Terminal virtual: mini-shell POSIX-ish di atas VFS. Di Tauri, perintah tak dikenal diteruskan ke shell asli (Rust).
import { useSyncExternalStore } from "react";
import { vfs } from "./vfs";
import { basename, dirname, join, relative, resolve } from "./path";
import { getState } from "./store";
import { openFile } from "./actions";
import { runJs, type RunHandle } from "./runner";
import * as git from "./git";
import { isNative, mountOf, toReal, nativeShell, nativeStop, mountNativeFolder } from "./native";

export type Seg = [text: string, cls?: string];
export interface TermLine {
  segs: Seg[];
}

export const term = {
  lines: [{ segs: [["AdCode Terminal — ketik `help` untuk daftar perintah.", "dim"]] }] as TermLine[],
  cwd: "/",
  history: [] as string[],
  busy: false,
  version: 0,
};
try {
  term.history = JSON.parse(localStorage.getItem("adcode.term.hist") || "[]").slice(-100);
} catch {
  /* ignore */
}
const subs = new Set<() => void>();
const emit = () => {
  term.version++;
  subs.forEach((f) => f());
};
export const useTerm = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => term.version,
  );

export function print(text: string, cls?: string) {
  for (const l of text.split("\n")) term.lines.push({ segs: [[l, cls]] });
  if (term.lines.length > 1500) term.lines.splice(0, term.lines.length - 1500);
  emit();
}
function printSegs(segs: Seg[]) {
  term.lines.push({ segs });
  emit();
}
export function clearTerm() {
  term.lines = [];
  emit();
}
export function initCwd() {
  const ws = getState().workspace;
  if (ws && vfs.isDir(ws)) term.cwd = ws;
  else if (!vfs.isDir(term.cwd)) term.cwd = "/";
}
export const promptLabel = () => {
  const ws = getState().workspace;
  const rel = ws && term.cwd.startsWith(ws) ? basename(ws) + (relative(ws, term.cwd) ? "/" + relative(ws, term.cwd) : "") : term.cwd;
  return rel || "/";
};

// ---------- tokenizer ----------
interface Tok {
  v: string;
  op?: boolean;
  quoted?: boolean;
}
function tokenize(line: string): Tok[] {
  const out: Tok[] = [];
  let cur = "";
  let has = false;
  let quoted = false;
  let q: string | null = null;
  const push = () => {
    if (has) out.push({ v: cur, quoted });
    cur = "";
    has = false;
    quoted = false;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"' && i + 1 < line.length) cur += line[++i];
      else cur += c;
    } else if (c === "'" || c === '"') {
      q = c;
      has = true;
      quoted = true;
    } else if (/\s/.test(c)) push();
    else if (c === "|" || c === ";" || c === ">" || c === "&") {
      push();
      let op = c;
      if ((c === ">" && line[i + 1] === ">") || (c === "&" && line[i + 1] === "&") || (c === "|" && line[i + 1] === "|")) op += line[++i];
      out.push({ v: op, op: true });
    } else if (c === "\\" && i + 1 < line.length) {
      cur += line[++i];
      has = true;
    } else {
      cur += c;
      has = true;
    }
  }
  if (q) throw new Error("tanda kutip tidak ditutup");
  push();
  return out;
}

function expand(t: Tok, cwd: string): string[] {
  let v = t.v;
  if (!t.quoted) {
    v = v.replace(/^~(?=\/|$)/, getState().workspace ?? "/").replace(/\$(\w+)/g, (_, k) => ({ PWD: cwd, HOME: getState().workspace ?? "/", USER: "adcode" } as Record<string, string>)[k] ?? "");
    if (/[*?]/.test(v)) {
      const dir = v.includes("/") ? resolve(cwd, dirname(v)) : cwd;
      const pat = new RegExp("^" + basename(v).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
      const hits = vfs.list(dir).filter((e) => pat.test(e.name)).map((e) => (v.includes("/") ? join(dirname(v), e.name).replace(/^\//, v.startsWith("/") ? "/" : "") : e.name));
      if (hits.length) return hits;
    }
  }
  return [v];
}

// ---------- command impls ----------
interface Res {
  out?: string;
  err?: string;
  code?: number;
  color?: boolean;
}
type Cmd = (args: string[], stdin: string | null) => Res | Promise<Res>;

function flags(args: string[]) {
  const f = new Set<string>();
  const rest: string[] = [];
  const opts: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^-(?:n|m|name)$/.test(a) && args[i + 1] !== undefined) opts[a.slice(1)] = args[++i];
    else if (a.startsWith("-") && a.length > 1 && !/^-\d/.test(a)) for (const ch of a.slice(a.startsWith("--") ? 2 : 1)) f.add(ch);
    else rest.push(a);
  }
  return { f, rest, opts };
}

const P = (p: string) => resolve(term.cwd, p);
const needFile = (p: string) => {
  if (!vfs.exists(p)) throw new Error(`${p}: No such file or directory`);
  if (vfs.isDir(p)) throw new Error(`${p}: Is a directory`);
  return vfs.read(p) ?? "";
};

const HELP = `Perintah tersedia:
  ls [-la] [path]     cd [path]        pwd           tree [path]
  cat <file...>       echo <teks>      touch / mkdir [-p] / rm [-rf] / mv / cp [-r]
  grep [-rinE] pola [path...]          find [path] [-name pola]
  head|tail [-n N]    wc [-lwc]        sort / uniq / date / whoami / history / clear
  code <file>         buka file di editor          node <file.js>  jalankan JS (sandbox)
  git init|status|log|commit -m "pesan"             reload  sinkronkan folder native
Fitur: pipe (|), redirect (> >>), && dan ;, glob (* ?), Tab untuk melengkapi, Ctrl+C hentikan.
${isNative() ? "Mode native: perintah lain (python, cargo, npm, ...) dijalankan oleh shell asli lewat Rust." : "Python/Cargo/dll butuh runtime native (build Tauri)."}`;

const cmds: Record<string, Cmd> = {
  help: () => ({ out: HELP }),
  pwd: () => ({ out: term.cwd }),
  whoami: () => ({ out: "adcode" }),
  date: () => ({ out: new Date().toString() }),
  echo: (a) => ({ out: a.join(" ") }),
  history: () => ({ out: term.history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`).join("\n") }),
  clear: () => {
    clearTerm();
    return {};
  },
  cd: (a) => {
    const t = a[0] ? P(a[0]) : (getState().workspace ?? "/");
    if (!vfs.exists(t)) return { err: `cd: ${a[0]}: No such file or directory`, code: 1 };
    if (!vfs.isDir(t)) return { err: `cd: ${a[0]}: Not a directory`, code: 1 };
    term.cwd = t;
    return {};
  },
  ls: (a) => {
    const { f, rest } = flags(a);
    const targets = rest.length ? rest : ["."];
    const lines: string[] = [];
    for (const t of targets) {
      const p = P(t);
      if (!vfs.exists(p)) return { err: `ls: cannot access '${t}': No such file or directory`, code: 2 };
      const list = vfs.isDir(p) ? vfs.list(p) : [{ name: basename(p), path: p, isDir: false }];
      const vis = list.filter((e) => f.has("a") || !e.name.startsWith("."));
      if (targets.length > 1) lines.push(`${t}:`);
      if (f.has("l"))
        for (const e of vis) lines.push(`${e.isDir ? "d" : "-"}rw-r--r--  ${String(e.isDir ? vfs.list(e.path).length : vfs.size(e.path)).padStart(7)}  ${e.name}${e.isDir ? "/" : ""}`);
      else lines.push(vis.map((e) => e.name + (e.isDir ? "/" : "")).join("  "));
    }
    return { out: lines.join("\n"), color: true };
  },
  cat: (a, stdin) => {
    if (!a.length) return { out: stdin ?? "" };
    try {
      return { out: a.map((f) => needFile(P(f))).join("").replace(/\n$/, "") };
    } catch (e) {
      return { err: "cat: " + (e as Error).message, code: 1 };
    }
  },
  touch: (a) => {
    for (const f of a) if (!vfs.exists(P(f))) vfs.write(P(f), "");
    return {};
  },
  mkdir: (a) => {
    const { rest } = flags(a);
    try {
      rest.forEach((d) => vfs.mkdir(P(d)));
      return {};
    } catch (e) {
      return { err: "mkdir: " + (e as Error).message, code: 1 };
    }
  },
  rm: (a) => {
    const { f, rest } = flags(a);
    for (const t of rest) {
      const p = P(t);
      if (!vfs.exists(p)) {
        if (f.has("f")) continue;
        return { err: `rm: cannot remove '${t}': No such file or directory`, code: 1 };
      }
      if (vfs.isDir(p) && !f.has("r") && !f.has("R")) return { err: `rm: cannot remove '${t}': Is a directory (pakai -r)`, code: 1 };
      vfs.remove(p);
    }
    if (!vfs.isDir(term.cwd)) term.cwd = getState().workspace && vfs.isDir(getState().workspace!) ? getState().workspace! : "/";
    return {};
  },
  mv: (a) => {
    if (a.length < 2) return { err: "mv: operand kurang", code: 1 };
    const dst = P(a[a.length - 1]);
    try {
      for (const s of a.slice(0, -1)) vfs.rename(P(s), vfs.isDir(dst) ? join(dst, basename(s)) : dst);
      return {};
    } catch (e) {
      return { err: "mv: " + (e as Error).message, code: 1 };
    }
  },
  cp: (a) => {
    const { f, rest } = flags(a);
    if (rest.length < 2) return { err: "cp: operand kurang", code: 1 };
    const dst = P(rest[rest.length - 1]);
    try {
      for (const s of rest.slice(0, -1)) {
        if (vfs.isDir(P(s)) && !f.has("r") && !f.has("R")) return { err: `cp: -r diperlukan untuk folder '${s}'`, code: 1 };
        vfs.copy(P(s), vfs.isDir(dst) ? join(dst, basename(s)) : dst);
      }
      return {};
    } catch (e) {
      return { err: "cp: " + (e as Error).message, code: 1 };
    }
  },
  tree: (a) => {
    const root = P(a[0] ?? ".");
    if (!vfs.isDir(root)) return { err: `tree: ${a[0]}: bukan folder`, code: 1 };
    const out = [root === "/" ? "/" : basename(root)];
    let dirs = 0;
    let files = 0;
    const walk = (dir: string, pre: string, depth: number) => {
      if (depth > 6) return;
      const list = vfs.list(dir);
      list.forEach((e, i) => {
        const last = i === list.length - 1;
        out.push(pre + (last ? "└── " : "├── ") + e.name + (e.isDir ? "/" : ""));
        if (e.isDir) {
          dirs++;
          walk(e.path, pre + (last ? "    " : "│   "), depth + 1);
        } else files++;
      });
    };
    walk(root, "", 0);
    out.push("", `${dirs} folder, ${files} file`);
    return { out: out.join("\n") };
  },
  grep: (a, stdin) => {
    const { f, rest } = flags(a);
    if (!rest.length) return { err: "grep: pola diperlukan", code: 2 };
    let re: RegExp;
    try {
      const src = f.has("E") ? rest[0] : rest[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      re = new RegExp(src, f.has("i") ? "i" : "");
    } catch {
      return { err: "grep: pola regex tidak valid", code: 2 };
    }
    const lines: string[] = [];
    const scan = (label: string | null, text: string) => {
      text.split("\n").forEach((l, i) => {
        if (re.test(l)) lines.push(`${label ? label + ":" : ""}${f.has("n") ? i + 1 + ":" : ""}${l}`);
      });
    };
    if (rest.length === 1) {
      if (stdin === null) return { err: "grep: tidak ada input", code: 2 };
      scan(null, stdin);
    } else {
      const files: string[] = [];
      for (const t of rest.slice(1)) {
        const p = P(t);
        if (vfs.isDir(p)) {
          if (f.has("r") || f.has("R")) files.push(...vfs.walkFiles(p));
          else return { err: `grep: ${t}: Is a directory (pakai -r)`, code: 2 };
        } else files.push(p);
      }
      for (const p of files) if (vfs.isFile(p)) scan(files.length > 1 || f.has("r") ? relative(term.cwd, p) : null, vfs.read(p)!);
    }
    return { out: lines.join("\n"), code: lines.length ? 0 : 1 };
  },
  find: (a) => {
    const { rest, opts } = flags(a);
    const root = P(rest[0] ?? ".");
    if (!vfs.exists(root)) return { err: `find: '${rest[0]}': No such file or directory`, code: 1 };
    const pat = opts.name ? new RegExp("^" + opts.name.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$") : null;
    const all = [root, ...vfs.walkDirs(root), ...vfs.walkFiles(root)].sort();
    return { out: all.filter((p) => !pat || pat.test(basename(p))).map((p) => relative(term.cwd, p) || ".").join("\n") };
  },
  head: (a, stdin) => sliceLines(a, stdin, true),
  tail: (a, stdin) => sliceLines(a, stdin, false),
  wc: (a, stdin) => {
    const { f, rest } = flags(a);
    const text = rest.length ? (vfs.read(P(rest[0])) ?? "") : (stdin ?? "");
    const l = text ? text.split("\n").length - (text.endsWith("\n") ? 1 : 0) : 0;
    const w = text.trim() ? text.trim().split(/\s+/).length : 0;
    const parts = f.size ? [f.has("l") && l, f.has("w") && w, f.has("c") && text.length].filter((x) => x !== false) : [l, w, text.length];
    return { out: parts.join(" ") + (rest[0] ? " " + rest[0] : "") };
  },
  sort: (a, stdin) => {
    const { f, rest } = flags(a);
    const t = rest.length ? (vfs.read(P(rest[0])) ?? "") : (stdin ?? "");
    const l = t.split("\n").filter(Boolean).sort((x, y) => x.localeCompare(y, undefined, { numeric: f.has("n") }));
    return { out: (f.has("r") ? l.reverse() : l).join("\n") };
  },
  uniq: (_a, stdin) => ({ out: (stdin ?? "").split("\n").filter((l, i, arr) => i === 0 || l !== arr[i - 1]).join("\n") }),
  code: (a) => {
    if (!a[0]) return { err: "code: file diperlukan", code: 1 };
    const p = P(a[0]);
    if (!vfs.exists(p)) vfs.write(p, "");
    if (vfs.isDir(p)) return { err: "code: itu folder", code: 1 };
    openFile(p);
    return {};
  },
  git: (a) => {
    const ws = getState().workspace;
    if (!ws) return { err: "git: buka project terlebih dahulu", code: 128 };
    const [sub, ...rest] = a;
    if (sub === "init") {
      if (git.isRepo(ws)) return { out: "Repository sudah ada." };
      git.initRepo(ws);
      return { out: `Initialized empty repository in ${ws}` };
    }
    if (!git.isRepo(ws)) return { err: "fatal: not a git repository (jalankan `git init`)", code: 128 };
    if (sub === "status") {
      const ch = git.status(ws);
      return { out: `On branch ${git.branchOf(ws)}\n` + (ch.length ? ch.map((c) => `  ${c.status === "U" ? "new file:" : c.status === "D" ? "deleted:  " : "modified: "} ${c.rel}`).join("\n") : "nothing to commit, working tree clean") };
    }
    if (sub === "log") return { out: git.logOf(ws).map((c) => `${c.id}  ${new Date(c.time).toLocaleString()}  ${c.msg}`).join("\n") };
    if (sub === "commit" || sub === "add") {
      if (sub === "add") return { out: "(AdCode meng-commit semua perubahan; `git add` tidak diperlukan)" };
      const i = rest.indexOf("-m");
      const msg = i >= 0 ? rest[i + 1] : "";
      if (!msg) return { err: 'git commit: gunakan -m "pesan"', code: 1 };
      try {
        return { out: `[${git.branchOf(ws)}] ${msg}\n ${git.commit(ws, msg)} file berubah` };
      } catch (e) {
        return { err: (e as Error).message, code: 1 };
      }
    }
    return { err: `git: subperintah '${sub ?? ""}' belum didukung (init, status, log, commit)`, code: 1 };
  },
};

function sliceLines(a: string[], stdin: string | null, head: boolean): Res {
  const { rest, opts } = flags(a);
  const n = Number(opts.n ?? 10);
  const text = rest.length ? (vfs.read(P(rest[0])) ?? "") : (stdin ?? "");
  const l = text.split("\n");
  return { out: (head ? l.slice(0, n) : l.slice(-n - (text.endsWith("\n") ? 1 : 0))).join("\n") };
}

// ---------- eksekusi ----------
let runHandle: RunHandle | null = null;

async function runNodeCmd(args: string[]): Promise<Res> {
  if (!args[0]) return { err: "node: file diperlukan (REPL belum didukung)", code: 1 };
  const p = P(args[0]);
  let code: string;
  try {
    code = needFile(p);
  } catch (e) {
    return { err: "node: " + (e as Error).message, code: 1 };
  }
  runHandle = runJs(code, basename(p), (t, c) => print(t, c === "err" || c === "warn" || c === "dim" ? c : undefined));
  const c = await runHandle.done;
  runHandle = null;
  return { code: c };
}

async function runStage(argv: string[], stdin: string | null): Promise<Res> {
  const [name, ...args] = argv;
  if (!name) return {};
  if (name === "node" || name === "run") return runNodeCmd(args);
  if (name === "reload") {
    const m = mountOf(term.cwd);
    if (!m) return { err: "reload: bukan folder native", code: 1 };
    await mountNativeFolder(toReal(m.virt)!);
    return { out: "Folder native disinkronkan." };
  }
  if (name === "exit") return { out: "(terminal tidak bisa ditutup; gunakan Ctrl+` untuk menyembunyikan panel)" };
  const fn = cmds[name];
  if (fn) {
    try {
      return await fn(args, stdin);
    } catch (e) {
      return { err: `${name}: ${(e as Error).message}`, code: 1 };
    }
  }
  return { err: `${name}: command not found`, code: 127 };
}

async function runPipeline(tokens: Tok[]): Promise<Res> {
  // pisahkan | dan redirect
  const stages: Tok[][] = [[]];
  for (const t of tokens) t.op && t.v === "|" ? stages.push([]) : stages[stages.length - 1].push(t);
  let data: string | null = null;
  let last: Res = {};
  for (let si = 0; si < stages.length; si++) {
    let toks = stages[si];
    let redirect: { file: string; append: boolean } | null = null;
    const ri = toks.findIndex((t) => t.op && (t.v === ">" || t.v === ">>"));
    if (ri >= 0) {
      const target = toks[ri + 1];
      if (!target) return { err: "syntax error: redirect tanpa target", code: 2 };
      redirect = { file: P(target.v), append: toks[ri].v === ">>" };
      toks = toks.slice(0, ri);
    }
    const argv = toks.flatMap((t) => expand(t, term.cwd));
    last = await runStage(argv, data);
    if (last.err) print(last.err, "err");
    data = last.out ?? "";
    if (redirect) {
      try {
        const prev = redirect.append ? (vfs.read(redirect.file) ?? "") : "";
        vfs.write(redirect.file, prev + data + (data && !data.endsWith("\n") ? "\n" : ""));
      } catch (e) {
        return { err: (e as Error).message, code: 1 };
      }
      data = "";
    }
    if (last.code && si < stages.length - 1 && !last.out) break;
  }
  if (data && last.out !== undefined) {
    // Pewarnaan sederhana untuk ls
    for (const l of data.split("\n")) printSegs(last.color ? colorize(l) : [[l]]);
  }
  return { code: last.code ?? 0 };
}

function colorize(l: string): Seg[] {
  if (/^(\d+ folder, \d+ file)$/.test(l)) return [[l, "dim"]];
  if (/\S\/(\s|$)/.test(l) && !l.includes("│") && !l.includes("└") && !l.includes("├") && !l.includes(":"))
    return l.split(/(\S+\/)(?=\s|$)/).filter(Boolean).map((p): Seg => (p.endsWith("/") && !/\s/.test(p) ? [p, "dir"] : [p]));
  return [[l]];
}

export async function execute(line: string) {
  line = line.trim();
  if (!line) return;
  if (term.history[term.history.length - 1] !== line) term.history.push(line);
  term.history = term.history.slice(-100);
  localStorage.setItem("adcode.term.hist", JSON.stringify(term.history));
  printSegs([[`${promptLabel()} $ `, "prompt"], [line]]);

  const native = isNative() && mountOf(term.cwd);
  const first = line.split(/\s+/)[0];
  const builtinOnly = ["clear", "help", "code", "reload", "history", "exit"].includes(first);
  term.busy = true;
  emit();
  try {
    if (native && !builtinOnly) {
      const real = toReal(term.cwd)!;
      const r = await nativeShell(line, real);
      r.stdout.replace(/\n$/, "").split("\n").forEach((l) => l && print(l));
      r.stderr.replace(/\n$/, "").split("\n").forEach((l) => l && print(l, "err"));
      if (r.cwd) {
        const m = mountOf(term.cwd)!;
        if (r.cwd.startsWith(m.real)) term.cwd = m.virt + r.cwd.slice(m.real.length);
      }
      if (r.timed_out) print("[timeout]", "warn");
      print("(file berubah di disk? ketik `reload` untuk sinkronisasi)", "dim");
    } else {
      const tokens = tokenize(line);
      // pecah per && / ;
      const groups: { toks: Tok[]; sep: string }[] = [];
      let cur: Tok[] = [];
      for (const t of tokens) {
        if (t.op && (t.v === "&&" || t.v === ";")) {
          groups.push({ toks: cur, sep: t.v });
          cur = [];
        } else cur.push(t);
      }
      groups.push({ toks: cur, sep: "" });
      for (const g of groups) {
        const r = await runPipeline(g.toks);
        if (r.err) print(r.err, "err");
        if (g.sep === "&&" && r.code) break;
      }
    }
  } catch (e) {
    print(String((e as Error).message ?? e), "err");
  }
  term.busy = false;
  emit();
}

export function interrupt() {
  if (runHandle) runHandle.stop();
  else if (isNative()) nativeStop().catch(() => undefined);
}

// ---------- Tab completion ----------
export function complete(line: string): { line: string; options: string[] } {
  const m = /(\S*)$/.exec(line)!;
  const word = m[1];
  const head = line.slice(0, line.length - word.length);
  const isCmd = !head.trim() || /[|;&]\s*$/.test(head);
  let cands: string[];
  if (isCmd && !word.includes("/")) cands = [...Object.keys(cmds), "node", "run", "reload"].filter((c) => c.startsWith(word));
  else {
    const slash = word.lastIndexOf("/");
    const dirPart = slash >= 0 ? word.slice(0, slash + 1) : "";
    const dir = resolve(term.cwd, dirPart || ".");
    const prefix = word.slice(slash + 1);
    cands = vfs.isDir(dir) ? vfs.list(dir).filter((e) => e.name.startsWith(prefix)).map((e) => dirPart + e.name + (e.isDir ? "/" : "")) : [];
  }
  cands.sort();
  if (!cands.length) return { line, options: [] };
  let common = cands[0];
  for (const c of cands) while (!c.startsWith(common)) common = common.slice(0, -1);
  return { line: head + (cands.length === 1 && !common.endsWith("/") ? common + " " : common), options: cands.length > 1 ? cands : [] };
}
