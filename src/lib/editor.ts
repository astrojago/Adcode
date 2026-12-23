import { Compartment, EditorState, Prec, Text, type Extension } from "@codemirror/state";
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars, highlightWhitespace,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxTree, ensureSyntaxTree } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { linter, lintGutter, lintKeymap, type Diagnostic } from "@codemirror/lint";
import { langFor } from "./lang";
import { themeExtension } from "./editorTheme";
import { getState, setState, type Diag, type Settings } from "./store";
import { extname } from "./path";

export const compartments = {
  lang: new Compartment(),
  theme: new Compartment(),
  wrap: new Compartment(),
  tab: new Compartment(),
  lint: new Compartment(),
  lines: new Compartment(),
  ws: new Compartment(),
};

/** Registry terpusat: satu EditorView, banyak EditorState (undo history tetap per-tab). */
export const editorApi = {
  view: null as EditorView | null,
  states: new Map<string, EditorState>(),
  saved: new Map<string, Text>(),
  appKeys: null as null | { gotoLine: () => void },
  currentPath: null as string | null,
  scroll: new Map<string, number>(),
  reload: null as null | ((path: string) => void),
  ticks: new Set<() => void>(),
};

// ---------- Linter ringan ----------
function lineCol(doc: Text, pos: number) {
  const l = doc.lineAt(Math.min(pos, doc.length));
  return { line: l.number, col: pos - l.from + 1 };
}

function jsonDiagnostics(doc: Text): Diagnostic[] {
  const text = doc.toString();
  if (!text.trim()) return [];
  try {
    JSON.parse(text);
    return [];
  } catch (e) {
    const msg = String((e as Error).message);
    let pos = 0;
    const p = /position (\d+)/.exec(msg);
    if (p) pos = Number(p[1]);
    else {
      const lc = /line (\d+) column (\d+)/.exec(msg);
      if (lc && lc[1] && doc.lines >= +lc[1]) pos = doc.line(+lc[1]).from + +lc[2] - 1;
    }
    pos = Math.min(pos, doc.length);
    return [{ from: pos, to: Math.min(pos + 1, doc.length), severity: "error", message: msg.replace(/^JSON\.parse: /, "") }];
  }
}

function lezerDiagnostics(state: EditorState): Diagnostic[] {
  if (state.doc.length > 300_000) return [];
  const tree = ensureSyntaxTree(state, state.doc.length, 150) ?? syntaxTree(state);
  const out: Diagnostic[] = [];
  tree.iterate({
    enter(n) {
      if (out.length >= 25) return false;
      if (n.type.isError) {
        const to = Math.max(n.to, Math.min(n.from + 1, state.doc.length));
        out.push({ from: n.from, to, severity: "error", message: "Kesalahan sintaks" });
        return false;
      }
    },
  });
  return out;
}

function makeLinter(path: string) {
  return linter(
    (view) => {
      const st = view.state;
      const diags = extname(path) === "json" ? jsonDiagnostics(st.doc) : lezerDiagnostics(st);
      const list: Diag[] = diags.map((d) => {
        const { line, col } = lineCol(st.doc, d.from);
        return { from: d.from, to: d.to, line, col, message: d.message, severity: d.severity as Diag["severity"] };
      });
      const cur = getState().diagnostics[path];
      if (list.length || (cur && cur.length)) setState((s) => ({ diagnostics: { ...s.diagnostics, [path]: list } }));
      return diags;
    },
    { delay: 450 },
  );
}

// ---------- Autocomplete: kata-kata dari dokumen ----------
function anyWord(ctx: CompletionContext) {
  const word = ctx.matchBefore(/[\w$-]{2,}/);
  if (!word || (word.from === word.to && !ctx.explicit)) return null;
  if (ctx.state.doc.length > 250_000) return null;
  const seen = new Set<string>();
  const re = /[A-Za-z_$][\w$-]{2,}/g;
  const text = ctx.state.doc.toString();
  const prefix = word.text.toLowerCase();
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && seen.size < 80) {
    if (m.index === word.from) continue;
    if (m[0].toLowerCase().startsWith(prefix) && m[0] !== word.text) seen.add(m[0]);
  }
  return { from: word.from, options: [...seen].map((label) => ({ label, type: "text" })), validFor: /^[\w$-]*$/ };
}

// ---------- Ekstensi dinamis (dari settings) ----------
export function langExt(path: string): Extension {
  return langFor(path).ext?.() ?? [];
}
export function lintExt(path: string, on: boolean): Extension {
  return on ? [makeLinter(path), lintGutter()] : [];
}
export function dynamicEffects(path: string, s: Settings) {
  return [
    compartments.theme.reconfigure(themeExtension(s.theme)),
    compartments.wrap.reconfigure(s.wordWrap ? EditorView.lineWrapping : []),
    compartments.tab.reconfigure([EditorState.tabSize.of(s.tabSize), indentUnit.of(" ".repeat(s.tabSize))]),
    compartments.lint.reconfigure(lintExt(path, s.lint)),
    compartments.lines.reconfigure(s.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []),
    compartments.ws.reconfigure(s.renderWhitespace ? highlightWhitespace() : []),
  ];
}

export function createEditorState(path: string, doc: string, s: Settings, listeners: Extension): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      compartments.lines.of(s.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []),
      compartments.ws.of(s.renderWhitespace ? highlightWhitespace() : []),
      highlightSpecialChars(),
      history(),
      foldGutter({ openText: "⌄", closedText: "›" }),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ activateOnTyping: true, icons: false }),
      EditorState.languageData.of(() => [{ autocomplete: anyWord }]),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches({ minSelectionLength: 2 }),
      Prec.highest(keymap.of([{ key: "Mod-g", run: () => (editorApi.appKeys?.gotoLine(), true) }])),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        ...lintKeymap,
        indentWithTab,
      ]),
      compartments.lang.of(langExt(path)),
      compartments.theme.of(themeExtension(s.theme)),
      compartments.wrap.of(s.wordWrap ? EditorView.lineWrapping : []),
      compartments.tab.of([EditorState.tabSize.of(s.tabSize), indentUnit.of(" ".repeat(s.tabSize))]),
      compartments.lint.of(lintExt(path, s.lint)),
      listeners,
    ],
  });
}

export function gotoLine(line: number, col = 1, flash = true) {
  const v = editorApi.view;
  if (!v) return;
  const l = v.state.doc.line(Math.max(1, Math.min(line, v.state.doc.lines)));
  const pos = Math.min(l.from + Math.max(0, col - 1), l.to);
  v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
  v.focus();
  if (flash) {
    const el = v.domAtPos(pos).node as Node;
    const lineEl = (el.nodeType === 3 ? el.parentElement : (el as HTMLElement))?.closest(".cm-line");
    if (lineEl) {
      lineEl.classList.add("cm-flash");
      setTimeout(() => lineEl.classList.remove("cm-flash"), 1300);
    }
  }
}

export function insertText(text: string) {
  const v = editorApi.view;
  if (!v) return;
  v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input" });
  v.focus();
}
