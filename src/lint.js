import { linter } from "@codemirror/lint";
import { syntaxTree } from "@codemirror/language";

const HTML_VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img",
  "input", "link", "meta", "param", "source", "track", "wbr",
]);

const LEZER_LANGS = new Set([
  "rs", "py", "js", "mjs", "jsx", "ts", "tsx",
  "c", "h", "cpp", "hpp", "java", "go", "php", "css", "sql",
]);

const TAG_LANGS = new Set(["html", "htm", "xml", "svg"]);
const HASH_COMMENT_LANGS = new Set(["py", "sh", "bash", "rb", "yaml", "yml", "toml"]);
const DASH_COMMENT_LANGS = new Set(["lua", "sql"]);
const SLASH_COMMENT_LANGS = new Set([
  "rs", "js", "mjs", "jsx", "ts", "tsx", "c", "h", "cpp", "hpp",
  "java", "kt", "dart", "cs", "go", "php", "css",
]);
const NO_BRACKET_LANGS = new Set(["html", "htm", "xml", "svg", "md", "txt"]);

function getExt(filename) {
  const parts = String(filename || "").split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
}

function clamp(n, max) {
  return Math.max(0, Math.min(n, max));
}

function makeDiag(from, to, message, docLen) {
  const s = clamp(from, Math.max(0, docLen - 1));
  const e = clamp(Math.max(s + 1, to), docLen);
  return {
    from: docLen === 0 ? 0 : s,
    to: docLen === 0 ? 0 : e,
    severity: "error",
    message,
  };
}

function checkJson(text) {
  if (!text.trim()) return [];
  try {
    JSON.parse(text);
    return [];
  } catch (err) {
    const msg = String(err.message || "JSON tidak valid");
    let pos = -1;
    const mPos = msg.match(/position\s+(\d+)/i);
    if (mPos) {
      pos = parseInt(mPos[1], 10);
    } else {
      const mLC = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
      if (mLC) {
        const targetLine = parseInt(mLC[1], 10);
        const targetCol = parseInt(mLC[2], 10);
        const lines = text.split("\n");
        let off = 0;
        for (let i = 0; i < Math.min(targetLine - 1, lines.length); i++) {
          off += lines[i].length + 1;
        }
        pos = off + Math.max(0, targetCol - 1);
      }
    }
    if (pos < 0) pos = Math.max(0, text.length - 1);
    return [makeDiag(pos, pos + 1, `JSON error: ${msg}`, text.length)];
  }
}

function checkTags(text, isXml) {
  const diags = [];
  const stack = [];
  const len = text.length;
  let i = 0;

  while (i < len && diags.length < 40) {
    const ch = text[i];
    if (ch !== "<") {
      i++;
      continue;
    }

    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end === -1) {
        diags.push(makeDiag(i, i + 4, "Komentar <!-- belum ditutup", len));
        break;
      }
      i = end + 3;
      continue;
    }

    if (text.startsWith("<!", i) || text.startsWith("<?", i)) {
      const end = text.indexOf(">", i + 2);
      if (end === -1) {
        diags.push(makeDiag(i, i + 2, "Deklarasi <...> belum ditutup", len));
        break;
      }
      i = end + 1;
      continue;
    }

    const next = text[i + 1];
    if (!next || (!/[a-zA-Z/]/.test(next))) {
      i++;
      continue;
    }

    const closeIdx = text.indexOf(">", i + 1);
    const nextLt = text.indexOf("<", i + 1);
    if (closeIdx === -1 || (nextLt !== -1 && nextLt < closeIdx)) {
      diags.push(makeDiag(i, i + Math.min(12, len - i), "Tag belum ditutup dengan '>'", len));
      i = nextLt !== -1 ? nextLt : len;
      continue;
    }

    const raw = text.slice(i + 1, closeIdx).trim();
    const isClosing = raw.startsWith("/");
    const nameMatch = raw.replace(/^\/+/, "").match(/^([a-zA-Z][\w:-]*)/);
    if (!nameMatch) {
      i = closeIdx + 1;
      continue;
    }
    const tag = nameMatch[1].toLowerCase();
    const selfClose = raw.endsWith("/");

    if (!isClosing) {
      if (!isXml && (tag === "script" || tag === "style")) {
        const re = new RegExp(`</\\s*${tag}\\s*>`, "ig");
        re.lastIndex = closeIdx + 1;
        const m = re.exec(text);
        if (!m) {
          diags.push(makeDiag(i, closeIdx + 1, `Tag <${tag}> belum ditutup`, len));
          break;
        }
        i = m.index + m[0].length;
        continue;
      }
      if (!selfClose && (isXml || !HTML_VOID.has(tag))) {
        stack.push({ tag, from: i, to: closeIdx + 1 });
      }
    } else {
      if (!stack.length) {
        diags.push(makeDiag(i, closeIdx + 1, `Tag </${tag}> tidak punya tag pembuka`, len));
      } else if (stack[stack.length - 1].tag === tag) {
        stack.pop();
      } else {
        const foundIdx = stack.map((s) => s.tag).lastIndexOf(tag);
        if (foundIdx === -1) {
          diags.push(
            makeDiag(i, closeIdx + 1, `Tag </${tag}> tidak cocok dengan <${stack[stack.length - 1].tag}>`, len)
          );
        } else {
          while (stack.length - 1 > foundIdx) {
            const unclosed = stack.pop();
            diags.push(makeDiag(unclosed.from, unclosed.to, `Tag <${unclosed.tag}> belum ditutup`, len));
          }
          stack.pop();
        }
      }
    }
    i = closeIdx + 1;
  }

  for (let k = stack.length - 1; k >= 0 && diags.length < 40; k--) {
    const u = stack[k];
    diags.push(makeDiag(u.from, u.to, `Tag <${u.tag}> belum ditutup`, len));
  }
  return diags;
}

