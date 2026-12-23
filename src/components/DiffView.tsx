import { useMemo } from "react";
import { X } from "lucide-react";
import { useStore, setState } from "../lib/store";
import { vfs, useVfs } from "../lib/vfs";
import * as git from "../lib/git";
import * as A from "../lib/actions";
import { join } from "../lib/path";

export function DiffView() {
  const rel = useStore((s) => s.diffPath);
  const ws = useStore((s) => s.workspace);
  useVfs();
  const lines = useMemo(() => {
    if (!rel || !ws) return [];
    const a = git.headContent(ws, rel) ?? "";
    const b = A.currentText(join(ws, rel)) ?? "";
    return git.diffLines(a, b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rel, ws, vfs.getVersion()]);
  if (!rel || !ws) return null;

  // sembunyikan baris konteks yang jauh dari perubahan
  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (l.t !== " ") for (let k = i - 3; k <= i + 3; k++) keep.add(k);
  });
  const rows: React.ReactNode[] = [];
  let skipped = 0;
  lines.forEach((l, i) => {
    if (!keep.has(i)) {
      skipped++;
      return;
    }
    if (skipped) {
      rows.push(
        <div key={"s" + i} className="bg-[#264f7833] px-3 text-center text-[11px] text-vs-dim">
          ⋯ {skipped} baris tidak berubah ⋯
        </div>,
      );
      skipped = 0;
    }
    rows.push(
      <div key={i} className={`flex ${l.t === "+" ? "bg-[#2ea04326]" : l.t === "-" ? "bg-[#f8514926]" : ""}`}>
        <span className="w-10 shrink-0 pr-2 text-right text-vs-dim select-none">{l.a ?? ""}</span>
        <span className="w-10 shrink-0 pr-2 text-right text-vs-dim select-none">{l.b ?? ""}</span>
        <span className={`w-4 shrink-0 select-none ${l.t === "+" ? "text-[#3fb950]" : l.t === "-" ? "text-[#f85149]" : ""}`}>{l.t}</span>
        <span className="whitespace-pre">{l.text || " "}</span>
      </div>,
    );
  });
  const changed = lines.some((l) => l.t !== " ");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={() => setState({ diffPath: null })}>
      <div className="anim-pop flex max-h-[85vh] w-full max-w-[900px] flex-col rounded-md border border-vs-border bg-vs-widget shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-vs-border px-3">
          <span className="truncate font-semibold">{rel}</span>
          <span className="text-[12px] text-vs-dim">HEAD ↔ Working Tree</span>
          <span className="flex-1" />
          <button className="rounded p-1 hover:bg-vs-hover" onClick={() => A.openFile(join(ws, rel))}>
            Buka
          </button>
          <button className="rounded p-1 hover:bg-vs-hover" onClick={() => setState({ diffPath: null })}>
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-2 font-mono text-[12.5px] leading-[1.5]">
          {changed ? rows : <div className="p-4 text-vs-dim">Tidak ada perbedaan.</div>}
        </div>
      </div>
    </div>
  );
}
