import { ChevronRight } from "lucide-react";
import { useStore } from "../lib/store";
import { Tabs } from "./Tabs";
import { Editor } from "./Editor";
import { Welcome } from "./Welcome";
import { SettingsView } from "./SettingsView";
import { Preview } from "./Preview";
import { FileIcon } from "./FileIcon";
import { basename, dirname, relative } from "../lib/path";
import { fmtShortcut } from "../lib/commands";
import * as A from "../lib/actions";

function Breadcrumbs({ path }: { path: string }) {
  const ws = useStore((s) => s.workspace);
  const rel = relative(ws ?? "/", path);
  const parts = rel.split("/").filter(Boolean);
  let acc = ws ?? "";
  return (
    <div className="flex h-[22px] shrink-0 items-center gap-0.5 overflow-x-auto bg-vs-editor px-3 text-[12px] whitespace-nowrap text-vs-dim [&::-webkit-scrollbar]:hidden">
      {ws && (
        <>
          <button className="hover:text-vs-fg" onClick={() => A.showSidebar("explorer")}>
            {basename(ws)}
          </button>
          <ChevronRight size={12} className="opacity-60" />
        </>
      )}
      {parts.map((p, i) => {
        acc = acc === "/" ? "/" + p : acc + "/" + p;
        const last = i === parts.length - 1;
        const here = acc;
        return (
          <span key={here} className="flex items-center gap-1">
            {last && <FileIcon path={path} size={14} />}
            <button className={last ? "text-vs-fg" : "hover:text-vs-fg"} onClick={() => !last && (A.showSidebar("explorer"), A.activateTab(path))}>
              {p}
            </button>
            {!last && <ChevronRight size={12} className="opacity-60" />}
          </span>
        );
      })}
      {!ws && <span>{dirname(path)}</span>}
    </div>
  );
}

function Empty() {
  const items: [string, string][] = [
    ["Command Palette", "Mod+Shift+P"],
    ["Buka File", "Mod+P"],
    ["Cari di Project", "Mod+Shift+F"],
    ["Terminal", "Ctrl+`"],
  ];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 bg-vs-editor text-vs-dim select-none">
      <div className="text-[64px] leading-none font-thin opacity-30">{"</>"}</div>
      <table>
        <tbody>
          {items.map(([l, k]) => (
            <tr key={l}>
              <td className="py-1 pr-6 text-right">{l}</td>
              <td>
                <kbd>{fmtShortcut(k)}</kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EditorArea() {
  const active = useStore((s) => s.active);
  const hasPreview = useStore((s) => !!s.previewPath);
  const isFile = !!active && !A.isVirtual(active);

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Tabs />
        {isFile && <Breadcrumbs path={active!} />}
        <div className="relative flex min-h-0 flex-1 flex-col bg-vs-editor">
          <Editor />
          {active === "adcode://welcome" && <div className="absolute inset-0"><Welcome /></div>}
          {active === "adcode://settings" && <div className="absolute inset-0"><SettingsView /></div>}
          {!active && <div className="absolute inset-0"><Empty /></div>}
        </div>
      </div>
      {hasPreview && <Preview />}
    </div>
  );
}
