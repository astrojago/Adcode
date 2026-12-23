import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import type { Extension } from "@codemirror/state";

const darkHL = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: "#569cd6" },
  { tag: [t.definitionKeyword, t.modifier], color: "#569cd6" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#ce9178" },
  { tag: [t.number, t.bool, t.null], color: "#b5cea8" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#6a9955", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#dcdcaa" },
  { tag: [t.typeName, t.className, t.namespace], color: "#4ec9b0" },
  { tag: [t.variableName, t.name], color: "#9cdcfe" },
  { tag: [t.propertyName, t.attributeName], color: "#9cdcfe" },
  { tag: [t.definition(t.variableName)], color: "#4fc1ff" },
  { tag: [t.tagName], color: "#569cd6" },
  { tag: [t.angleBracket, t.punctuation, t.separator, t.bracket], color: "#cccccc" },
  { tag: [t.operator], color: "#d4d4d4" },
  { tag: [t.meta, t.processingInstruction, t.annotation], color: "#c586c0" },
  { tag: [t.atom, t.self, t.constant(t.variableName)], color: "#4fc1ff" },
  { tag: t.heading, color: "#569cd6", fontWeight: "bold" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "bold" },
  { tag: t.link, color: "#3794ff", textDecoration: "underline" },
  { tag: t.url, color: "#3794ff" },
  { tag: t.invalid, color: "#f44747" },
]);

const lightHL = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: "#0000ff" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#a31515" },
  { tag: [t.number, t.bool, t.null], color: "#098658" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#008000", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#795e26" },
  { tag: [t.typeName, t.className, t.namespace], color: "#267f99" },
  { tag: [t.variableName, t.name], color: "#001080" },
  { tag: [t.propertyName, t.attributeName], color: "#001080" },
  { tag: [t.definition(t.variableName)], color: "#0070c1" },
  { tag: [t.tagName], color: "#800000" },
  { tag: [t.angleBracket, t.punctuation, t.separator, t.bracket], color: "#333333" },
  { tag: [t.meta, t.processingInstruction, t.annotation], color: "#af00db" },
  { tag: [t.atom, t.self, t.constant(t.variableName)], color: "#0070c1" },
  { tag: t.heading, color: "#800000", fontWeight: "bold" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "bold" },
  { tag: t.link, color: "#0066cc", textDecoration: "underline" },
  { tag: t.invalid, color: "#cd3131" },
]);

// Warna UI memakai CSS variable sehingga ganti tema = ganti atribut data-theme saja.
const base = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--vs-editor-bg)", color: "var(--vs-editor-fg)" },
  ".cm-scroller": { fontFamily: "var(--vs-mono)", lineHeight: "1.55", overflow: "auto" },
  ".cm-content": { caretColor: "var(--vs-caret)", padding: "4px 0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--vs-caret)", borderLeftWidth: "2px" },
  "&.cm-focused": { outline: "none" },
  ".cm-gutters": { backgroundColor: "var(--vs-editor-bg)", color: "var(--vs-gutter-fg)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 14px 0 18px", minWidth: "3ch" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--vs-gutter-active)" },
  ".cm-activeLine": { backgroundColor: "var(--vs-line-hl)" },
  ".cm-selectionBackground": { backgroundColor: "var(--vs-selection) !important" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": { backgroundColor: "var(--vs-selection) !important" },
  ".cm-selectionMatch": { backgroundColor: "var(--vs-match)" },
  ".cm-matchingBracket": { backgroundColor: "var(--vs-bracket-bg)", outline: "1px solid var(--vs-bracket-border)", color: "inherit !important" },
  ".cm-nonmatchingBracket": { color: "#f44747 !important" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--vs-match)", border: "none", color: "var(--vs-fg-dim)", padding: "0 6px", borderRadius: "3px" },
  ".cm-foldGutter span": { cursor: "pointer", opacity: "0", transition: "opacity .15s" },
  ".cm-gutters:hover .cm-foldGutter span": { opacity: "1" },
  ".cm-tooltip": { backgroundColor: "var(--vs-widget-bg)", border: "1px solid var(--vs-border)", color: "var(--vs-fg)", borderRadius: "4px", boxShadow: "0 4px 14px rgba(0,0,0,.35)" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--vs-mono)", fontSize: "12.5px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--vs-list-active)", color: "var(--vs-list-active-fg)" },
  ".cm-tooltip-lint": { padding: "4px 8px" },
  ".cm-panels": { backgroundColor: "var(--vs-widget-bg)", color: "var(--vs-fg)", borderColor: "var(--vs-border)" },
  ".cm-panels-top": { borderBottom: "1px solid var(--vs-border)" },
  ".cm-panels input, .cm-panels button, .cm-panels label": { fontSize: "12px" },
  ".cm-panels input[type=text], .cm-panels input:not([type])": { backgroundColor: "var(--vs-input-bg)", color: "var(--vs-fg)", border: "1px solid var(--vs-border)", borderRadius: "3px", padding: "3px 6px", margin: "2px 4px 2px 0" },
  ".cm-panels button": { backgroundColor: "var(--vs-btn-secondary)", color: "var(--vs-fg)", border: "none", borderRadius: "3px", padding: "3px 8px", margin: "2px 4px 2px 0", cursor: "pointer", backgroundImage: "none" },
  ".cm-panels button:hover": { backgroundColor: "var(--vs-list-hover)" },
  ".cm-searchMatch": { backgroundColor: "var(--vs-find-match)", outline: "1px solid var(--vs-find-border)" },
  ".cm-searchMatch-selected": { backgroundColor: "var(--vs-find-active)" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy #f14c4c", textUnderlineOffset: "3px" },
  ".cm-lintRange-warning": { backgroundImage: "none", textDecoration: "underline wavy #cca700", textUnderlineOffset: "3px" },
  ".cm-gutter-lint": { width: "14px" },
  ".cm-highlightSpace": { backgroundImage: "radial-gradient(circle at 50% 55%, var(--vs-gutter-fg) 8%, transparent 9%)", backgroundSize: "1ch 100%" },
  ".cm-line.cm-flash": { animation: "vsflash 1.2s ease-out" },
});

export function themeExtension(theme: "dark" | "light"): Extension {
  return [base, syntaxHighlighting(theme === "dark" ? darkHL : lightHL), EditorView.darkTheme.of(theme === "dark")];
}
