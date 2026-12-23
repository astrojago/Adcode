import { FilePlus2, FolderOpen, FolderPlus, FileArchive, Settings, Terminal, Trash2, HardDrive } from "lucide-react";
import { useStore } from "../lib/store";
import { vfs, useVfs } from "../lib/vfs";
import * as A from "../lib/actions";
import { isNative } from "../lib/native";
import { fmtShortcut } from "../lib/commands";
import { basename } from "../lib/path";

function Link({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center gap-2.5 py-1 text-left text-[#3794ff] hover:underline">
      {icon}
      <span>{label}</span>
    </button>
  );
}

const TIPS: [string, string][] = [
  ["Command Palette", "Mod+Shift+P"],
  ["Buka File Cepat", "Mod+P"],
  ["Cari di Project", "Mod+Shift+F"],
  ["Toggle Terminal", "Ctrl+`"],
  ["Jalankan File", "F5"],
  ["Ke Baris", "Mod+G"],
  ["Komentar Baris", "Mod+/"],
  ["Toggle Sidebar", "Mod+B"],
];

export function Welcome() {
  const ws = useStore((s) => s.workspace);
  useVfs();
  const dirs = [...vfs.list("/"), ...(vfs.isDir("/native") ? vfs.list("/native") : [])].filter((e) => e.isDir && e.path !== "/native");

  return (
    <div className="h-full overflow-auto bg-vs-editor">
      <div className="mx-auto max-w-[900px] px-6 py-10 md:px-12 md:py-14">
        <h1 className="text-[28px] font-light text-[var(--vs-editor-fg)]">
          Ad<span className="font-semibold text-[#3794ff]">Code</span>
        </h1>
        <p className="mt-1 text-[15px] text-vs-dim italic">Editor kode ringan ala VS Code — Rust di belakang, CodeMirror di depan</p>

        <div className="mt-8 grid gap-10 md:grid-cols-2">
          <div>
            <h2 className="mb-2 text-[18px] font-normal text-[var(--vs-editor-fg)]">Mulai</h2>
            <div className="flex flex-col">
              <Link icon={<FilePlus2 size={16} />} label="File Baru…" onClick={() => A.newFile()} />
              <Link icon={<FolderPlus size={16} />} label="Project Baru…" onClick={() => A.newProject()} />
              <Link icon={<FolderOpen size={16} />} label="Buka Project…" onClick={() => A.openPalette("projects")} />
              <Link icon={<FileArchive size={16} />} label="Impor ZIP…" onClick={() => A.doImportZip()} />
              {isNative() && <Link icon={<HardDrive size={16} />} label="Buka Folder dari Disk (Rust)…" onClick={() => A.openNativeFolder()} />}
              <Link icon={<Terminal size={16} />} label="Buka Terminal" onClick={() => A.openPanel("terminal")} />
              <Link icon={<Settings size={16} />} label="Pengaturan Editor" onClick={() => A.openFile("adcode://settings")} />
            </div>

            <h2 className="mt-8 mb-2 text-[18px] font-normal text-[var(--vs-editor-fg)]">Project</h2>
            {dirs.length === 0 && <p className="text-vs-dim">Belum ada project.</p>}
            <div className="flex flex-col">
              {dirs.map((d) => (
                <div key={d.path} className="group flex items-center gap-2">
                  <button onClick={() => A.openWorkspace(d.path)} className="flex min-w-0 items-baseline gap-3 py-1 text-left text-[#3794ff] hover:underline">
                    <span className={`truncate ${ws === d.path ? "font-semibold" : ""}`}>{d.name}</span>
                    <span className="truncate text-[12px] text-vs-dim">{d.path}</span>
                  </button>
                  <button
                    title="Hapus project"
                    className="ml-auto rounded p-1 text-vs-dim opacity-0 group-hover:opacity-100 hover:bg-vs-hover hover:text-vs-err"
                    onClick={() => A.deleteEntry(d.path)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-[18px] font-normal text-[var(--vs-editor-fg)]">Shortcut Penting</h2>
            <table className="w-full">
              <tbody>
                {TIPS.map(([l, k]) => (
                  <tr key={l} className="border-b border-vs-border/60">
                    <td className="py-1.5">{l}</td>
                    <td className="py-1.5 text-right">
                      <kbd>{fmtShortcut(k)}</kbd>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h2 className="mt-8 mb-2 text-[18px] font-normal text-[var(--vs-editor-fg)]">Kenapa ringan?</h2>
            <ul className="list-disc space-y-1 pl-5 text-vs-dim">
              <li>CodeMirror 6 — tanpa Monaco (±5 MB lebih hemat)</li>
              <li>Satu file HTML, tanpa library UI/state besar</li>
              <li>Minimap, git, terminal, & ZIP ditulis sendiri</li>
              <li>Backend Tauri (Rust) untuk akses disk & shell asli</li>
            </ul>
            {ws && <p className="mt-6 text-[12px] text-vs-dim">Project aktif: {basename(ws)}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
