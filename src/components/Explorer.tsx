import { Fragment, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FilePlus, FolderPlus, ChevronsDownUp } from "lucide-react";
import { useStore } from "../lib/store";
import { vfs, useVfs, type Entry } from "../lib/vfs";
import * as A from "../lib/actions";
import * as git from "../lib/git";
import { basename, dirname, isInside, relative, extname } from "../lib/path";
import { FileIcon, FolderIcon } from "./FileIcon";
import { editorApi, gotoLine } from "../lib/editor";
import { extractSymbols, type Symbol } from "../lib/lang";
import { setState } from "../lib/store";

const expanded = new Set<string>();
const STATUS_COLOR = { M: "#e2c08d", U: "#73c991", D: "#c74e39" } as const;

export function Explorer() {
  const ws = useStore((s) => s.workspace);
  const active = useStore((s) => s.active);
  const selected = useStore((s) => s.selected);
  const diags = useStore((s) => s.diagnostics);
  useVfs();
  const gv = git.useGitVersion();
  const [, force] = useReducer((n: number) => n + 1, 0);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // buka otomatis induk dari file aktif
  useEffect(() => {
    if (!ws || !active || A.isVirtual(active)) return;
    let d = dirname(active);
    let changed = false;
    while (isInside(ws, d) && d !== ws) {
      if (!expanded.has(d)) {
        expanded.add(d);
        changed = true;
      }
      d = dirname(d);
    }
    expanded.add(ws);
    if (changed) force();
    requestAnimationFrame(() => box.current?.querySelector("[data-sel='true']")?.scrollIntoView({ block: "nearest" }));
  }, [active, ws]);

  const changes = useMemo(() => {
    if (!ws || !git.isRepo(ws)) return new Map<string, "M" | "U" | "D">();
    return new Map(git.status(ws).map((c) => [c.rel, c.status]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, gv, vfs.getVersion()]);

  const errCount = (path: string, isDir: boolean) => {
    let n = 0;
    for (const [p, list] of Object.entries(diags)) if ((isDir ? isInside(path, p) : p === path) && list) n += list.filter((d) => d.severity === "error").length;
    return n;
  };

  if (!ws) {
    return (
      <div className="flex flex-col gap-3 p-4 text-vs-dim">
        <p>Belum ada project terbuka.</p>
        <button className="vs-btn" onClick={() => A.openPalette("projects")}>
          Buka Project
        </button>
        <button className="vs-btn secondary" onClick={() => A.newProject()}>
          Project Baru
        </button>
      </div>
    );
  }

  const ctx = (e: React.MouseEvent, entry: Entry | null) => {
    e.preventDefault();
    e.stopPropagation();
    const path = entry?.path ?? ws;
    const dir = entry ? (entry.isDir ? entry.path : dirname(entry.path)) : ws;
    setState({ selected: path });
    A.openMenu(e.clientX, e.clientY, [
      { label: "File Baru…", action: () => A.newFile(dir) },
      { label: "Folder Baru…", action: () => A.newFolder(dir) },
      ...(entry
        ? [
            { separator: true },
            ...(!entry.isDir && /\.html?$/i.test(entry.name) ? [{ label: "Preview HTML", action: () => setState({ previewPath: entry.path }) }] : []),
            { label: "Ganti Nama…", shortcut: "F2", action: () => A.renameEntry(entry.path) },
            { label: "Duplikat", action: () => A.duplicateEntry(entry.path) },
            { label: "Hapus", shortcut: "Del", danger: true, action: () => A.deleteEntry(entry.path) },
            { separator: true },
            { label: "Salin Path", action: () => A.copyText(entry.path) },
            { label: "Salin Path Relatif", action: () => A.copyText(relative(ws, entry.path)) },
          ]
        : []),
      { separator: true },
      { label: "Ekspor Project (.zip)", action: A.doExportZip },
    ]);
  };

  const onDrop = (e: React.DragEvent, dir: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTarget(null);
    const from = e.dataTransfer.getData("text/adcode-path");
    if (from && from !== dir) A.moveEntry(from, dir);
  };

  const renderRow = (e: Entry, depth: number) => {
    const open = e.isDir && expanded.has(e.path);
    const rel = relative(ws, e.path);
    const st = e.isDir ? ([...changes.keys()].some((k) => k.startsWith(rel + "/")) ? "M" : undefined) : changes.get(rel);
    const errs = errCount(e.path, e.isDir);
    const isSel = selected === e.path;
    const isActive = !e.isDir && active === e.path;
    return (
      <Fragment key={e.path}>
        <div
          data-sel={isSel}
          draggable
          onDragStart={(ev) => ev.dataTransfer.setData("text/adcode-path", e.path)}
          onDragOver={(ev) => {
            if (e.isDir) {
              ev.preventDefault();
              setDropTarget(e.path);
            }
          }}
          onDragLeave={() => setDropTarget((t) => (t === e.path ? null : t))}
          onDrop={(ev) => (e.isDir ? onDrop(ev, e.path) : onDrop(ev, dirname(e.path)))}
          onClick={() => {
            setState({ selected: e.path });
            if (e.isDir) {
              open ? expanded.delete(e.path) : expanded.add(e.path);
              force();
            } else {
              A.openFile(e.path);
              if (window.innerWidth < 768) setState({ sidebarView: null });
            }
          }}
          onContextMenu={(ev) => ctx(ev, e)}
          className={`flex h-[24px] cursor-pointer items-center gap-1 pr-2 select-none ${
            dropTarget === e.path ? "bg-vs-active outline outline-1 -outline-offset-1 outline-[#007fd4]" : isActive ? "bg-vs-active text-[var(--vs-list-active-fg)]" : isSel ? "bg-vs-hover" : "hover:bg-vs-hover"
          }`}
          style={{ paddingLeft: 8 + depth * 12 }}
        >
          {e.isDir ? (open ? <ChevronDown size={14} className="shrink-0 opacity-80" /> : <ChevronRight size={14} className="shrink-0 opacity-80" />) : <span className="w-[14px] shrink-0" />}
          {e.isDir ? <FolderIcon open={open} /> : <FileIcon path={e.path} />}
          <span className="truncate" style={{ color: errs ? "var(--vs-err)" : st ? STATUS_COLOR[st] : undefined }}>
            {e.name}
          </span>
          <span className="flex-1" />
          {errs > 0 && <span className="rounded-full bg-vs-err px-1.5 text-[10px] leading-4 font-semibold text-white">{errs}</span>}
          {st && !e.isDir && (
            <span className="w-3 text-center text-[11px] font-semibold" style={{ color: STATUS_COLOR[st] }}>
              {st}
            </span>
          )}
          {st && e.isDir && <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLOR.M }} />}
        </div>
        {open && vfs.list(e.path).map((c) => renderRow(c, depth + 1))}
      </Fragment>
    );
  };

  const root = vfs.list(ws);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto outline-none"
        onContextMenu={(e) => ctx(e, null)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => onDrop(e, ws)}
        onClick={() => setState({ selected: ws })}
        onKeyDown={(e) => {
          if (!selected || selected === ws) return;
          if (e.key === "F2") A.renameEntry(selected);
          else if (e.key === "Delete") A.deleteEntry(selected);
        }}
      >
        <div className="flex h-[22px] items-center gap-1 px-1.5 text-[11px] font-bold tracking-wide uppercase">
          <ChevronDown size={14} />
          <span className="truncate">{basename(ws)}</span>
          <span className="flex-1" />
          <button title="File Baru" className="rounded p-1 hover:bg-[#ffffff1f]" onClick={(e) => (e.stopPropagation(), A.newFile())}>
            <FilePlus size={14} />
          </button>
          <button title="Folder Baru" className="rounded p-1 hover:bg-[#ffffff1f]" onClick={(e) => (e.stopPropagation(), A.newFolder())}>
            <FolderPlus size={14} />
          </button>
          <button
            title="Ciutkan Semua"
            className="rounded p-1 hover:bg-[#ffffff1f]"
            onClick={(e) => {
              e.stopPropagation();
              expanded.clear();
              force();
            }}
          >
            <ChevronsDownUp size={14} />
          </button>
        </div>
        {root.length === 0 && <div className="px-4 py-3 text-vs-dim">Folder kosong. Klik kanan untuk membuat file.</div>}
        {root.map((e) => renderRow(e, 0))}
      </div>
      <Outline />
    </div>
  );
}