function checkBrackets(text, ext) {
  const diags = [];
  const stack = [];
  const pairs = { "(": ")", "{": "}", "[": "]" };
  const closers = { ")": "(", "}": "{", "]": "[" };
  const hasSlash = SLASH_COMMENT_LANGS.has(ext);
  const hasHash = HASH_COMMENT_LANGS.has(ext);
  const hasDash = DASH_COMMENT_LANGS.has(ext);
  const len = text.length;
  let i = 0;

  while (i < len && diags.length < 40) {
    const ch = text[i];
    const next = text[i + 1];

    if (hasSlash && ch === "/" && next === "/") {
      const nl = text.indexOf("\n", i + 2);
      i = nl === -1 ? len : nl + 1;
      continue;
    }
    if (hasSlash && ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) {
        diags.push(makeDiag(i, i + 2, "Komentar /* belum ditutup", len));
        break;
      }
      i = end + 2;
      continue;
    }
    if (hasHash && ch === "#") {
      const nl = text.indexOf("\n", i + 1);
      i = nl === -1 ? len : nl + 1;
      continue;
    }
    if (hasDash && ch === "-" && next === "-") {
      const nl = text.indexOf("\n", i + 2);
      i = nl === -1 ? len : nl + 1;
      continue;
    }

    if (ext === "py" && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      const q3 = text.slice(i, i + 3);
      const end = text.indexOf(q3, i + 3);
      if (end === -1) {
        diags.push(makeDiag(i, i + 3, `String ${q3} belum ditutup`, len));
        break;
      }
      i = end + 3;
      continue;
    }

    if (ch === "'" && ext === "rs") {
      const mChar = text.slice(i).match(/^'(?:\\.|[^'\\\n])'/);
      if (mChar) {
        i += mChar[0].length;
        continue;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || (ch === "`" && (ext === "js" || ext === "mjs" || ext === "jsx" || ext === "ts" || ext === "tsx" || ext === "go"))) {
      const quote = ch;
      const start = i;
      i++;
      let closed = false;
      while (i < len) {
        const c = text[i];
        if (c === "\\" && i + 1 < len) {
          i += 2;
          continue;
        }
        if (c === "\n" && quote !== "`") {
          break;
        }
        if (c === quote) {
          closed = true;
          i++;
          break;
        }
        i++;
      }
      if (!closed) {
        diags.push(makeDiag(start, start + 1, `Tanda kutip ${quote} belum ditutup`, len));
      }
      continue;
    }

    if (pairs[ch]) {
      stack.push({ ch, pos: i });
    } else if (closers[ch]) {
      if (!stack.length) {
        diags.push(makeDiag(i, i + 1, `Kurung '${ch}' tidak punya pasangan pembuka`, len));
      } else {
        const top = stack[stack.length - 1];
        if (top.ch === closers[ch]) {
          stack.pop();
        } else {
          diags.push(makeDiag(i, i + 1, `Kurung '${ch}' tidak cocok, seharusnya '${pairs[top.ch]}'`, len));
        }
      }
    }
    i++;
  }

  for (let k = stack.length - 1; k >= 0 && diags.length < 40; k--) {
    const u = stack[k];
    diags.push(makeDiag(u.pos, u.pos + 1, `Kurung '${u.ch}' belum ditutup`, len));
  }
  return diags;
}

function collectLezerErrors(state, existingLines, docLen) {
  const diags = [];
  const tree = syntaxTree(state);
  tree.iterate({
    enter(node) {
      if (diags.length >= 30) return false;
      if (node.type.isError) {
        const pos = clamp(node.from, Math.max(0, docLen - 1));
        const lineNum = state.doc.lineAt(pos).number;
        if (existingLines.has(lineNum)) return;
        existingLines.add(lineNum);
        const to = node.to > node.from ? node.to : pos + 1;
        diags.push(makeDiag(pos, to, "Sintaks tidak valid atau belum lengkap", docLen));
      }
    },
  });
  return diags;
}

export function createSyntaxLinter(getFilename, isEnabled, onDiagnostics) {
  return linter(
    (view) => {
      if (!isEnabled()) {
        onDiagnostics([]);
        return [];
      }
      const filename = getFilename();
      if (!filename) {
        onDiagnostics([]);
        return [];
      }
      const ext = getExt(filename);
      const text = view.state.doc.toString();
      let diags = [];

      if (ext === "json") {
        diags = checkJson(text);
      } else if (TAG_LANGS.has(ext)) {
        diags = checkTags(text, ext === "xml" || ext === "svg");
      } else if (!NO_BRACKET_LANGS.has(ext) && ext !== "") {
        diags = checkBrackets(text, ext);
      }

      if (LEZER_LANGS.has(ext) && diags.length < 40) {
        const covered = new Set(
          diags.map((d) => view.state.doc.lineAt(clamp(d.from, view.state.doc.length)).number)
        );
        diags = diags.concat(collectLezerErrors(view.state, covered, text.length));
      }

      if (TAG_LANGS.has(ext) && diags.length < 40) {
        const covered = new Set(
          diags.map((d) => view.state.doc.lineAt(clamp(d.from, view.state.doc.length)).number)
        );
        diags = diags.concat(collectLezerErrors(view.state, covered, text.length));
      }

      const capped = diags.slice(0, 60);
      onDiagnostics(capped);
      return capped;
    },
    { delay: 380 }
  );
}
