import type { Extension } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { cpp } from "@codemirror/lang-cpp";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { go } from "@codemirror/legacy-modes/mode/go";
import { java, kotlin, csharp, dart } from "@codemirror/legacy-modes/mode/clike";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { xml } from "@codemirror/legacy-modes/mode/xml";
import { basename, extname } from "./path";

export interface LangInfo {
  id: string;
  label: string;
  badge: string; // teks pendek untuk ikon
  color: string;
  ext?: () => Extension;
  line?: string; // token komentar baris
}

const legacy = (m: Parameters<typeof StreamLanguage.define>[0]) => () => StreamLanguage.define(m);

const L: Record<string, LangInfo> = {
  js: { id: "javascript", label: "JavaScript", badge: "JS", color: "#e5c07b", ext: () => javascript({ jsx: true }), line: "//" },
  ts: { id: "typescript", label: "TypeScript", badge: "TS", color: "#4fa3e0", ext: () => javascript({ typescript: true, jsx: true }), line: "//" },
  html: { id: "html", label: "HTML", badge: "<>", color: "#e5784a", ext: () => html() },
  css: { id: "css", label: "CSS", badge: "#", color: "#56a8f5", ext: () => css() },
  json: { id: "json", label: "JSON", badge: "{}", color: "#cbcb41", ext: () => json() },
  md: { id: "markdown", label: "Markdown", badge: "M↓", color: "#6bb3f0", ext: () => markdown() },
  py: { id: "python", label: "Python", badge: "PY", color: "#5aa9e6", ext: () => python(), line: "#" },
  rs: { id: "rust", label: "Rust", badge: "RS", color: "#e8845c", ext: () => rust(), line: "//" },
  cpp: { id: "cpp", label: "C/C++", badge: "C+", color: "#6c9ef8", ext: () => cpp(), line: "//" },
  sh: { id: "shell", label: "Shell", badge: "$", color: "#89d185", ext: legacy(shell), line: "#" },
  yaml: { id: "yaml", label: "YAML", badge: "Y", color: "#cb6b6b", ext: legacy(yaml), line: "#" },
  toml: { id: "toml", label: "TOML", badge: "T", color: "#b07a5c", ext: legacy(toml), line: "#" },
  go: { id: "go", label: "Go", badge: "GO", color: "#50c0d8", ext: legacy(go), line: "//" },
  java: { id: "java", label: "Java", badge: "J", color: "#e07a5f", ext: legacy(java), line: "//" },
  kt: { id: "kotlin", label: "Kotlin", badge: "KT", color: "#b085f5", ext: legacy(kotlin), line: "//" },
  cs: { id: "csharp", label: "C#", badge: "C#", color: "#8fbf7f", ext: legacy(csharp), line: "//" },
  dart: { id: "dart", label: "Dart", badge: "DT", color: "#4db6d0", ext: legacy(dart), line: "//" },
  rb: { id: "ruby", label: "Ruby", badge: "RB", color: "#d9534f", ext: legacy(ruby), line: "#" },
  lua: { id: "lua", label: "Lua", badge: "LU", color: "#5c8de0", ext: legacy(lua), line: "--" },
  sql: { id: "sql", label: "SQL", badge: "SQL", color: "#d8a657", ext: legacy(standardSQL), line: "--" },
  xml: { id: "xml", label: "XML", badge: "</>", color: "#8bb26a", ext: legacy(xml) },
  txt: { id: "plaintext", label: "Plain Text", badge: "≡", color: "#9da5b4" },
  lock: { id: "plaintext", label: "Lock", badge: "🔒", color: "#9da5b4" },
  img: { id: "image", label: "Image", badge: "▣", color: "#a074c4" },
};

const EXT_MAP: Record<string, string> = {
  js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "ts", tsx: "ts", mts: "ts",
  html: "html", htm: "html", vue: "html", svelte: "html",
  css: "css", scss: "css", less: "css",
  json: "json", jsonc: "json", webmanifest: "json",
  md: "md", markdown: "md",
  py: "py", pyw: "py",
  rs: "rs",
  c: "cpp", h: "cpp", cc: "cpp", cpp: "cpp", hpp: "cpp", cxx: "cpp",
  sh: "sh", bash: "sh", zsh: "sh",
  yml: "yaml", yaml: "yaml", toml: "toml", go: "go", java: "java",
  kt: "kt", kts: "kt", cs: "cs", dart: "dart", rb: "rb", lua: "lua", sql: "sql",
  xml: "xml", svg: "xml", xhtml: "xml", plist: "xml",
  lock: "lock", png: "img", jpg: "img", jpeg: "img", gif: "img", webp: "img", ico: "img",
};

