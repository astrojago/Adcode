import { useEffect, useMemo, useRef, useState } from "react";
import { CaseSensitive, ChevronDown, ChevronRight, Regex, WholeWord, Replace } from "lucide-react";
import { useStore, toast, getState } from "../lib/store";
import { vfs } from "../lib/vfs";
import * as A from "../lib/actions";
import { relative } from "../lib/path";
import { FileIcon } from "./FileIcon";
import { isNative, mountOf, nativeSearch } from "../lib/native";

interface Hit {
  line: number;
  col: number;
  len: number;
  text: string;
}
interface FileHits {
  path: string;
  hits: Hit[];
}

function buildRe(q: string, cs: boolean, ww: boolean, rx: boolean): RegExp | null {
  if (!q) return null;
  try {
    let src = rx ? q : q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (ww) src = `\\b(?:${src})\\b`;
    return new RegExp(src, "g" + (cs ? "" : "i"));
  } catch {
    return null;
  }
}

function matchesInclude(rel: string, include: string) {
  const pats = include.split(",").map((p) => p.trim()).filter(Boolean);
  if (!pats.length) return true;
  return pats.some((p) => {
    const re = new RegExp("^(?:.*/)?" + p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*") + "(?:/.*)?$");
    return re.test(rel);
  });
}

export function SearchView() {
  const ws = useStore((s) => s.workspace);
  const [q, setQ] = useState("");
  const [rep, setRep] = useState("");
  const [showRep, setShowRep] = useState(false);
  const [cs, setCs] = useState(false);
  const [ww, setWw] = useState(false);
  const [rx, setRx] = useState(false);
  const [inc, setInc] = useState("");
  const [results, setResults] = useState<FileHits[]>([]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const re = useMemo(() => buildRe(q, cs, ww, rx), [q, cs, ww, rx]);
  const invalid = !!q && !re;

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    if (!ws || !re) return setResults([]);
    let cancelled = false;
    const t = window.setTimeout(async () => {
      setBusy(true);
      const out: FileHits[] = [];
      let total = 0;
      const m = mountOf(ws);
      if (isNative() && m) {
        try {
          const hits = await nativeSearch(m.real, q, { caseSensitive: cs, wholeWord: ww, regex: rx });
          const by = new Map<string, FileHits>();
          for (const h of hits) {
            const path = m.virt + "/" + h.rel_path;
            if (!matchesInclude(h.rel_path, inc)) continue;
            if (!by.has(path)) by.set(path, { path, hits: [] });
            by.get(path)!.hits.push({ line: h.line, col: h.col, len: h.len, text: h.preview });
          }
          if (!cancelled) setResults([...by.values()]);
        } catch (e) {
          toast(String(e), "err");
        }
        setBusy(false);
        return;
      }
      for (const f of vfs.walkFiles(ws)) {
        const rel = relative(ws, f);
        if (!matchesInclude(rel, inc)) continue;
        const text = A.currentText(f) ?? "";
        if (text.length > 1_500_000) continue;
        const hits: Hit[] = [];
        const lines = text.split("\n");
        for (let i = 0; i < lines.length && total < 2000; i++) {
          const line = lines[i];
          re.lastIndex = 0;
          let mm: RegExpExecArray | null;
          while ((mm = re.exec(line))) {
            if (!mm[0]) {
              re.lastIndex++;
              continue;
            }
            hits.push({ line: i + 1, col: mm.index + 1, len: mm[0].length, text: line });
            total++;
            if (hits.length > 200) break;
          }
        }
        if (hits.length) out.push({ path: f, hits });
      }
      if (!cancelled) setResults(out);
      setBusy(false);
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, re, inc, q, cs, ww, rx]);

  if (!ws) return <div className="p-4 text-vs-dim">Buka project untuk mencari.</div>;
  const total = results.reduce((a, r) => a + r.hits.length, 0);

  const replaceIn = (paths: string[]) => {
    if (!re) return;
    let n = 0;
    let skipped = 0;
    const dirty = getState().dirty;
    for (const p of paths) {
      if (dirty[p]) {
        skipped++;
        continue;
      }
      const text = vfs.read(p) ?? "";
      re.lastIndex = 0;
      const next = text.replace(re, rep);
      if (next !== text) {
        vfs.write(p, next);
        n++;
      }
    }
    toast(`${n} file diubah${skipped ? `, ${skipped} dilewati (belum disimpan)` : ""}`, "ok");
  };

  const Tog = ({ on, set, title, children }: { on: boolean; set: (v: boolean) => void; title: string; children: React.ReactNode }) => (
    <button title={title} onClick={() => set(!on)} className={`rounded p-0.5 ${on ? "bg-[#0e639c66] outline outline-1 outline-[#007fd4]" : "hover:bg-vs-hover"}`}>
      {children}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-1.5 px-3 pb-2">
        <div className="flex items-start gap-1">
          <button className="mt-1.5 rounded p-0.5 hover:bg-vs-hover" title="Tampilkan Ganti" onClick={() => setShowRep(!showRep)}>
            {showRep ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="relative">
              <input ref={input} className={`vs-input !pr-[76px] ${invalid ? "!border-vs-err" : ""}`} placeholder="Cari" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="absolute top-1/2 right-1 flex -translate-y-1/2 gap-0.5">
                <Tog on={cs} set={setCs} title="Cocokkan Huruf Besar/Kecil">
                  <CaseSensitive size={15} />
                </Tog>
                <Tog on={ww} set={setWw} title="Kata Utuh">
                  <WholeWord size={15} />
                </Tog>
                <Tog on={rx} set={setRx} title="Regex">
                  <Regex size={15} />
                </Tog>
              </div>
            </div>
            {showRep && (
              <div className="flex gap-1">
                <input className="vs-input" placeholder="Ganti dengan" value={rep} onChange={(e) => setRep(e.target.value)} />
                <button title="Ganti Semua" className="rounded p-1 hover:bg-vs-hover" onClick={() => replaceIn(results.map((r) => r.path))}>
                  <Replace size={16} />
                </button>
              </div>
            )}
            <input className="vs-input" placeholder="File disertakan (mis. *.js, src)" value={inc} onChange={(e) => setInc(e.target.value)} />
          </div>
        </div>
        <div className="pl-5 text-[12px] text-vs-dim">
          {invalid ? <span className="text-vs-err">Regex tidak valid</span> : busy ? "Mencari…" : q ? (total ? `${total} hasil di ${results.length} file` : "Tidak ada hasil.") : ""}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {results.map((r) => {
          const open = !collapsed.has(r.path);
          return (
            <div key={r.path}>
              <div
                className="group flex h-[22px] cursor-pointer items-center gap-1 px-1.5 hover:bg-vs-hover"
                onClick={() => setCollapsed((c) => { const n = new Set(c); open ? n.add(r.path) : n.delete(r.path); return n; })}
              >
                {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <FileIcon path={r.path} size={14} />
                <span className="truncate">{relative(ws, r.path)}</span>
                <span className="ml-auto rounded-full bg-[#4d4d4d] px-1.5 text-[10px] leading-4 text-white">{r.hits.length}</span>
                {showRep && (
                  <button title="Ganti di file ini" className="hidden rounded p-0.5 group-hover:block hover:bg-[#ffffff1f]" onClick={(e) => (e.stopPropagation(), replaceIn([r.path]))}>
                    <Replace size={13} />
                  </button>
                )}
              </div>
              {open &&
                r.hits.slice(0, 200).map((h, i) => {
                  const start = Math.max(0, h.col - 1 - 24);
                  const pre = h.text.slice(start, h.col - 1).replace(/^\s+/, "");
                  return (
                    <div key={i} className="flex h-[22px] cursor-pointer items-center truncate pr-2 pl-9 font-mono text-[12px] whitespace-pre hover:bg-vs-hover" onClick={() => A.openFile(r.path, { line: h.line, col: h.col })}>
                      <span className="text-vs-dim">{pre}</span>
                      <span className="rounded-sm bg-[#ea5c0055]">{h.text.slice(h.col - 1, h.col - 1 + h.len)}</span>
                      <span className="text-vs-dim">{h.text.slice(h.col - 1 + h.len, h.col - 1 + h.len + 80)}</span>
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

