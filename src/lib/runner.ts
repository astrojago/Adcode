// Menjalankan JavaScript di Web Worker terisolasi (bisa dihentikan, tidak membekukan UI).
const WORKER_SRC = String.raw`
const inspect = (v, d = 0, seen = new Set()) => {
  if (typeof v === "string") return d ? JSON.stringify(v).replace(/^"|"$/g, "'") : v;
  if (typeof v === "function") return "[Function" + (v.name ? ": " + v.name : " (anonymous)") + "]";
  if (typeof v === "bigint") return v + "n";
  if (typeof v === "symbol") return v.toString();
  if (v === null || typeof v !== "object") return String(v);
  if (v instanceof Error) return v.stack ? v.name + ": " + v.message : String(v);
  if (seen.has(v)) return "[Circular]";
  if (d > 3) return Array.isArray(v) ? "[Array]" : "[Object]";
  seen.add(v);
  let out;
  if (v instanceof Date) out = v.toISOString();
  else if (v instanceof Map) out = "Map(" + v.size + ") { " + [...v].map(([k, x]) => inspect(k, d + 1, seen) + " => " + inspect(x, d + 1, seen)).join(", ") + " }";
  else if (v instanceof Set) out = "Set(" + v.size + ") { " + [...v].map((x) => inspect(x, d + 1, seen)).join(", ") + " }";
  else if (Array.isArray(v)) {
    const items = v.slice(0, 100).map((x) => inspect(x, d + 1, seen));
    out = items.length ? "[ " + items.join(", ") + (v.length > 100 ? ", ... " + (v.length - 100) + " more" : "") + " ]" : "[]";
  } else {
    const keys = Object.keys(v);
    out = keys.length ? "{ " + keys.map((k) => k + ": " + inspect(v[k], d + 1, seen)).join(", ") + " }" : "{}";
  }
  seen.delete(v);
  return out;
};
const fmt = (a) => a.map((x) => inspect(x)).join(" ");
const out = (cls) => (...a) => postMessage({ t: "out", cls, text: fmt(a) });
console.log = out(); console.info = out("info"); console.debug = out("dim");
console.warn = out("warn"); console.error = out("err");
console.table = (x) => out()(x);

let pending = 0, mainDone = false, finished = false;
const finish = (code) => { if (finished) return; finished = true; postMessage({ t: "done", code }); close(); };
const check = () => { if (mainDone && pending === 0) finish(0); };
const _st = setTimeout, _ct = clearTimeout, _si = setInterval, _ci = clearInterval;
const live = new Map();
self.setTimeout = (fn, ms, ...a) => { pending++; const id = _st(() => { live.delete(id); pending--; try { fn(...a); } catch (e) { fail(e); } check(); }, ms); live.set(id, 1); return id; };
self.clearTimeout = (id) => { if (live.delete(id)) pending--; _ct(id); check(); };
self.setInterval = (fn, ms, ...a) => { pending++; const id = _si(() => { try { fn(...a); } catch (e) { fail(e); } }, ms); live.set(id, 1); return id; };
self.clearInterval = (id) => { if (live.delete(id)) pending--; _ci(id); check(); };
const fail = (e) => { postMessage({ t: "out", cls: "err", text: (e && e.name ? e.name + ": " + e.message : String(e)) }); finish(1); };

self.onunhandledrejection = (e) => fail(e.reason);
self.onerror = (m) => { fail(m); return true; };

onmessage = async (e) => {
  const { code, name } = e.data;
  const process = {
    argv: ["node", name], env: {}, platform: "web", version: "v0-adcode", cwd: () => "/",
    stdout: { write: (s) => postMessage({ t: "out", text: String(s).replace(/\n$/, "") }) },
    stderr: { write: (s) => postMessage({ t: "out", cls: "err", text: String(s).replace(/\n$/, "") }) },
    exit: (c = 0) => finish(c),
    hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
    nextTick: (f, ...a) => Promise.resolve().then(() => f(...a)),
  };
  const require = (m) => { throw new Error("Modul '" + m + "' tidak tersedia di sandbox web (jalankan via terminal native)"); };
  const module = { exports: {} };
  if (/^\s*import\s.+from\s|^\s*export\s/m.test(code)) postMessage({ t: "out", cls: "warn", text: "Catatan: sintaks ES module (import/export) belum didukung di sandbox." });
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    await new AsyncFunction("process", "require", "module", "exports", code)(process, require, module, module.exports);
    mainDone = true; check();
  } catch (err) { fail(err); }
};
`;

export interface RunHandle {
  stop: () => void;
  done: Promise<number>;
}

export function runJs(
  code: string,
  name: string,
  onOut: (text: string, cls?: string) => void,
  timeoutMs = 10_000,
): RunHandle {
  const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
  const worker = new Worker(url);
  let settle: (c: number) => void;
  const done = new Promise<number>((r) => (settle = r));
  let over = false;
  const end = (code: number) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    worker.terminate();
    URL.revokeObjectURL(url);
    settle(code);
  };
  const timer = window.setTimeout(() => {
    onOut(`Dihentikan: melebihi batas waktu ${timeoutMs / 1000}s`, "err");
    end(124);
  }, timeoutMs);
  worker.onmessage = (e) => {
    const m = e.data as { t: string; text?: string; cls?: string; code?: number };
    if (m.t === "out") onOut(m.text ?? "", m.cls);
    else if (m.t === "done") end(m.code ?? 0);
  };
  worker.onerror = (e) => {
    onOut(e.message || "Worker error", "err");
    end(1);
  };
  worker.postMessage({ code, name });
  return {
    stop: () => {
      onOut("Dihentikan oleh pengguna", "warn");
      end(130);
    },
    done,
  };
}
