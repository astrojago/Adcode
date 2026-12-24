import { linter } from "@codemirror/lint";
import { syntaxTree } from "@codemirror/language";

const HTML_VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img",
  "input", "link", "meta", "param", "source", "track", "wbr",
]);

const HTML_OPTIONAL_CLOSE = new Set([
  "p", "li", "dt", "dd", "tr", "td", "th", "option",
  "optgroup", "thead", "tbody", "tfoot", "colgroup", "rt", "rp",
]);

const HTML_BLOCKS_CLOSE_P = new Set([
  "address", "article", "aside", "blockquote", "details", "dialog",
  "div", "dl", "fieldset", "figcaption", "figure", "footer", "form",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr",
  "main", "nav", "ol", "p", "pre", "section", "table", "ul",
]);

const LEZER_LANGS = new Set([
  "rs", "py", "js", "mjs", "jsx", "ts", "tsx",
  "c", "h", "cpp", "hpp", "java", "go", "php", "css", "sql",
]);

const TAG_LANGS = new Set(["html", "htm", "xml", "svg"]);
const JS_LIKE_LANGS = new Set(["js", "mjs", "jsx", "ts", "tsx"]);
const HASH_COMMENT_LANGS = new Set(["py", "sh", "bash", "rb", "toml", "php"]);
const DASH_COMMENT_LANGS = new Set(["lua", "sql"]);
const SLASH_COMMENT_LANGS = new Set([
  "rs", "js", "mjs", "jsx", "ts", "tsx", "c", "h", "cpp", "hpp",
  "java", "kt", "dart", "cs", "go", "php",
]);
const MULTILINE_DQUOTE_LANGS = new Set(["rs", "php", "sql", "dart", "rb", "lua", "toml"]);
const MULTILINE_SQUOTE_LANGS = new Set(["php", "sql", "dart", "rb", "toml"]);
const NO_BACKSLASH_SQUOTE_LANGS = new Set(["sh", "bash", "toml", "sql"]);
const NO_BRACKET_LANGS = new Set(["html", "htm", "xml", "svg", "md", "txt", "yaml", "yml"]);

const REGEX_PREV_KEYWORDS = new Set([
  "return", "throw", "case", "in", "of", "instanceof",
  "typeof", "void", "delete", "await", "yield", "new", "else", "do",
]);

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

function isWordChar(ch) {
  return Boolean(ch && /[A-Za-z0-9_$]/.test(ch));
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

function findTagEnd(text, start) {
  const len = text.length;
  let i = start + 1;
  let quote = "";
  while (i < len) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = "";
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === ">") return i;
    if (ch === "<") return -1;
    i++;
  }
  return -1;
}

function autoCloseHtmlOptional(stack, openingTag) {
  if (!stack.length) return;
  const top = () => stack[stack.length - 1]?.tag;
  if (openingTag === "li" && top() === "li") stack.pop();
  else if ((openingTag === "dt" || openingTag === "dd") && (top() === "dt" || top() === "dd")) stack.pop();
  else if (openingTag === "option" && top() === "option") stack.pop();
  else if (openingTag === "tr") {
    while (top() === "td" || top() === "th") stack.pop();
    if (top() === "tr") stack.pop();
  } else if ((openingTag === "td" || openingTag === "th") && (top() === "td" || top() === "th")) {
    stack.pop();
  } else if (HTML_BLOCKS_CLOSE_P.has(openingTag) && top() === "p") {
    stack.pop();
  }
}

