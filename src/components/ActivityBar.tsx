import { Files, Search, GitBranch, Settings, Terminal, UserCircle } from "lucide-react";
import { useStore } from "../lib/store";
import * as A from "../lib/actions";
import * as git from "../lib/git";
import { vfs, useVfs } from "../lib/vfs";
import { useMemo } from "react";

export function ActivityBar() {
  const view = useStore((s) => s.sidebarView);
  const ws = useStore((s) => s.workspace);
  const panel = useStore((s) => s.panel);
  const gv = git.useGitVersion();
  const ver = vfs.getVersion();
  useVfs();
  const changes = useMemo(() => (ws && git.isRepo(ws) ? git.status(ws).length : 0), [ws, gv, ver]);

  const Btn = ({ id, icon, title, badge }: { id: "explorer" | "search" | "git"; icon: React.ReactNode; title: string; badge?: number }) => (
    <button
      title={title}
      aria-label={title}
      onClick={() => A.toggleSidebar(id)}
      className={`relative flex h-12 w-12 items-center justify-center ${view === id ? "text-[var(--vs-activity-fg)] before:absolute before:inset-y-0 before:left-0 before:w-[2px] before:bg-[var(--vs-activity-fg)]" : "text-[var(--vs-activity-dim)] hover:text-[var(--vs-activity-fg)]"}`}
    >
      {icon}
      {!!badge && <span className="absolute right-2 bottom-2 min-w-4 rounded-full bg-[#007acc] px-1 text-center text-[9px] leading-4 font-bold text-white">{badge > 99 ? "99+" : badge}</span>}
    </button>
  );

  return (
    <nav className="z-30 flex w-12 shrink-0 flex-col bg-vs-activity">
      <Btn id="explorer" icon={<Files size={24} strokeWidth={1.5} />} title="Explorer (Ctrl+Shift+E)" />
      <Btn id="search" icon={<Search size={24} strokeWidth={1.5} />} title="Cari (Ctrl+Shift+F)" />
      <Btn id="git" icon={<GitBranch size={24} strokeWidth={1.5} />} title="Source Control (Ctrl+Shift+G)" badge={changes} />
      <button
        title="Terminal (Ctrl+`)"
        onClick={() => A.togglePanel("terminal")}
        className={`flex h-12 w-12 items-center justify-center ${panel === "terminal" ? "text-[var(--vs-activity-fg)]" : "text-[var(--vs-activity-dim)] hover:text-[var(--vs-activity-fg)]"}`}
      >
        <Terminal size={22} strokeWidth={1.5} />
      </button>
      <div className="flex-1" />
      <button title="Beranda" onClick={() => A.openFile("adcode://welcome")} className="flex h-12 w-12 items-center justify-center text-[var(--vs-activity-dim)] hover:text-[var(--vs-activity-fg)]">
        <UserCircle size={24} strokeWidth={1.5} />
      </button>
      <button title="Settings (Ctrl+,)" onClick={() => A.openFile("adcode://settings")} className="flex h-12 w-12 items-center justify-center text-[var(--vs-activity-dim)] hover:text-[var(--vs-activity-fg)]">
        <Settings size={24} strokeWidth={1.5} />
      </button>
    </nav>
  );
}
