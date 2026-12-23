import { useEffect, useRef } from "react";
import { Circle, EllipsisVertical, Eye, Play, Settings, Square, X, Home } from "lucide-react";
import { useStore } from "../lib/store";
import * as A from "../lib/actions";
import { basename, dirname, extname, relative } from "../lib/path";
import { RUN_EXTS } from "../lib/lang";
import { FileIcon } from "./FileIcon";

function TabIcon({ path }: { path: string }) {
  if (path === "adcode://settings") return <Settings size={14} className="shrink-0 text-vs-dim" />;
  if (path === "adcode://welcome") return <Home size={14} className="shrink-0 text-[#4fa3e0]" />;
  return <FileIcon path={path} size={16} />;
}

export function Tabs() {
  const tabs = useStore((s) => s.tabs);
  const active = useStore((s) => s.active);
  const dirty = useStore((s) => s.dirty);
  const diags = useStore((s) => s.diagnostics);
  const running = useStore((s) => s.running);
  const workspace = useStore((s) => s.workspace);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>("[data-active='true']");
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length]);

  const ext = active && !A.isVirtual(active) ? extname(active) : "";
  const isHtml = ext === "html" || ext === "htm";
  const canRun = isHtml || RUN_EXTS.has(ext);

  const tabMenu = (e: React.MouseEvent, path: string) => {
    e.preventDefault();
    const real = !A.isVirtual(path);
    A.openMenu(e.clientX, e.clientY, [
      { label: "Tutup", shortcut: "Alt+W", action: () => A.closeTab(path) },
      { label: "Tutup Lainnya", action: () => A.closeMany(tabs.filter((t) => t !== path)) },
      { label: "Tutup yang Sudah Disimpan", action: () => A.closeMany(tabs.filter((t) => !dirty[t])) },
      { label: "Tutup Semua", action: () => A.closeMany(tabs) },
      ...(real
        ? [
            { separator: true },
            { label: "Salin Path", action: () => A.copyText(path) },
            { label: "Salin Path Relatif", action: () => A.copyText(relative(workspace ?? "/", path)) },
            { label: "Tampilkan di Explorer", action: () => { A.showSidebar("explorer"); A.activateTab(path); } },
          ]
        : []),
    ]);
  };

  return (
    <div className="flex h-[35px] shrink-0 items-stretch bg-vs-sidebar">
      <div
        ref={strip}
        className="flex min-w-0 flex-1 overflow-x-auto overflow-y-hidden [&::-webkit-scrollbar]:h-[3px]"
        onWheel={(e) => {
          if (e.deltaY && !e.shiftKey) strip.current!.scrollLeft += e.deltaY;
        }}
      >
        {tabs.map((p) => {
          const isActive = p === active;
          const same = tabs.filter((t) => basename(t) === basename(p)).length > 1;
          const errs = (diags[p] ?? []).filter((d) => d.severity === "error").length;
          return (
            <div
              key={p}
              data-active={isActive}
              onClick={() => A.activateTab(p)}
              onAuxClick={(e) => e.button === 1 && A.closeTab(p)}
              onContextMenu={(e) => tabMenu(e, p)}
              className={`group relative flex min-w-0 max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 border-r border-vs-border pr-1 pl-3 select-none ${
                isActive ? "bg-vs-editor text-[var(--vs-list-active-fg)] before:absolute before:inset-x-0 before:top-0 before:h-[1px] before:bg-[#007acc]" : "bg-vs-tab text-vs-dim hover:text-vs-fg"
              }`}
              title={p}
            >
              <TabIcon path={p} />
              <span className={`truncate ${errs ? "text-vs-err" : ""}`}>{A.tabTitle(p)}</span>
              {same && !A.isVirtual(p) && <span className="truncate text-[11px] opacity-60">{basename(dirname(p))}</span>}
              <button
                aria-label="Tutup tab"
                onClick={(e) => {
                  e.stopPropagation();
                  A.closeTab(p);
                }}
                className={`ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-[#ffffff1f] ${isActive || dirty[p] ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
              >
                {dirty[p] ? (
                  <Circle size={9} fill="currentColor" className="group-hover:hidden" />
                ) : null}
                <X size={14} className={dirty[p] ? "hidden group-hover:block" : ""} />
              </button>
            </div>
          );
        })}
        <div className="min-w-4 flex-1 border-b border-transparent" onDoubleClick={() => A.newFile()} />
      </div>
      <div className="flex shrink-0 items-center gap-0.5 px-1.5 text-vs-fg">
        {running ? (
          <button title="Hentikan (Shift+F5)" className="rounded p-1.5 text-vs-err hover:bg-vs-hover" onClick={() => A.stopRun()}>
            <Square size={14} fill="currentColor" />
          </button>
        ) : (
          canRun && (
            <button title={isHtml ? "Preview HTML (Ctrl+Shift+V)" : "Jalankan (F5)"} className="rounded p-1.5 hover:bg-vs-hover" onClick={() => A.runActive()}>
              {isHtml ? <Eye size={15} /> : <Play size={14} fill="#89d185" className="text-[#89d185]" />}
            </button>
          )
        )}
        <button
          title="Opsi tab"
          className="rounded p-1.5 hover:bg-vs-hover"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            A.openMenu(r.right - 190, r.bottom + 2, [
              { label: "Simpan Semua", shortcut: "Ctrl+Alt+S", action: A.saveAll },
              { label: "Tutup Semua", action: () => A.closeMany(tabs) },
              { label: "Tutup yang Sudah Disimpan", action: () => A.closeMany(tabs.filter((t) => !dirty[t])) },
              { separator: true },
              { label: "Format Dokumen", shortcut: "Shift+Alt+F", action: A.formatDocument },
            ]);
          }}
        >
          <EllipsisVertical size={15} />
        </button>
      </div>
    </div>
  );
}