function checkTags(text, isXml) {
  const diags = [];
  const stack = [];
  const len = text.length;
  let i = 0;

  while (i < len && diags.length < 40) {
    if (text[i] !== "<") {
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

    if (text.startsWith("<![CDATA[", i)) {
      const end = text.indexOf("]]>", i + 9);
      if (end === -1) {
        diags.push(makeDiag(i, i + 9, "Blok CDATA belum ditutup", len));
        break;
      }
      i = end + 3;
      continue;
    }

    if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i + 2);
      if (end === -1) {
        diags.push(makeDiag(i, i + 2, "Tag <? belum ditutup dengan '?>'", len));
        break;
      }
      i = end + 2;
      continue;
    }

    if (!isXml && text.startsWith("<%", i)) {
      const end = text.indexOf("%>", i + 2);
      if (end === -1) {
        diags.push(makeDiag(i, i + 2, "Tag <% belum ditutup dengan '%>'", len));
        break;
      }
      i = end + 2;
      continue;
    }

    if (text.startsWith("<!", i)) {
      const end = findTagEnd(text, i);
      if (end === -1) {
        diags.push(makeDiag(i, i + 2, "Deklarasi <!...> belum ditutup", len));
        break;
      }
      i = end + 1;
      continue;
    }

    const next = text[i + 1];
    if (!next || !/[a-zA-Z/]/.test(next)) {
      i++;
      continue;
    }

    const closeIdx = findTagEnd(text, i);
    if (closeIdx === -1) {
      diags.push(makeDiag(i, i + Math.min(12, len - i), "Tag belum ditutup dengan '>'", len));
      i++;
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
    const selfClose = /\/\s*$/.test(raw);

    if (!isClosing) {
      if (!isXml) autoCloseHtmlOptional(stack, tag);

      if (!isXml && !selfClose && (tag === "script" || tag === "style" || tag === "textarea" || tag === "title")) {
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
            if (isXml || !HTML_OPTIONAL_CLOSE.has(unclosed.tag)) {
              diags.push(makeDiag(unclosed.from, unclosed.to, `Tag <${unclosed.tag}> belum ditutup`, len));
            }
          }
          stack.pop();
        }
      }
    }
    i = closeIdx + 1;
  }

  for (let k = stack.length - 1; k >= 0 && diags.length < 40; k--) {
    const u = stack[k];
    if (isXml || !HTML_OPTIONAL_CLOSE.has(u.tag)) {
      diags.push(makeDiag(u.from, u.to, `Tag <${u.tag}> belum ditutup`, len));
    }
  }
  return diags;
}

function tryScanJsRegex(text, start) {
  const len = text.length;
  let i = start + 1;
  let inClass = false;
  while (i < len) {
    const c = text[i];
    if (c === "\n" || c === "\r") return -1;
    if (c === "\\") {
      if (i + 1 >= len || text[i + 1] === "\n" || text[i + 1] === "\r") return -1;
      i += 2;
      continue;
    }
    if (c === "[") {
      inClass = true;
      i++;
      continue;
    }
    if (c === "]") {
      inClass = false;
      i++;
      continue;
    }
    if (c === "/" && !inClass) {
      i++;
      while (i < len && /[dgimsuvy]/.test(text[i])) i++;
      return i;
    }
    i++;
  }
  return -1;
}

function scanRustRawString(text, start) {
  let i = start;
  if ((text[i] === "b" || text[i] === "c") && text[i + 1] === "r") i += 2;
  else if (text[i] === "r") i += 1;
  else return -1;

  let hashes = 0;
  while (text[i] === "#") {
    hashes++;
    i++;
  }
  if (text[i] !== '"') return -1;
  const endToken = '"' + "#".repeat(hashes);
  const endIdx = text.indexOf(endToken, i + 1);
  return endIdx === -1 ? -2 : endIdx + endToken.length;
}

function scanCppRawString(text, start) {
  if (text[start] !== "R" || text[start + 1] !== '"') return -1;
  const openParen = text.indexOf("(", start + 2);
  if (openParen === -1 || openParen - (start + 2) > 16) return -1;
  const delim = text.slice(start + 2, openParen);
  if (/[\s\\()]/.test(delim)) return -1;
  const endToken = ")" + delim + '"';
  const endIdx = text.indexOf(endToken, openParen + 1);
  return endIdx === -1 ? -2 : endIdx + endToken.length;
}

