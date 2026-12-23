import { useEffect, useMemo, useRef, useState } from "react";
import { useStore, setState, getState } from "../lib/store";
import { vfs } from "../lib/vfs";
import * as A from "../lib/actions";
import { COMMANDS, fmtShortcut } from "../lib/commands";
import { basename, dirname, relative } from "../lib/path";
import { extractSymbols } from "../lib/lang";
import { editorApi, gotoLine } from "../lib/editor";
import { FileIcon, FolderIcon } from "./FileIcon";

interface Item {
  key: string;
  label: string;
  detail?: string;
  right?: string;
  hl?: number[];
  icon?: React.ReactNode;
  run: () => void;
}

/** Fuzzy subsequence match: skor lebih tinggi untuk huruf berurutan & awal kata. */
function fuzzy(q: string, text: string): { score: number; idx: number[] } | null {
  const t = text.toLowerCase();
  const idx: number[] = [];
  let ti = 0;
  let score = 0;
  let prev = -2;
  for (const ch of q.toLowerCase()) {
    const f = t.indexOf(ch, ti);
    if (f < 0) return null;
    idx.push(f);
    score += 1;
    if (f === prev + 1) score += 4;
    if (f === 0 || "/-_. ".includes(t[f - 1])) score += 3;
    prev = f;
    ti = f + 1;
  }
  return { score: score - text.length * 0.01, idx };
}

function Hl({ text, idx }: { text: string; idx?: number[] }) {
  if (!idx?.length) return <>{text}</>;
  const set = new Set(idx);
  return (
    <>
      {[...text].map((c, i) => (
        <span key={i} className={set.has(i) ? "font-bold text-[#3794ff]" : ""}>
          {c}
        </span>
      ))}
    </>
  );
}

const PREFIX = { files: "", commands: ">", line: ":", symbols: "@", projects: "" } as const;

export function Palette() {
  const pal = useStore((s) => s.palette);
  const ws = useStore((s) => s.workspace);
  const tabs = useStore((s) => s.tabs);
  if (!pal) return null;
  return <PaletteInner key={pal.mode + ":" + ws} mode={pal.mode} initial={pal.initial} ws={ws} tabs={tabs} />;
}

