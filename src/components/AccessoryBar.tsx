import { cursorCharLeft, cursorCharRight, indentMore, indentLess, undo, redo, toggleComment, copyLineDown } from "@codemirror/commands";
import { editorApi, insertText } from "../lib/editor";
import { useStore } from "../lib/store";
import * as A from "../lib/actions";

const KEYS = ["{", "}", "(", ")", "[", "]", ";", "=", "<", ">", '"', "'", "`", "/", "_", ":", "$", "#", "&", "|", "!", "\\"];

/** Baris tombol pintas untuk layar sentuh — mempertahankan fokus editor. */
export function AccessoryBar() {
  const active = useStore((s) => s.active);
  const isFile = !!active && !A.isVirtual(active);
  if (!isFile) return null;
  const run = (fn: (v: NonNullable<typeof editorApi.view>) => unknown) => () => {
    const v = editorApi.view;
    if (v) {
      fn(v);
      v.focus();
    }
  };
  const B = ({ children, onClick, title }: { children: React.ReactNode; onClick: () => void; title?: string }) => (
    <button
      title={title}
      className="h-8 min-w-9 shrink-0 rounded bg-vs-btn2 px-2.5 font-mono text-[13px] active:bg-vs-active"
      onPointerDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
  return (
    <div className="flex shrink-0 gap-1 overflow-x-auto border-t border-vs-border bg-vs-sidebar px-1.5 py-1 [&::-webkit-scrollbar]:hidden [@media(hover:hover)_and_(pointer:fine)]:hidden">
      <B onClick={run((v) => indentMore(v))}>Tab</B>
      <B onClick={run((v) => indentLess(v))}>⇤</B>
      {KEYS.map((k) => (
        <B key={k} onClick={() => insertText(k)}>
          {k}
        </B>
      ))}
      <B onClick={run((v) => cursorCharLeft(v))}>←</B>
      <B onClick={run((v) => cursorCharRight(v))}>→</B>
      <B title="Komentar" onClick={run((v) => toggleComment(v))}>
        //
      </B>
      <B title="Duplikat baris" onClick={run((v) => copyLineDown(v))}>
        Dup
      </B>
      <B onClick={run((v) => undo(v))}>↶</B>
      <B onClick={run((v) => redo(v))}>↷</B>
      <B onClick={() => A.saveActive()}>💾</B>
    </div>
  );
}
