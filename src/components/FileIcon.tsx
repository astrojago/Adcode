import { Folder, FolderOpen } from "lucide-react";
import { langFor, specialFileColor } from "../lib/lang";

export function FileIcon({ path, size = 16 }: { path: string; size?: number }) {
  const l = langFor(path);
  const color = specialFileColor(path) ?? l.color;
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center font-bold leading-none select-none"
      style={{ color, width: size, height: size, fontSize: l.badge.length > 2 ? 7 : l.badge.length > 1 ? 9 : 11, letterSpacing: "-0.03em" }}
    >
      {l.badge}
    </span>
  );
}

export function FolderIcon({ open, size = 16 }: { open?: boolean; size?: number }) {
  const C = open ? FolderOpen : Folder;
  return <C size={size} className="shrink-0 text-[#c09553]" strokeWidth={1.6} />;
}
