import { Menu, Search, PanelBottom, PanelLeft } from "lucide-react";
import { useStore } from "../lib/store";
import * as A from "../lib/actions";
import { COMMANDS, fmtShortcut } from "../lib/commands";
import { basename } from "../lib/path";

type MenuDef = { label: string; items: (string | "-")[] };
const MENUS: MenuDef[] = [
  { label: "File", items: ["file.new", "file.newFolder", "file.newProject", "-", "file.openProject", "file.openNative", "-", "file.save", "file.saveAll", "file.autoSave", "-", "file.exportZip", "file.importZip", "-", "file.close", "file.closeFolder"] },
  { label: "Edit", items: ["edit.undo", "edit.redo", "-", "edit.find", "edit.replace", "edit.selectNext", "-", "edit.comment", "edit.dup", "edit.moveUp", "edit.moveDown", "edit.delLine", "-", "edit.format"] },
  { label: "View", items: ["view.commands", "-", "view.explorer", "view.search", "view.git", "-", "view.sidebar", "view.panel", "view.terminal", "view.problems", "-", "view.wrap", "view.minimap", "view.theme", "view.zoomIn", "view.zoomOut"] },
  { label: "Go", items: ["view.quickOpen", "view.gotoLine", "view.gotoSymbol"] },
  { label: "Run", items: ["run.run", "run.stop", "run.preview"] },
  { label: "Terminal", items: ["term.focus", "term.clear"] },
];

export function TitleBar() {
  const ws = useStore((s) => s.workspace);
  const active = useStore((s) => s.active);
  const dirty = useStore((s) => s.dirty);
  const hasDirty = Object.keys(dirty).length > 0;
  const title = [active && !A.isVirtual(active) ? basename(active) : active ? A.tabTitle(active) : null, ws ? basename(ws) : null, "AdCode"].filter(Boolean).join(" — ");

  const openMenu = (e: React.MouseEvent, m: MenuDef) => {
    const r = e.currentTarget.getBoundingClientRect();
    A.openMenu(
      r.left,
      r.bottom,
      m.items
        .map((id) => {
          if (id === "-") return { separator: true };
          const c = COMMANDS.find((x) => x.id === id)!;
          if (c.when && !c.when()) return null;
          return { label: c.label.replace(/^[^:]+: /, ""), shortcut: fmtShortcut(c.shortcut), action: c.run };
        })
        .filter(Boolean) as never,
    );
  };

  return (
    <header className="flex h-[30px] shrink-0 items-center bg-vs-title text-[12px] select-none">
      <div className="flex items-center gap-0.5 pl-1">
        <span className="mr-1 ml-1.5 flex h-5 w-5 items-center justify-center rounded bg-[#007acc] text-[11px] font-bold text-white">{"<>"}</span>
        <button className="rounded p-1.5 hover:bg-[#ffffff1a] md:hidden" aria-label="Menu" onClick={() => A.openPalette("commands")}>
          <Menu size={16} />
        </button>
        <div className="hidden md:flex">
          {MENUS.map((m) => (
            <button key={m.label} className="rounded px-2 py-1 hover:bg-[#ffffff1a]" onClick={(e) => openMenu(e, m)}>
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <button
        onClick={() => A.openPalette("files")}
        className="mx-auto flex h-[22px] w-full max-w-[560px] min-w-0 items-center justify-center gap-2 rounded-md border border-vs-border bg-vs-bg/60 px-3 text-vs-dim hover:bg-vs-bg"
        title="Cari file (Ctrl+P)"
      >
        <Search size={13} className="shrink-0" />
        <span className="truncate">
          {title}
          {hasDirty ? " ●" : ""}
        </span>
      </button>

      <div className="flex items-center gap-0.5 pr-1.5">
        <button title="Toggle Sidebar" className="rounded p-1.5 hover:bg-[#ffffff1a]" onClick={() => A.toggleSidebar()}>
          <PanelLeft size={15} />
        </button>
        <button title="Toggle Panel" className="rounded p-1.5 hover:bg-[#ffffff1a]" onClick={() => A.togglePanel()}>
          <PanelBottom size={15} />
        </button>
      </div>
    </header>
  );
}
