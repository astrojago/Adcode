import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useStore, setState, getState } from "../lib/store";
import { createEditorState, dynamicEffects, editorApi } from "../lib/editor";
import { vfs } from "../lib/vfs";
import { consumePendingGoto, isVirtual, markDirty, scheduleAutoSave } from "../lib/actions";
import { gotoLine } from "../lib/editor";
import { Minimap } from "./Minimap";

function listenersFor(path: string) {
  return EditorView.updateListener.of((u) => {
    if (editorApi.currentPath !== path) return;
    editorApi.states.set(path, u.state);
    if (u.docChanged) {
      const saved = editorApi.saved.get(path);
      markDirty(path, saved ? !u.state.doc.eq(saved) : true);
      scheduleAutoSave(path);
    }
    if (u.docChanged || u.selectionSet) {
      const sel = u.state.selection.main;
      const line = u.state.doc.lineAt(sel.head);
      const c = getState().cursor;
      const next = { line: line.number, col: sel.head - line.from + 1, sel: Math.abs(sel.to - sel.from), lines: u.state.doc.lines };
      if (c.line !== next.line || c.col !== next.col || c.sel !== next.sel || c.lines !== next.lines) setState({ cursor: next });
    }
    if (u.docChanged || u.viewportChanged || u.geometryChanged) editorApi.ticks.forEach((f) => f());
  });
}

export function Editor() {
  const host = useRef<HTMLDivElement>(null);
  const active = useStore((s) => s.active);
  const settings = useStore((s) => s.settings);
  const isFile = !!active && !isVirtual(active);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // buat view sekali
  useEffect(() => {
    const view = new EditorView({ state: EditorState.create({ doc: "" }), parent: host.current! });
    editorApi.view = view;
    editorApi.appKeys = { gotoLine: () => setState({ palette: { mode: "line" } }) };
    return () => {
      view.destroy();
      editorApi.view = null;
    };
  }, []);

  const activate = (path: string, forceReload = false) => {
    const view = editorApi.view;
    if (!view) return;
    const s = settingsRef.current;
    if (forceReload) {
      editorApi.states.delete(path);
      editorApi.saved.delete(path);
    }
    editorApi.currentPath = path;
    let st = editorApi.states.get(path);
    if (!st) {
      const content = vfs.read(path) ?? "";
      st = createEditorState(path, content, s, listenersFor(path));
      editorApi.states.set(path, st);
      editorApi.saved.set(path, st.doc);
    }
    view.setState(st);
    view.dispatch({ effects: dynamicEffects(path, s) });
    const sc = editorApi.scroll.get(path);
    if (sc) requestAnimationFrame(() => (view.scrollDOM.scrollTop = sc));
    const sel = st.selection.main;
    const line = st.doc.lineAt(sel.head);
    setState({ cursor: { line: line.number, col: sel.head - line.from + 1, sel: Math.abs(sel.to - sel.from), lines: st.doc.lines } });
    editorApi.ticks.forEach((f) => f());
  };

  // ganti tab
  useEffect(() => {
    const view = editorApi.view;
    if (!view) return;
    const prev = editorApi.currentPath;
    if (prev && editorApi.states.has(prev)) editorApi.scroll.set(prev, view.scrollDOM.scrollTop);
    if (active && !isVirtual(active) && vfs.isFile(active)) {
      activate(active);
      consumePendingGoto(active);
      if (!window.matchMedia("(pointer: coarse)").matches) view.focus();
    } else {
      editorApi.currentPath = null;
    }
    editorApi.reload = (p) => {
      if (editorApi.currentPath === p) activate(p, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // settings berubah
  useEffect(() => {
    const view = editorApi.view;
    const p = editorApi.currentPath;
    if (view && p) {
      view.dispatch({ effects: dynamicEffects(p, settings) });
      view.requestMeasure();
    }
    if (!settings.lint) setState({ diagnostics: {} });
  }, [settings]);

  return (
    <div className={isFile ? "flex min-h-0 flex-1" : "hidden"}>
      <div ref={host} className="min-w-0 flex-1 overflow-hidden" style={{ fontSize: settings.fontSize }} />
      {settings.minimap && isFile && <Minimap />}
    </div>
  );
}

export { gotoLine };
