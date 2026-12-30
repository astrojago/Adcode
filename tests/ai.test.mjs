import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCompletionsUrl,
  sanitizeLogText,
  parseSseBuffer,
  createFenceStripper,
  createFrameBatcher,
  computeLineDiff,
  validatePendingEdit,
} from "../src/ai.js";

test("P0: sanitizeLogText redacts API keys and Bearer tokens", () => {
  const sample =
    "HTTP 401 Bearer sk-or-v1-abc1234567890 key=AIzaSyA12345678901234 gsk_1234567890abcdef";
  const clean = sanitizeLogText(sample);
  assert.ok(!clean.includes("sk-or-v1"));
  assert.ok(!clean.includes("AIzaSyA"));
  assert.ok(!clean.includes("gsk_12345"));
  assert.ok(clean.includes("[REDACTED]"));
});

test("P1: parseSseBuffer handles split chunks and trailing line without newline", () => {
  let buf = 'data: {"choices":[{"delta":{"content":"hel';
  const r1 = parseSseBuffer(buf, false);
  assert.equal(r1.events.length, 0);

  buf = r1.rest + 'lo "}}]}\ndata: {"choices":[{"delta":{"content":"world"}}]}';
  const r2 = parseSseBuffer(buf, false);
  assert.equal(r2.events.length, 1);
  assert.equal(r2.events[0].text, "hello ");

  const r3 = parseSseBuffer(r2.rest, true);
  assert.equal(r3.events.length, 1);
  assert.equal(r3.events[0].text, "world");
});

test("P1: createFenceStripper strips outer code fence but keeps JS template literals", () => {
  let plain = "";
  const s1 = createFenceStripper((t) => (plain += t));
  for (const ch of "const msg = `halo ${user}`;\nconsole.log(msg);") s1.push(ch);
  s1.flush();
  assert.equal(plain, "const msg = `halo ${user}`;\nconsole.log(msg);");

  let fenced = "";
  const s2 = createFenceStripper((t) => (fenced += t));
  for (const ch of "```javascript\nconst x = `ok`;\nreturn x;\n```") s2.push(ch);
  s2.flush();
  assert.equal(fenced, "const x = `ok`;\nreturn x;");
});

test("P1: createFrameBatcher flushes real chunks per frame and stops cleanly", () => {
  const flushed = [];
  let pendingCb = null;
  const batcher = createFrameBatcher(
    (b) => flushed.push(b),
    (cb) => {
      pendingCb = cb;
      return 42;
    },
    () => {
      pendingCb = null;
    }
  );
  batcher.push("chunk1-");
  batcher.push("chunk2");
  assert.equal(flushed.length, 0);
  pendingCb();
  assert.deepEqual(flushed, ["chunk1-chunk2"]);

  batcher.push("should-drop");
  batcher.stop();
  assert.equal(pendingCb, null);
});

test("P2: computeLineDiff detects additions, deletions, and unchanged files", () => {
  const d1 = computeLineDiff("a\nb\nc\nd\ne", "a\nb\nc2\nd\ne\nf", 1);
  assert.equal(d1.changed, true);
  assert.equal(d1.removed, 1);
  assert.equal(d1.added, 2);
  assert.ok(d1.rows.some((r) => r.type === "del" && r.line === "c"));
  assert.ok(d1.rows.some((r) => r.type === "add" && r.line === "c2"));
  assert.ok(d1.rows.some((r) => r.type === "add" && r.line === "f"));

  const d2 = computeLineDiff("same\nfile", "same\nfile");
  assert.equal(d2.changed, false);
  assert.equal(d2.rows.length, 0);
});

test("P2: validatePendingEdit prevents empty output, wrong file, and manual edit clobber", () => {
  assert.equal(
    validatePendingEdit(
      { path: "/a.js", relPath: "a.js", baseDoc: "x", proposedDoc: "y", generatedCode: "   " },
      "/a.js",
      "x"
    ).ok,
    false
  );
  assert.equal(
    validatePendingEdit(
      { path: "/a.js", relPath: "a.js", baseDoc: "x", proposedDoc: "y", generatedCode: "y" },
      "/b.js",
      "x"
    ).ok,
    false
  );
  assert.equal(
    validatePendingEdit(
      { path: "/a.js", relPath: "a.js", baseDoc: "x", proposedDoc: "y", generatedCode: "y" },
      "/a.js",
      "x_edited_by_user"
    ).ok,
    false
  );
  assert.equal(
    validatePendingEdit(
      { path: "/a.js", relPath: "a.js", baseDoc: "x", proposedDoc: "y", generatedCode: "y" },
      "/a.js",
      "x"
    ).ok,
    true
  );
});

test("P4: normalizeCompletionsUrl appends /chat/completions safely", () => {
  assert.equal(
    normalizeCompletionsUrl("https://api.groq.com/openai/v1/"),
    "https://api.groq.com/openai/v1/chat/completions"
  );
  assert.equal(
    normalizeCompletionsUrl("https://openrouter.ai/api/v1/chat/completions"),
    "https://openrouter.ai/api/v1/chat/completions"
  );
});
