import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore, setState, type Dialog } from "../lib/store";
import { TEMPLATES } from "../lib/templates";
import { CheckCircle2, AlertCircle } from "lucide-react";

// ---------- Dialog ----------
function Shell({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/45 px-3 pt-[14vh]" onMouseDown={onClose}>
      <div className="anim-pop w-[min(460px,100%)] rounded-md border border-vs-border bg-vs-widget p-4 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-[14px] font-semibold text-[var(--vs-editor-fg)]">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function PromptDialog({ d }: { d: Extract<Dialog, { kind: "prompt" }> }) {
  const [v, setV] = useState(d.value);
  const ref = useRef<HTMLInputElement>(null);
  const err = d.validate && v ? d.validate(v) : null;
  const done = (r: string | null) => {
    setState({ dialog: null });
    d.resolve(r);
  };
  useEffect(() => {
    ref.current?.focus();
    const dot = d.value.lastIndexOf(".");
    ref.current?.setSelectionRange(0, dot > 0 ? dot : d.value.length);
  }, [d.value]);
  const submit = () => {
    const e = d.validate ? d.validate(v) : null;
    if (!e && v.trim()) done(v);
  };
  return (
    <Shell title={d.title} onClose={() => done(null)}>
      {d.label && <div className="mb-1.5 text-[12px] text-vs-dim">{d.label}</div>}
      <input
        ref={ref}
        className={`vs-input ${err ? "!border-vs-err" : ""}`}
        value={v}
        placeholder={d.placeholder}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => (e.key === "Enter" ? submit() : e.key === "Escape" && done(null))}
        spellCheck={false}
      />
      {err && <div className="mt-1.5 text-[12px] text-vs-err">{err}</div>}
      <div className="mt-4 flex justify-end gap-2">
        <button className="vs-btn secondary" onClick={() => done(null)}>
          Batal
        </button>
        <button className="vs-btn" onClick={submit}>
          {d.okLabel ?? "OK"}
        </button>
      </div>
    </Shell>
  );
}

function ConfirmDialog({ d }: { d: Extract<Dialog, { kind: "confirm" }> }) {
  const done = (r: "ok" | "alt" | null) => {
    setState({ dialog: null });
    d.resolve(r);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && done(null);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Shell title={d.title} onClose={() => done(null)}>
      <p className="text-vs-fg">{d.message}</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className="vs-btn secondary" onClick={() => done(null)}>
          Batal
        </button>
        {d.altLabel && (
          <button className="vs-btn secondary" onClick={() => done("alt")}>
            {d.altLabel}
          </button>
        )}
        <button autoFocus className={`vs-btn ${d.danger ? "danger" : ""}`} onClick={() => done("ok")}>
          {d.okLabel}
        </button>
      </div>
    </Shell>
  );
}

function NewProjectDialog({ d }: { d: Extract<Dialog, { kind: "newproject" }> }) {
  const [name, setName] = useState("proyek-baru");
  const [tpl, setTpl] = useState("web");
  const done = (r: { template: string; name: string } | null) => {
    setState({ dialog: null });
    d.resolve(r);
  };
  return (
    <Shell title="Project Baru" onClose={() => done(null)}>
      <input
        autoFocus
        className="vs-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && name.trim() && done({ template: tpl, name })}
        placeholder="Nama project"
      />
      <div className="mt-3 max-h-[40vh] space-y-1 overflow-auto">
        {TEMPLATES.map((t) => (
          <label key={t.id} className={`flex cursor-pointer items-start gap-2 rounded p-2 ${tpl === t.id ? "bg-vs-active text-[var(--vs-list-active-fg)]" : "hover:bg-vs-hover"}`}>
            <input type="radio" name="tpl" className="mt-1" checked={tpl === t.id} onChange={() => setTpl(t.id)} />
            <span>
              <span className="block font-semibold">{t.label}</span>
              <span className="block text-[12px] opacity-70">{t.desc}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="vs-btn secondary" onClick={() => done(null)}>
          Batal
        </button>
        <button className="vs-btn" disabled={!name.trim()} onClick={() => done({ template: tpl, name })}>
          Buat
        </button>
      </div>
    </Shell>
  );
}

export function DialogHost() {
  const d = useStore((s) => s.dialog);
  if (!d) return null;
  if (d.kind === "prompt") return <PromptDialog d={d} />;
  if (d.kind === "confirm") return <ConfirmDialog d={d} />;
  return <NewProjectDialog d={d} />;
}

// ---------- Context menu ----------
export function ContextMenu() {
  const m = useStore((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!m || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.max(4, Math.min(m.x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(m.y, window.innerHeight - r.height - 4)) });
  }, [m]);

  useEffect(() => {
    if (!m) return;
    const close = () => setState({ menu: null });
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key);
    };
  }, [m]);

  if (!m) return null;
  return (
    <div className="fixed inset-0 z-[80]" onMouseDown={() => setState({ menu: null })} onContextMenu={(e) => (e.preventDefault(), setState({ menu: null }))}>
      <div
        ref={ref}
        className="anim-pop fixed min-w-[210px] rounded-md border border-vs-border bg-vs-widget py-1 text-[13px] shadow-2xl"
        style={{ left: pos.x, top: pos.y }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {m.items.map((it, i) =>
          it.separator ? (
            <div key={i} className="my-1 h-px bg-vs-border" />
          ) : (
            <button
              key={i}
              disabled={it.disabled}
              className={`flex w-full items-center gap-6 px-3 py-[5px] text-left hover:bg-[#04395e] hover:text-white disabled:opacity-40 ${it.danger ? "text-vs-err" : ""}`}
              onClick={() => {
                setState({ menu: null });
                setTimeout(() => it.action?.(), 0);
              }}
            >
              <span className="flex-1 whitespace-nowrap">{it.label}</span>
              {it.shortcut && <span className="text-[11px] opacity-60">{it.shortcut}</span>}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

// ---------- Toasts ----------
export function Toasts() {
  const t = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed right-3 bottom-8 z-[90] flex flex-col items-end gap-1.5">
      {t.map((x) => (
        <div key={x.id} className="anim-pop pointer-events-auto flex max-w-[80vw] items-center gap-2 rounded-md border border-vs-border bg-vs-widget px-3 py-2 shadow-xl">
          {x.kind === "err" ? <AlertCircle size={15} className="shrink-0 text-vs-err" /> : <CheckCircle2 size={15} className={`shrink-0 ${x.kind === "ok" ? "text-vs-ok" : "text-[#3794ff]"}`} />}
          <span>{x.text}</span>
        </div>
      ))}
    </div>
  );
}
