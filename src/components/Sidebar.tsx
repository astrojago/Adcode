import { useRef, useState } from "react";
import { useStore, setState } from "../lib/store";
import { Explorer } from "./Explorer";
import { SearchView } from "./SearchView";
import { GitView } from "./GitView";

const TITLES = { explorer: "Explorer", search: "Cari", git: "Source Control" } as const;
const W_KEY = "adcode.sidebarW";

export function Sidebar() {
  const view = useStore((s) => s.sidebarView);
  const [w, setW] = useState(() => Number(localStorage.getItem(W_KEY)) || 260);
  const drag = useRef(false);
  if (!view) return null;

  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const nw = Math.max(170, Math.min(560, e.clientX - 48));
    setW(nw);
  };

  return (
    <>
      <div className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setState({ sidebarView: null })} />
      <aside
        className="anim-slide fixed top-[30px] bottom-0 left-12 z-30 flex flex-col border-r border-vs-border bg-vs-sidebar shadow-2xl md:static md:z-auto md:shadow-none"
        style={{ width: window.innerWidth < 768 ? "min(86vw, 340px)" : w }}
      >
        <div className="flex h-[35px] shrink-0 items-center px-5 text-[11px] tracking-wide uppercase">{TITLES[view]}</div>
        <div className="flex min-h-0 flex-1 flex-col">
          {view === "explorer" && <Explorer />}
          {view === "search" && <SearchView />}
          {view === "git" && <GitView />}
        </div>
        <div
          className="absolute top-0 -right-[2px] bottom-0 hidden w-[4px] cursor-col-resize hover:bg-[#007fd4] md:block"
          onPointerDown={(e) => {
            drag.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={onMove}
          onPointerUp={() => {
            drag.current = false;
            localStorage.setItem(W_KEY, String(w));
          }}
        />
      </aside>
    </>
  );
}
