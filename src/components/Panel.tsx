import { useEffect, useRef, useState } from "react";
import { X, Trash2, Maximize2, Minimize2, XCircle, AlertTriangle, Info } from "lucide-react";
import { useStore, setState } from "../lib/store";
import * as A from "../lib/actions";
import { relative } from "../lib/path";
import { complete, execute, initCwd, interrupt, clearTerm, print, promptLabel, term, useTerm } from "../lib/shell";

const H_KEY = "adcode.panelH";

function Terminal() {
  useTerm();
  const [val, setVal] = useState("");
  const [hist, setHist] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const panel = useStore((s) => s.panel);
  const ws = useStore((s) => s.workspace);

  useEffect(() => initCwd(), [ws]);
  useEffect(() => {
    if (panel === "terminal" && !window.matchMedia("(pointer: coarse)").matches) input.current?.focus();
  }, [panel]);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  });

  const submit = async () => {
    const line = val;
    setVal("");
    setHist(-1);
    await execute(line);
    input.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!term.busy) submit();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const n = Math.min(term.history.length - 1, hist + 1);
      if (n >= 0) (setHist(n), setVal(term.history[term.history.length - 1 - n]));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const n = hist - 1;
      setHist(n);
      setVal(n >= 0 ? term.history[term.history.length - 1 - n] : "");
    } else if (e.key === "Tab") {
      e.preventDefault();
      const r = complete(val);
      if (r.options.length) execLine(r.options.join("  "));
      setVal(r.line);
    } else if (e.ctrlKey && e.key.toLowerCase() === "c") {
      if (!window.getSelection()?.toString()) {
        e.preventDefault();
        interrupt();
        if (!term.busy) {
          print(`${promptLabel()} $ ${val}^C`, "dim");
          setVal("");
        }
      }
    } else if (e.ctrlKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      clearTerm();
    }
  };
  const execLine = (text: string) => print(text, "dim");

  return (
    <div className="flex min-h-0 flex-1 flex-col font-mono text-[12.5px] leading-[1.45]" onClick={() => !window.getSelection()?.toString() && input.current?.focus()}>
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto px-3 py-1.5">
        {term.lines.map((l, i) => (
          <div key={i} className="term-line">
            {l.segs.map(([t, c], j) => (
              <span key={j} className={c ? `term-${c}` : ""}>
                {t}
              </span>
            ))}
          </div>
        ))}
        <div className="flex items-center">
          <span className="term-prompt mr-2 shrink-0">{promptLabel()} $</span>
          <input
            ref={input}
            value={val}
            disabled={term.busy}
            onChange={(e) => setVal(e.target.value)}
            onKeyDown={onKey}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Input terminal"
            className="min-w-0 flex-1 bg-transparent text-[var(--vs-editor-fg)] caret-[var(--vs-caret)] outline-none"
          />
          {term.busy && <span className="term-dim animate-pulse">menjalankan…</span>}
        </div>
      </div>
      <div className="flex gap-1 overflow-x-auto border-t border-vs-border/60 px-2 py-1 md:hidden">
        {["Tab", "↑", "↓", "^C"].map((k) => (
          <button
            key={k}
            className="rounded bg-vs-btn2 px-3 py-1"
            onClick={() => {
              onKey({ key: k === "↑" ? "ArrowUp" : k === "↓" ? "ArrowDown" : k === "Tab" ? "Tab" : "c", ctrlKey: k === "^C", preventDefault() {} } as unknown as React.KeyboardEvent);
              input.current?.focus();
            }}
          >
            {k}
          </button>
        ))}
        <button className="rounded bg-vs-btn2 px-3 py-1" onClick={submit}>
          Enter
        </button>
      </div>
    </div>
  );
}