function Outline() {
  const active = useStore((s) => s.active);
  const [open, setOpen] = useState(true);
  const [syms, setSyms] = useState<Symbol[]>([]);

  useEffect(() => {
    if (!active || A.isVirtual(active) || !open) return setSyms([]);
    let t = 0;
    const run = () => setSyms(extractSymbols(active, A.currentText(active) ?? ""));
    const sched = () => {
      window.clearTimeout(t);
      t = window.setTimeout(run, 500);
    };
    run();
    editorApi.ticks.add(sched);
    return () => {
      editorApi.ticks.delete(sched);
      window.clearTimeout(t);
    };
  }, [active, open]);

  const hasLang = !!active && !A.isVirtual(active) && ["rs", "py", "js", "ts", "go", "java", "md", "css", "html", "cpp", "c", "h"].includes(extname(active));
  return (
    <div className={`flex shrink-0 flex-col border-t border-vs-border ${open ? "max-h-[35%] min-h-[26px]" : ""}`}>
      <button className="flex h-[22px] shrink-0 items-center gap-1 px-1.5 text-[11px] font-bold tracking-wide uppercase hover:bg-vs-hover" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        Outline
      </button>
      {open && (
        <div className="overflow-auto pb-1">
          {syms.length === 0 && <div className="px-4 py-1 text-[12px] text-vs-dim">{hasLang ? "Tidak ada simbol." : "Outline tidak tersedia untuk file ini."}</div>}
          {syms.map((s, i) => (
            <button key={i} className="flex h-[22px] w-full items-center gap-2 px-4 text-left hover:bg-vs-hover" onClick={() => gotoLine(s.line, 1)}>
              <span className="w-10 shrink-0 text-[10px] text-[#b180d7] uppercase">{s.kind}</span>
              <span className="truncate">{s.name}</span>
              <span className="ml-auto text-[11px] text-vs-dim">{s.line}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