function PaletteInner({ mode, initial, ws, tabs }: { mode: keyof typeof PREFIX; initial?: string; ws: string | null; tabs: string[] }) {
  const [q, setQ] = useState(initial ?? PREFIX[mode]);
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const close = () => setState({ palette: null });
  const run = (fn: () => void) => {
    close();
    setTimeout(fn, 0);
  };

  const eff: keyof typeof PREFIX = mode === "projects" ? "projects" : q.startsWith(">") ? "commands" : q.startsWith(":") ? "line" : q.startsWith("@") ? "symbols" : "files";
  const term = eff === "files" || eff === "projects" ? q : q.slice(1);

  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    if (eff === "commands") {
      const scored = COMMANDS.filter((c) => !c.when || c.when())
        .map((c) => ({ c, f: term.trim() ? fuzzy(term.trim(), c.label) : { score: 0, idx: [] as number[] } }))
        .filter((x) => x.f);
      if (term.trim()) scored.sort((a, b) => b.f!.score - a.f!.score);
      for (const { c, f } of scored.slice(0, 80)) out.push({ key: c.id, label: c.label, hl: f!.idx, right: fmtShortcut(c.shortcut), run: () => run(c.run) });
    } else if (eff === "files") {
      const root = ws ?? "/";
      const all = vfs.walkFiles(root);
      const recent = [...tabs].reverse().filter((t) => !A.isVirtual(t));
      const scored: { p: string; score: number; idx: number[] }[] = [];
      for (const p of all) {
        const rel = relative(root, p);
        if (!term.trim()) {
          scored.push({ p, score: recent.includes(p) ? 100 - recent.indexOf(p) : 0, idx: [] });
          continue;
        }
        const f = fuzzy(term.trim(), rel);
        if (f) scored.push({ p, score: f.score + (basename(rel).toLowerCase().includes(term.trim().toLowerCase()) ? 10 : 0), idx: f.idx });
      }
      scored.sort((a, b) => b.score - a.score || a.p.localeCompare(b.p));
      for (const s of scored.slice(0, 60)) {
        const rel = relative(root, s.p);
        const off = rel.length - basename(rel).length;
        out.push({
          key: s.p,
          label: basename(rel),
          hl: s.idx.filter((i) => i >= off).map((i) => i - off),
          detail: dirname(rel) === "/" ? "" : dirname(rel).replace(/^\//, ""),
          icon: <FileIcon path={s.p} />,
          run: () => run(() => A.openFile(s.p)),
        });
      }
    } else if (eff === "symbols") {
      const a = getState().active;
      if (a && !A.isVirtual(a)) {
        const syms = extractSymbols(a, A.currentText(a) ?? "");
        for (const s of syms) {
          const f = term.trim() ? fuzzy(term.trim(), s.name) : { score: 0, idx: [] as number[] };
          if (f) out.push({ key: s.line + s.name, label: s.name, hl: f.idx, detail: s.kind, right: `:${s.line}`, run: () => run(() => gotoLine(s.line, 1)) });
        }
      }
    } else if (eff === "projects") {
      const dirs = [...vfs.list("/"), ...(vfs.isDir("/native") ? vfs.list("/native") : [])].filter((e) => e.isDir && e.path !== "/native");
      for (const d of dirs) {
        const f = term.trim() ? fuzzy(term.trim(), d.name) : { score: 0, idx: [] as number[] };
        if (f) out.push({ key: d.path, label: d.name, hl: f.idx, detail: d.path, icon: <FolderIcon />, run: () => run(() => A.openWorkspace(d.path)) });
      }
      out.push({ key: "__new", label: "＋ Project Baru…", run: () => run(() => A.newProject()) });
      if (A.isVirtual("adcode://x") && false) out.length = 0;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eff, term, ws]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    (list.current?.querySelector("[data-sel='true']") as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
  }, [sel, items]);

  const total = editorApi.view?.state.doc.lines ?? 1;
  const lineNum = parseInt(term, 10);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(items.length - 1, s + 1)));
    else if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
    else if (e.key === "Enter") {
      e.preventDefault();
      if (eff === "line") {
        if (lineNum >= 1) run(() => gotoLine(Math.min(lineNum, total), 1));
      } else items[sel]?.run();
    }
  };

  const placeholder = { files: "Cari file por nama (ketik > untuk perintah, : untuk baris, @ untuk simbol)", commands: "Ketik perintah…", line: "Nomor baris", symbols: "Cari simbol…", projects: "Pilih project untuk dibuka" }[eff];

  return (
    <div className="fixed inset-0 z-[60] flex justify-center bg-black/30 pt-[8vh]" onMouseDown={close}>
      <div className="anim-pop h-fit max-h-[70vh] w-[min(640px,94vw)] overflow-hidden rounded-md border border-vs-border bg-vs-widget shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="p-1.5">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={placeholder} className="vs-input !py-1.5 text-[13px]" spellCheck={false} />
        </div>
        <div ref={list} className="max-h-[calc(70vh-48px)] overflow-auto pb-1">
          {eff === "line" && (
            <div className="px-3 py-2 text-vs-dim">{lineNum >= 1 ? `Enter untuk menuju baris ${Math.min(lineNum, total)}` : `Ketik nomor baris antara 1 dan ${total}`}</div>
          )}
          {eff !== "line" && items.length === 0 && <div className="px-3 py-2 text-vs-dim">Tidak ada hasil.</div>}
          {items.map((it, i) => (
            <div
              key={it.key}
              data-sel={i === sel}
              className={`flex h-[26px] cursor-pointer items-center gap-2 px-3 ${i === sel ? "bg-vs-active text-[var(--vs-list-active-fg)]" : "hover:bg-vs-hover"}`}
              onMouseMove={() => setSel(i)}
              onClick={it.run}
            >
              {it.icon}
              <span className="shrink-0 truncate">
                <Hl text={it.label} idx={it.hl} />
              </span>
              {it.detail && <span className="truncate text-[12px] opacity-60">{it.detail}</span>}
              <span className="flex-1" />
              {it.right && <span className="shrink-0 text-[11px] opacity-70">{it.right}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