function Problems() {
  const diags = useStore((s) => s.diagnostics);
  const ws = useStore((s) => s.workspace);
  const entries = Object.entries(diags).filter(([, l]) => l && l.length);
  if (!entries.length) return <div className="p-4 text-vs-dim">Tidak ada masalah terdeteksi di workspace.</div>;
  return (
    <div className="min-h-0 flex-1 overflow-auto py-1">
      {entries.map(([path, list]) => (
        <div key={path}>
          <div className="px-3 py-0.5 font-semibold">
            {relative(ws ?? "/", path)} <span className="ml-1 rounded-full bg-[#4d4d4d] px-1.5 text-[10px] text-white">{list.length}</span>
          </div>
          {list.map((d, i) => (
            <button key={i} className="flex w-full items-center gap-2 px-6 py-0.5 text-left hover:bg-vs-hover" onClick={() => A.openFile(path, { line: d.line, col: d.col })}>
              {d.severity === "error" ? <XCircle size={14} className="shrink-0 text-vs-err" /> : d.severity === "warning" ? <AlertTriangle size={14} className="shrink-0 text-vs-warn" /> : <Info size={14} className="shrink-0 text-[#3794ff]" />}
              <span className="truncate">{d.message}</span>
              <span className="shrink-0 text-vs-dim">
                [Ln {d.line}, Col {d.col}]
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function Output() {
  const out = useStore((s) => s.output);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [out]);
  const color = { err: "var(--vs-err)", warn: "var(--vs-warn)", info: "#3794ff", dim: "var(--vs-fg-dim)", ok: "var(--vs-ok)" } as const;
  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-auto px-3 py-1.5 font-mono text-[12.5px] leading-[1.45]">
      {out.map((l, i) => (
        <div key={i} className="term-line" style={{ color: l.cls ? color[l.cls] : undefined }}>
          {l.text}
        </div>
      ))}
    </div>
  );
}

export function Panel() {
  const panel = useStore((s) => s.panel);
  const diags = useStore((s) => s.diagnostics);
  const [h, setH] = useState(() => Number(localStorage.getItem(H_KEY)) || 240);
  const [max, setMax] = useState(false);
  const drag = useRef(false);
  if (!panel) return null;

  let count = 0;
  for (const l of Object.values(diags)) count += l?.length ?? 0;
  const Tab = ({ id, label, badge }: { id: "terminal" | "problems" | "output"; label: string; badge?: number }) => (
    <button
      onClick={() => setState({ panel: id })}
      className={`flex h-full items-center gap-1.5 border-b px-2 text-[11px] tracking-wide uppercase ${panel === id ? "border-[var(--vs-fg)] text-[var(--vs-editor-fg)]" : "border-transparent text-vs-dim hover:text-vs-fg"}`}
    >
      {label}
      {!!badge && <span className="rounded-full bg-[#007acc] px-1.5 text-[10px] leading-4 text-white">{badge}</span>}
    </button>
  );

  return (
    <section className="relative flex shrink-0 flex-col border-t border-vs-border bg-vs-editor" style={{ height: max ? "70vh" : h, maxHeight: "80vh" }}>
      <div
        className="absolute inset-x-0 -top-[3px] z-10 h-[5px] cursor-row-resize hover:bg-[#007fd4]"
        onPointerDown={(e) => {
          drag.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) setH(Math.max(90, Math.min(window.innerHeight * 0.8, window.innerHeight - e.clientY - 22)));
        }}
        onPointerUp={() => {
          drag.current = false;
          localStorage.setItem(H_KEY, String(h));
        }}
      />
      <div className="flex h-[35px] shrink-0 items-center px-2">
        <div className="flex h-full items-center">
          <Tab id="problems" label="Problems" badge={count} />
          <Tab id="output" label="Output" />
          <Tab id="terminal" label="Terminal" />
        </div>
        <span className="flex-1" />
        {panel === "terminal" && (
          <button title="Bersihkan" className="rounded p-1.5 hover:bg-vs-hover" onClick={() => clearTerm()}>
            <Trash2 size={14} />
          </button>
        )}
        {panel === "output" && (
          <button title="Bersihkan" className="rounded p-1.5 hover:bg-vs-hover" onClick={() => setState({ output: [] })}>
            <Trash2 size={14} />
          </button>
        )}
        <button title={max ? "Kecilkan" : "Maksimalkan"} className="rounded p-1.5 hover:bg-vs-hover" onClick={() => setMax(!max)}>
          {max ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        <button title="Tutup panel" className="rounded p-1.5 hover:bg-vs-hover" onClick={() => setState({ panel: null })}>
          <X size={15} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className={panel === "terminal" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          <Terminal />
        </div>
        {panel === "problems" && <Problems />}
        {panel === "output" && <Output />}
      </div>
    </section>
  );
}
