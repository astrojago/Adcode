import { GitBranch, XCircle, AlertTriangle, Bell, Sun, Moon, Cpu } from "lucide-react";
import { useStore } from "../lib/store";
import * as A from "../lib/actions";
import * as git from "../lib/git";
import { langFor } from "../lib/lang";
import { useVfs } from "../lib/vfs";

export function StatusBar() {
  const cursor = useStore((s) => s.cursor);
  const active = useStore((s) => s.active);
  const ws = useStore((s) => s.workspace);
  const diags = useStore((s) => s.diagnostics);
  const settings = useStore((s) => s.settings);
  const native = useStore((s) => s.nativeMode);
  const running = useStore((s) => s.running);
  const dirty = useStore((s) => s.dirty);
  git.useGitVersion();
  useVfs();

  let errs = 0;
  let warns = 0;
  for (const l of Object.values(diags)) for (const d of l ?? []) d.severity === "error" ? errs++ : d.severity === "warning" && warns++;
  const isFile = !!active && !A.isVirtual(active);
  const branch = ws ? git.branchOf(ws) : null;
  const nChanges = ws && branch ? git.status(ws).length : 0;
  const B = "flex h-full items-center gap-1 px-2 hover:bg-[#ffffff2b]";

  return (
    <footer className={`flex h-[22px] shrink-0 items-center text-[12px] text-white select-none ${ws ? "bg-vs-status" : "bg-[#68217a]"}`}>
      {branch ? (
        <button className={B} onClick={() => A.showSidebar("git")} title="Source Control">
          <GitBranch size={13} /> {branch}
          {nChanges > 0 ? ` ●${nChanges}` : ""}
        </button>
      ) : (
        <button className={B} onClick={() => (ws ? A.showSidebar("git") : A.openPalette("projects"))}>
          {ws ? "Init Git" : "Tanpa Project"}
        </button>
      )}
      <button className={B} onClick={() => A.openPanel("problems")} title="Problems">
        <XCircle size={13} /> {errs} <AlertTriangle size={13} className="ml-1" /> {warns}
      </button>
      {running && <span className="px-2">⏵ Berjalan…</span>}
      {Object.keys(dirty).length > 0 && <span className="hidden px-2 sm:inline">● {Object.keys(dirty).length} belum disimpan</span>}
      <span className="flex-1" />
      {isFile && (
        <>
          <button className={B} onClick={() => A.openPalette("line")} title="Ke baris (Ctrl+G)">
            Ln {cursor.line}, Col {cursor.col}
            {cursor.sel ? ` (${cursor.sel} dipilih)` : ""}
          </button>
          <button className={`${B} hidden sm:flex`} onClick={() => A.openFile("adcode://settings")}>
            Spasi: {settings.tabSize}
          </button>
          <span className="hidden px-2 sm:inline">UTF-8</span>
          <span className="hidden px-2 sm:inline">LF</span>
          <button className={B} onClick={() => A.openPalette("commands", "")}>
            {langFor(active!).label}
          </button>
        </>
      )}
      {native && (
        <span className={`${B} hover:!bg-transparent`} title="Backend Rust (Tauri) aktif">
          <Cpu size={13} /> Rust
        </span>
      )}
      <button className={B} title="Ganti tema" onClick={() => A.updateSettings({ theme: settings.theme === "dark" ? "light" : "dark" })}>
        {settings.theme === "dark" ? <Moon size={13} /> : <Sun size={13} />}
      </button>
      <Bell size={13} className="mx-2 hidden sm:block" />
    </footer>
  );
}