const NAME_MAP: Record<string, string> = {
  dockerfile: "sh", makefile: "sh", ".gitignore": "txt", ".env": "sh", "cargo.lock": "lock",
};

export function langFor(path: string): LangInfo {
  const name = basename(path).toLowerCase();
  const key = NAME_MAP[name] ?? EXT_MAP[extname(path)] ?? "txt";
  return L[key];
}

export function specialFileColor(path: string): string | null {
  const n = basename(path).toLowerCase();
  if (n === "cargo.toml") return "#e8845c";
  if (n === "package.json") return "#89d185";
  if (n.startsWith("readme")) return "#6bb3f0";
  if (n.startsWith(".git")) return "#f05133";
  return null;
}

export const RUN_EXTS = new Set(["py", "js", "mjs", "ts", "rs", "c", "cpp", "sh", "bash", "go", "php", "rb", "lua", "java", "kt", "dart"]);

/** Perintah shell untuk menjalankan file (dipakai mode native / Termux). */
export function buildRunCommand(path: string, hasCargo: boolean): string {
  const q = `'${path.replace(/'/g, "'\\''")}'`;
  const out = '"${TMPDIR:-/tmp}/adcode_bin"';
  switch (extname(path)) {
    case "sh": case "bash": return `sh ${q}`;
    case "py": return `python3 ${q}`;
    case "js": case "mjs": return `node ${q}`;
    case "ts": return `npx tsx ${q}`;
    case "rs": return hasCargo ? "cargo run" : `rustc ${q} -o ${out} && ${out}`;
    case "c": return `gcc ${q} -o ${out} && ${out}`;
    case "cpp": return `g++ -std=c++17 ${q} -o ${out} && ${out}`;
    case "go": return `go run ${q}`;
    case "php": return `php ${q}`;
    case "rb": return `ruby ${q}`;
    case "lua": return `lua ${q}`;
    case "java": return `java ${q}`;
    case "dart": return `dart run ${q}`;
    default: return "";
  }
}

// ---------- Outline (simbol) berbasis regex: ringan, tanpa language server ----------
export interface Symbol {
  name: string;
  kind: string;
  line: number;
}

const SYMBOL_RES: Record<string, RegExp[]> = {
  rs: [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait|impl|mod|const|static|type)\s+([A-Za-z_][\w]*)/],
  py: [/^\s*(def|class)\s+([A-Za-z_]\w*)/],
  js: [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(function\*?|class)\s+([A-Za-z_$][\w$]*)/, /^\s*(?:export\s+)?(const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/],
  go: [/^\s*(func|type)\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/],
  java: [/^\s*(?:public|private|protected|static|final|abstract|\s)*(class|interface|enum)\s+([A-Za-z_]\w*)/],
  cpp: [/^\s*(class|struct|enum|namespace)\s+([A-Za-z_]\w*)/],
  md: [/^(#{1,6})\s+(.+?)\s*#*$/],
  css: [/^\s*([.#@][\w-]+[^{]*)\{/],
  html: [/^\s*<(h[1-6]|section|header|footer|main|nav|form|script|style)\b[^>]*?(?:id="([^"]+)")?[^>]*>/],
};

export function extractSymbols(path: string, text: string): Symbol[] {
  const key = EXT_MAP[extname(path)];
  const res = SYMBOL_RES[key];
  if (!res || text.length > 400_000) return [];
  const out: Symbol[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length && out.length < 300; i++) {
    for (const re of res) {
      const m = re.exec(lines[i]);
      if (!m) continue;
      if (key === "md") out.push({ kind: "h" + m[1].length, name: m[2], line: i + 1 });
      else if (key === "css") out.push({ kind: "rule", name: m[1].trim(), line: i + 1 });
      else if (key === "html") out.push({ kind: m[1], name: m[2] ? `#${m[2]}` : `<${m[1]}>`, line: i + 1 });
      else out.push({ kind: m[1].replace("*", ""), name: m[2], line: i + 1 });
      break;
    }
  }
  return out;
}
