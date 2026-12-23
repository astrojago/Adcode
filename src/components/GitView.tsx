import { useMemo, useState } from "react";
import { Check, GitBranch, Undo2, FileText, RefreshCw } from "lucide-react";
import { useStore, setState, toast } from "../lib/store";
import { vfs, useVfs } from "../lib/vfs";
import * as git from "../lib/git";
import * as A from "../lib/actions";
import { basename, dirname, join } from "../lib/path";
import { FileIcon } from "./FileIcon";

const COLORS = { M: "#e2c08d", U: "#73c991", D: "#c74e39" } as const;
const LABEL = { M: "Modified", U: "Untracked", D: "Deleted" } as const;

export function GitView() {
  const ws = useStore((s) => s.workspace);
  const gv = git.useGitVersion();
  const [msg, setMsg] = useState("");
  const ver = vfs.getVersion();
  useVfs();
  const changes = useMemo(() => (ws ? git.status(ws) : []), [ws, gv, ver]);
  const log = useMemo(() => (ws ? git.logOf(ws) : []), [ws, gv]);

  if (!ws) return <div className="p-4 text-vs-dim">Buka project untuk memakai Source Control.</div>;

  if (!git.isRepo(ws))
    return (
      <div className="flex flex-col gap-3 p-4">
        <p className="text-vs-dim">Project ini belum menjadi repository. Inisialisasi untuk melacak perubahan, membandingkan diff, dan membuat commit — semuanya lokal dan ringan.</p>
        <button className="vs-btn" onClick={() => git.initRepo(ws)}>
          Initialize Repository
        </button>
      </div>
    );

  const doCommit = () => {
    if (!msg.trim()) return toast("Tulis pesan commit", "err");
    A.saveAll();
    try {
      const n = git.commit(ws, msg.trim());
      setMsg("");
      toast(`Commit berhasil (${n} perubahan)`, "ok");
    } catch (e) {
      toast(String((e as Error).message), "err");
    }
  };

  const discard = async (rel: string) => {
    if ((await A.askConfirm({ title: "Buang perubahan", message: `Kembalikan '${rel}' ke versi commit terakhir?`, okLabel: "Buang", danger: true })) === "ok") git.discard(ws, rel);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="space-y-2 px-3 pb-3">
        <div className="flex items-center gap-1.5 text-[12px] text-vs-dim">
          <GitBranch size={14} /> {git.branchOf(ws)}
          <button title="Segarkan" className="ml-auto rounded p-1 hover:bg-vs-hover" onClick={() => git.refreshGit()}>
            <RefreshCw size={13} />
          </button>
        </div>
        <textarea
          className="vs-input !h-16 resize-none"
          placeholder="Pesan commit (Ctrl+Enter)"
          value={msg}
          onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && doCommit()}
        />
        <button className="vs-btn flex w-full items-center justify-center gap-1.5" disabled={!changes.length} style={{ opacity: changes.length ? 1 : 0.5 }} onClick={doCommit}>
          <Check size={15} /> Commit ({changes.length})
        </button>
      </div>

      <div className="flex h-[22px] items-center px-3 text-[11px] font-bold tracking-wide uppercase">
        Changes <span className="ml-2 rounded-full bg-[#4d4d4d] px-1.5 text-[10px] leading-4 text-white">{changes.length}</span>
      </div>
      {changes.length === 0 && <div className="px-4 py-2 text-vs-dim">Tidak ada perubahan.</div>}
      {changes.map((c) => {
        const full = join(ws, c.rel);
        return (
          <div key={c.rel} className="group flex h-[24px] cursor-pointer items-center gap-1.5 pr-2 pl-4 hover:bg-vs-hover" onClick={() => setState({ diffPath: c.rel })} title={`${LABEL[c.status]} — klik untuk melihat diff`}>
            <FileIcon path={c.rel} size={14} />
            <span className="truncate" style={{ color: COLORS[c.status] }}>
              {basename(c.rel)}
            </span>
            <span className="truncate text-[11px] text-vs-dim">{dirname(c.rel) !== "/" ? dirname(c.rel) : ""}</span>
            <span className="flex-1" />
            {c.status !== "D" && (
              <button title="Buka file" className="hidden rounded p-0.5 group-hover:block hover:bg-[#ffffff1f]" onClick={(e) => (e.stopPropagation(), A.openFile(full))}>
                <FileText size={13} />
              </button>
            )}
            <button title="Buang perubahan" className="hidden rounded p-0.5 group-hover:block hover:bg-[#ffffff1f]" onClick={(e) => (e.stopPropagation(), discard(c.rel))}>
              <Undo2 size={13} />
            </button>
            <span className="w-3 text-center text-[11px] font-semibold" style={{ color: COLORS[c.status] }}>
              {c.status}
            </span>
          </div>
        );
      })}

      <div className="mt-3 flex h-[22px] items-center px-3 text-[11px] font-bold tracking-wide uppercase">Riwayat</div>
      {log.map((c) => (
        <div key={c.id} className="px-4 py-1">
          <div className="truncate">{c.msg}</div>
          <div className="text-[11px] text-vs-dim">
            {c.id} · {c.changed} file · {new Date(c.time).toLocaleString()}
          </div>
        </div>
      ))}
    </div>
  );
}