function skipHeredocBody(text, fromIdx, pending) {
  let pos = fromIdx;
  const len = text.length;
  for (const h of pending) {
    let found = false;
    while (pos < len) {
      const nl = text.indexOf("\n", pos);
      const lineEnd = nl === -1 ? len : nl;
      const line = text.slice(pos, lineEnd).replace(/\r$/, "");
      const cmp = h.stripTabs ? line.replace(/^\t+/, "") : line;
      pos = nl === -1 ? len : nl + 1;
      if (cmp === h.delim) {
        found = true;
        break;
      }
    }
    if (!found) return fromIdx;
  }
  return pos;
}

function checkBrackets(text, ext) {
  const diags = [];
  const stack = [];
  const pairs = { "(": ")", "{": "}", "[": "]" };
  const closers = { ")": "(", "}": "{", "]": "[" };
  const hasSlash = SLASH_COMMENT_LANGS.has(ext);
  const hasHash = HASH_COMMENT_LANGS.has(ext);
  const hasDash = DASH_COMMENT_LANGS.has(ext);
  const isJs = JS_LIKE_LANGS.has(ext);
  const isShell = ext === "sh" || ext === "bash";
  const isPhp = ext === "php";
  const isCss = ext === "css";
  const isSql = ext === "sql";
  const isRust = ext === "rs";
  const isCpp = ext === "c" || ext === "h" || ext === "cpp" || ext === "hpp";
  const isPy = ext === "py";
  const isGo = ext === "go";
  const isToml = ext === "toml";

  const len = text.length;
  let i = 0;
  let inPhp = !isPhp;
  let canStartRegex = true;
  let prevSig = "";
  let caseDepth = 0;
  let pendingHeredocs = [];

  const scanTemplateLiteral = (startIdx, isResume) => {
    let k = startIdx;
    while (k < len) {
      const c = text[k];
      if (c === "\\" && k + 1 < len) {
        k += 2;
        continue;
      }
      if (c === "$" && text[k + 1] === "{") {
        stack.push({ ch: "${", pos: k, tplStart: isResume ? startIdx : startIdx - 1 });
        canStartRegex = true;
        prevSig = "{";
        return k + 2;
      }
      if (c === "`") {
        canStartRegex = false;
        prevSig = "`";
        return k + 1;
      }
      k++;
    }
    diags.push(makeDiag(Math.max(0, startIdx - 1), Math.min(len, startIdx), "Template literal ` belum ditutup", len));
    return len;
  };

  const scanPyFString = (startIdx, quote, isTriple) => {
    let k = startIdx;
    const endTok = isTriple ? quote.repeat(3) : quote;
    while (k < len) {
      const c = text[k];
      if (c === "\\" && k + 1 < len) {
        k += 2;
        continue;
      }
      if (c === "\n" && !isTriple) {
        diags.push(makeDiag(Math.max(0, startIdx - 1), Math.min(len, startIdx), `Tanda kutip ${quote} belum ditutup`, len));
        return k + 1;
      }
      if (c === "{") {
        if (text[k + 1] === "{") {
          k += 2;
          continue;
        }
        stack.push({ ch: "f{", pos: k, quote, isTriple });
        return k + 1;
      }
      if (c === "}" && text[k + 1] === "}") {
        k += 2;
        continue;
      }
      if (text.startsWith(endTok, k)) {
        return k + endTok.length;
      }
      k++;
    }
    diags.push(makeDiag(Math.max(0, startIdx - 1), Math.min(len, startIdx), `String ${endTok} belum ditutup`, len));
    return len;
  };

  while (i < len && diags.length < 40) {
    if (isPhp && !inPhp) {
      const openPhp = text.indexOf("<?", i);
      if (openPhp === -1) break;
      if (text.slice(openPhp, openPhp + 5).toLowerCase() === "<?xml") {
        i = openPhp + 5;
        continue;
      }
      inPhp = true;
      i = text.slice(openPhp, openPhp + 5).toLowerCase() === "<?php"
        ? openPhp + 5
        : text.startsWith("<?=", openPhp)
        ? openPhp + 3
        : openPhp + 2;
      continue;
    }

    const ch = text[i];
    const next = text[i + 1];
    const prev = i > 0 ? text[i - 1] : "";

    if (isPhp && ch === "?" && next === ">") {
      inPhp = false;
      i += 2;
      continue;
    }

    if (isShell && ch === "\n" && pendingHeredocs.length) {
      const nextPos = skipHeredocBody(text, i + 1, pendingHeredocs);
      pendingHeredocs = [];
      i = nextPos;
      continue;
    }

    // Comments
    if (hasSlash && ch === "/" && next === "/") {
      const nl = text.indexOf("\n", i + 2);
      i = nl === -1 ? len : nl;
      continue;
    }
    if ((hasSlash || isCss || isSql) && ch === "/" && next === "*") {
      if (isRust) {
        let depth = 1;
        let k = i + 2;
        while (k < len && depth > 0) {
          if (text[k] === "/" && text[k + 1] === "*") {
            depth++;
            k += 2;
          } else if (text[k] === "*" && text[k + 1] === "/") {
            depth--;
            k += 2;
          } else {
            k++;
          }
        }
        if (depth > 0) {
          diags.push(makeDiag(i, i + 2, "Komentar /* belum ditutup", len));
          break;
        }
        i = k;
        continue;
      }
      const end = text.indexOf("*/", i + 2);
      if (end === -1) {
        diags.push(makeDiag(i, i + 2, "Komentar /* belum ditutup", len));
        break;
      }
      i = end + 2;
      continue;
    }
    if (hasHash && ch === "#") {
      const shellHashOk = !isShell || i === 0 || /[\s;()&|{}]/.test(prev);
      if (shellHashOk) {
        const nl = text.indexOf("\n", i + 1);
        i = nl === -1 ? len : nl;
        continue;
      }
    }
    if (hasDash && ch === "-" && next === "-") {
      const nl = text.indexOf("\n", i + 2);
      i = nl === -1 ? len : nl;
      continue;
    }

    // CSS unquoted url(...)
    if (isCss && (ch === "u" || ch === "U") && text.slice(i, i + 4).toLowerCase() === "url(" && !isWordChar(prev) && prev !== "-") {
      let k = i + 4;
      while (k < len && /\s/.test(text[k])) k++;
      if (text[k] !== '"' && text[k] !== "'") {
        const closeUrl = text.indexOf(")", k);
        if (closeUrl !== -1) {
          i = closeUrl + 1;
          continue;
        }
      }
    }

    // Shell heredoc header
    if (isShell && ch === "<" && next === "<" && text[i + 2] !== "<") {
      const m = text.slice(i).match(/^<<(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/);
      if (m) {
        pendingHeredocs.push({ stripTabs: m[1] === "-", delim: m[3] });
        i += m[0].length;
        continue;
      }
    }

    // Rust raw strings
    if (isRust && (ch === "r" || ((ch === "b" || ch === "c") && next === "r")) && !isWordChar(prev)) {
      const res = scanRustRawString(text, i);
      if (res === -2) {
        diags.push(makeDiag(i, i + 2, "Raw string Rust belum ditutup", len));
        break;
      }
      if (res >= 0) {
        i = res;
        continue;
      }
    }

    // C++ raw strings
    if (isCpp && ch === "R" && next === '"' && !isWordChar(prev)) {
      const res = scanCppRawString(text, i);
      if (res === -2) {
        diags.push(makeDiag(i, i + 2, "Raw string C++ belum ditutup", len));
        break;
      }
      if (res >= 0) {
        i = res;
        continue;
      }
    }

    // C++ digit separator: 1'000'000
    if (isCpp && ch === "'" && /[0-9a-fA-F]/.test(prev) && /[0-9a-fA-F]/.test(next || "")) {
      i++;
      continue;
    }

    // PostgreSQL dollar-quoted string
    if (isSql && ch === "$" && next === "$") {
      const end = text.indexOf("$$", i + 2);
      if (end === -1) {
        diags.push(makeDiag(i, i + 2, "String $$ belum ditutup", len));
        break;
      }
      i = end + 2;
      continue;
    }

    // Python triple quotes & f-strings
    if (isPy && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      const q3 = text.slice(i, i + 3);
      const p1 = i >= 1 ? text[i - 1].toLowerCase() : "";
      const p2 = i >= 2 ? text.slice(i - 2, i).toLowerCase() : "";
      const is2CharF = (p2 === "rf" || p2 === "fr") && !isWordChar(i >= 3 ? text[i - 3] : "");
      const is1CharF = p1 === "f" && !isWordChar(i >= 2 ? text[i - 2] : "");
      if (is2CharF || is1CharF) {
        i = scanPyFString(i + 3, q3[0], true);
        continue;
      }
      const end = text.indexOf(q3, i + 3);
      if (end === -1) {
        diags.push(makeDiag(i, i + 3, `String ${q3} belum ditutup`, len));
        break;
      }
      i = end + 3;
      continue;
    }

    if (isPy && (ch === '"' || ch === "'")) {
      const p1 = i >= 1 ? text[i - 1].toLowerCase() : "";
      const p2 = i >= 2 ? text.slice(i - 2, i).toLowerCase() : "";
      const is2CharF = (p2 === "rf" || p2 === "fr") && !isWordChar(i >= 3 ? text[i - 3] : "");
      const is1CharF = p1 === "f" && !isWordChar(i >= 2 ? text[i - 2] : "");
      if (is2CharF || is1CharF) {
        i = scanPyFString(i + 1, ch, false);
        continue;
      }
    }

    // TOML multiline quotes
    if (isToml && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      const q3 = text.slice(i, i + 3);
      const end = text.indexOf(q3, i + 3);
      if (end === -1) {
        diags.push(makeDiag(i, i + 3, `String ${q3} belum ditutup`, len));
        break;
      }
      i = end + 3;
      continue;
    }

    // Rust char literal vs lifetime
    if (isRust && ch === "'") {
      const mChar = text.slice(i).match(/^'(?:\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F_]+\}|.)|[^'\\\n])'/);
      if (mChar) {
        i += mChar[0].length;
        continue;
      }
      i++;
      continue;
    }

    // JS/TS template literal
    if (isJs && ch === "`") {
      i = scanTemplateLiteral(i + 1, false);
      continue;
    }

    // Go raw backtick string
    if (isGo && ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end === -1) {
        diags.push(makeDiag(i, i + 1, "Raw string ` belum ditutup", len));
        break;
      }
      i = end + 1;
      continue;
    }

    // JSX / JS apostrophe in text (e.g. Don't, user's)
    if (isJs && ch === "'" && /[A-Za-z]/.test(prev) && /[A-Za-z]/.test(next || "")) {
      i++;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      const allowMultiline = quote === '"'
        ? MULTILINE_DQUOTE_LANGS.has(ext)
        : MULTILINE_SQUOTE_LANGS.has(ext);
      const noBackslash = quote === "'" && NO_BACKSLASH_SQUOTE_LANGS.has(ext);
      i++;
      let closed = false;
      while (i < len) {
        const c = text[i];
        if (!noBackslash && c === "\\" && i + 1 < len) {
          i += 2;
          continue;
        }
        if (isSql && quote === "'" && c === "'" && text[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (c === "\n" && !allowMultiline) break;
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
      canStartRegex = false;
      prevSig = quote;
      continue;
    }

    // JS/TS regex literal
    if (isJs && ch === "/" && next !== "/" && next !== "*" && canStartRegex && prevSig !== "<") {
      const regexEnd = tryScanJsRegex(text, i);
      if (regexEnd !== -1) {
        i = regexEnd;
        canStartRegex = false;
        prevSig = "regex";
        continue;
      }
    }

    // Identifiers / keywords
    if (isWordChar(ch) && !/[0-9]/.test(ch)) {
      let k = i + 1;
      while (k < len && isWordChar(text[k])) k++;
      const word = text.slice(i, k);
      if (isShell) {
        if (word === "case") caseDepth++;
        else if (word === "esac" && caseDepth > 0) caseDepth--;
      }
      canStartRegex = REGEX_PREV_KEYWORDS.has(word);
      prevSig = word;
      i = k;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      let k = i + 1;
      while (k < len && /[0-9a-fA-FxXoObB._]/.test(text[k])) k++;
      canStartRegex = false;
      prevSig = "num";
      i = k;
      continue;
    }

    // Brackets & template/f-string closers
    if (pairs[ch]) {
      stack.push({ ch, pos: i });
      canStartRegex = true;
      prevSig = ch;
    } else if (closers[ch]) {
      const top = stack[stack.length - 1];
      if (ch === "}" && top && top.ch === "${") {
        stack.pop();
        i = scanTemplateLiteral(i + 1, true);
        continue;
      }
      if (ch === "}" && top && top.ch === "f{") {
        stack.pop();
        i = scanPyFString(i + 1, top.quote, top.isTriple);
        continue;
      }
      if (isShell && ch === ")" && caseDepth > 0 && (!top || top.ch !== "(")) {
        i++;
        continue;
      }
      if (!top) {
        diags.push(makeDiag(i, i + 1, `Kurung '${ch}' tidak punya pasangan pembuka`, len));
      } else if (top.ch === closers[ch]) {
        stack.pop();
      } else {
        const expected = pairs[top.ch] || "}";
        diags.push(makeDiag(i, i + 1, `Kurung '${ch}' tidak cocok, seharusnya '${expected}'`, len));
      }
      canStartRegex = ch === "}";
      prevSig = ch;
    } else if (!/\s/.test(ch)) {
      canStartRegex = /[([{,:;=?!&|^~+\-*%<>\/]/.test(ch);
      prevSig = ch;
    }
    i++;
  }

  for (let k = stack.length - 1; k >= 0 && diags.length < 40; k--) {
    const u = stack[k];
    if (u.ch === "${") {
      diags.push(makeDiag(u.pos, u.pos + 2, "Ekspresi template ${...} belum ditutup", len));
    } else if (u.ch === "f{") {
      diags.push(makeDiag(u.pos, u.pos + 1, "Ekspresi f-string {...} belum ditutup", len));
    } else {
      diags.push(makeDiag(u.pos, u.pos + 1, `Kurung '${u.ch}' belum ditutup`, len));
    }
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
        diags.push(makeDiag(pos, to, "Sintaks tidak valid (cek ketat Lezer)", docLen));
      }
    },
  });
  return diags;
}

export function lintDocument(state, filename, strictOn = false) {
  const docLen = state.doc.length;
  if (!filename || docLen === 0 || docLen > 350000) {
    return [];
  }
  const text = state.doc.toString();
  const ext = getExt(filename);
  let diags = [];

  if (ext === "json") {
    diags = checkJson(text);
  } else if (TAG_LANGS.has(ext)) {
    diags = checkTags(text, ext === "xml" || ext === "svg");
  } else if (!NO_BRACKET_LANGS.has(ext) && ext !== "") {
    diags = checkBrackets(text, ext);
  }

  if (strictOn && (LEZER_LANGS.has(ext) || TAG_LANGS.has(ext)) && diags.length < 40) {
    const covered = new Set(
      diags.map((d) => state.doc.lineAt(clamp(d.from, docLen)).number)
    );
    diags = diags.concat(collectLezerErrors(state, covered, text.length));
  }

  return diags.slice(0, 60);
}

export function createSyntaxLinter(getFilename, isEnabled, onDiagnostics, isStrictLezer = () => false) {
  return linter(
    (view) => {
      if (!isEnabled()) {
        onDiagnostics([]);
        return [];
      }
      const strictOn = typeof isStrictLezer === "function" ? isStrictLezer() : Boolean(isStrictLezer);
      const capped = lintDocument(view.state, getFilename(), strictOn);
      onDiagnostics(capped);
      return capped;
    },
    { delay: 420 }
  );
}
