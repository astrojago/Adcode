const AI_CFG_KEY = "adcode_ai_cfg";
const AI_HIST_PREFIX = "adcode_ai_hist_";
const MAX_HISTORY_ITEMS = 25;

const CONNECT_TIMEOUT_MS = 45_000;
const IDLE_CHUNK_TIMEOUT_MS = 45_000;
const TOTAL_TIMEOUT_MS = 120_000;
const SLOW_WARNING_SECS = 8;

export const AI_PRESETS = {
  gemini: {
    label: "Gemini 4 Hydrogen (Gratis & Cepat)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-4-hydrogen",
    reasoningEffort: "medium",
    hint: "Ambil API key gratis di aistudio.google.com. Default Thinking 'medium' (seimbang & cerdas).",
  },
  groq: {
    label: "Groq (Gratis & Paling Cepat)",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "qwen/qwen3.8-27b",
    hint: "Ambil API key gratis di console.groq.com — streaming sangat cepat untuk live coding.",
  },
  openrouter: {
    label: "OpenRouter (:free)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "recursive/flint-v1.1:free",
    hint: "Ambil API key gratis di openrouter.ai. Contoh model coding gratis: recursive/flint-v1.1:free atau nvidia/nemotron-3.5-lightning:free.",
  },
  custom: {
    label: "Custom OpenAI",
    baseUrl: "",
    model: "",
    hint: "Endpoint kompatibel OpenAI (/chat/completions), misalnya DeepSeek, Ollama, dll.",
  },
};

const defaultAiConfig = {
  preset: "gemini",
  baseUrl: AI_PRESETS.gemini.baseUrl,
  apiKey: "",
  model: AI_PRESETS.gemini.model,
  maxTokens: 0, // 0 = provider default
  reasoningEffort: "medium", // "" | "low" | "medium" | "high"
};

function loadAiConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_CFG_KEY) || "{}");
    return {
      ...defaultAiConfig,
      ...saved,
      maxTokens: Number(saved.maxTokens) || 0,
      reasoningEffort: typeof saved.reasoningEffort === "string" ? saved.reasoningEffort : defaultAiConfig.reasoningEffort,
    };
  } catch {
    return { ...defaultAiConfig };
  }
}

function saveAiConfig(cfg) {
  localStorage.setItem(AI_CFG_KEY, JSON.stringify(cfg));
}

function historyStorageKey(workspaceRoot) {
  return AI_HIST_PREFIX + String(workspaceRoot || "global");
}

function loadWorkspaceHistory(workspaceRoot) {
  try {
    const raw = JSON.parse(localStorage.getItem(historyStorageKey(workspaceRoot)) || "[]");
    return Array.isArray(raw) ? raw.slice(0, MAX_HISTORY_ITEMS) : [];
  } catch {
    return [];
  }
}

function saveWorkspaceHistory(workspaceRoot, list) {
  try {
    localStorage.setItem(
      historyStorageKey(workspaceRoot),
      JSON.stringify(list.slice(0, MAX_HISTORY_ITEMS))
    );
  } catch {}
}

export function normalizeCompletionsUrl(baseUrl) {
  const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean}/chat/completions`;
}

/**
 * Redacts API keys or Bearer tokens before writing anything to logs, history, or UI status.
 */
export function sanitizeLogText(text) {
  return String(text || "")
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(
      /\b(sk-[A-Za-z0-9_\-]{8,}|gsk_[A-Za-z0-9_\-]{8,}|AIza[0-9A-Za-z_\-]{12,}|ghp_[A-Za-z0-9]{10,})\b/g,
      "[REDACTED]"
    );
}

/**
 * Parses complete SSE data lines from a buffer and returns { events, rest, done }.
 * Handles chunks split mid-line or mid-JSON safely.
 */
export function parseSseBuffer(buffer, flushAll = false) {
  const events = [];
  let done = false;
  const parts = buffer.split(/\r?\n/);
  const rest = flushAll ? "" : parts.pop() || "";

  for (const rawLine of parts) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith(":") || !trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload) continue;
    if (payload === "[DONE]") {
      done = true;
      break;
    }
    try {
      const json = JSON.parse(payload);
      const choice = json?.choices?.[0];
      const delta = choice?.delta;
      if (delta) {
        if (delta.reasoning_content || delta.reasoning) {
          events.push({
            type: "reasoning",
            text: String(delta.reasoning_content || delta.reasoning),
          });
        }
        if (delta.content) {
          events.push({ type: "content", text: String(delta.content) });
        }
      } else if (choice?.message?.content) {
        events.push({ type: "content", text: String(choice.message.content) });
      }
    } catch {
      // Ignore non-JSON keepalive or malformed partial frame
    }
  }

  return { events, rest, done };
}

/**
 * Strips ONLY an outer markdown code fence (opening ```lang\n at stream start
 * and closing \n``` on its own line at stream end) without touching inline backticks
 * such as JS template literals (`hello`).
 */
export function createFenceStripper(onText) {
  let stage = "leading"; // "leading" | "body"
  let leadBuf = "";
  let tailBuf = "";
  let hadOpeningFence = false;

  const emitBody = (text) => {
    if (!text) return;
    tailBuf += text;

    if (!hadOpeningFence) {
      onText(tailBuf);
      tailBuf = "";
      return;
    }

    const lastNl = tailBuf.lastIndexOf("\n");
    if (lastNl >= 0) {
      const afterNl = tailBuf.slice(lastNl + 1);
      if (/^[ \t`]*$/.test(afterNl) && afterNl.length <= 12) {
        const safe = tailBuf.slice(0, lastNl);
        if (safe) onText(safe);
        tailBuf = tailBuf.slice(lastNl);
        return;
      }
    }

    if (/^\r?\n?[ \t`]{0,12}$/.test(tailBuf)) {
      return;
    }

    onText(tailBuf);
    tailBuf = "";
  };

  return {
    push(chunk) {
      if (!chunk) return;
      if (stage === "leading") {
        leadBuf += chunk;
        const trimmedStart = leadBuf.replace(/^[ \t\r\n]+/, "");
        if (!trimmedStart) return;

        if (trimmedStart.startsWith("```")) {
          const nlIdx = trimmedStart.indexOf("\n");
          if (nlIdx === -1) return;
          hadOpeningFence = true;
          const rest = trimmedStart.slice(nlIdx + 1);
          stage = "body";
          leadBuf = "";
          emitBody(rest);
        } else if (trimmedStart.length < 3 && "```".startsWith(trimmedStart)) {
          return;
        } else {
          stage = "body";
          const all = leadBuf;
          leadBuf = "";
          emitBody(all);
        }
      } else {
        emitBody(chunk);
      }
    },
    flush() {
      if (stage === "leading" && leadBuf) {
        const cleaned = leadBuf.replace(/^\s*```[^\n]*\r?\n?/, "");
        if (cleaned) onText(cleaned);
        leadBuf = "";
      }
      if (tailBuf) {
        const cleaned = hadOpeningFence
          ? tailBuf.replace(/\r?\n?[ \t]*```[ \t]*$/, "")
          : tailBuf;
        if (cleaned) onText(cleaned);
        tailBuf = "";
      }
    },
  };
}

/**
 * True-streaming per-frame batcher (P1): flushes ALL real chunks received since the
 * previous frame in one UI update (max 60fps, zero artificial delay).
 */
export function createFrameBatcher(
  onFlush,
  scheduleFn = (cb) => requestAnimationFrame(cb),
  cancelFn = (id) => cancelAnimationFrame(id)
) {
  let pending = "";
  let frameId = null;
  let stopped = false;

  const flushNow = () => {
    frameId = null;
    if (stopped || !pending) {
      pending = "";
      return;
    }
    const batch = pending;
    pending = "";
    onFlush(batch);
  };

  return {
    push(text) {
      if (!text || stopped) return;
      pending += text;
      if (frameId === null) {
        frameId = scheduleFn(flushNow);
      }
    },
    flushSync() {
      if (frameId !== null) {
        cancelFn(frameId);
        frameId = null;
      }
      flushNow();
    },
    stop() {
      stopped = true;
      pending = "";
      if (frameId !== null) {
        cancelFn(frameId);
        frameId = null;
      }
    },
  };
}

/**
 * Lightweight line diff (P2) with O(N) prefix/suffix trimming and bounded LCS
 * so mobile devices stay responsive even on large files.
 */
export function computeLineDiff(oldText, newText, contextLines = 2) {
  const a = String(oldText || "").replace(/\r\n/g, "\n").split("\n");
  const b = String(newText || "").replace(/\r\n/g, "\n").split("\n");

  if (oldText === newText) {
    return { rows: [], added: 0, removed: 0, changed: false };
  }

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const ops = [];

  for (let i = 0; i < start; i++) {
    ops.push({ type: "ctx", line: a[i], oldNo: i + 1, newNo: i + 1 });
  }

  if (midA.length * midB.length <= 250_000) {
    const m = midA.length;
    const n = midB.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] =
          midA[i] === midB[j]
            ? dp[i + 1][j + 1] + 1
            : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        ops.push({
          type: "ctx",
          line: midA[i],
          oldNo: start + i + 1,
          newNo: start + j + 1,
        });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: "del", line: midA[i], oldNo: start + i + 1, newNo: null });
        i++;
      } else {
        ops.push({ type: "add", line: midB[j], oldNo: null, newNo: start + j + 1 });
        j++;
      }
    }
    while (i < m) {
      ops.push({ type: "del", line: midA[i], oldNo: start + i + 1, newNo: null });
      i++;
    }
    while (j < n) {
      ops.push({ type: "add", line: midB[j], oldNo: null, newNo: start + j + 1 });
      j++;
    }
  } else {
    for (let i = 0; i < midA.length; i++) {
      ops.push({ type: "del", line: midA[i], oldNo: start + i + 1, newNo: null });
    }
    for (let j = 0; j < midB.length; j++) {
      ops.push({ type: "add", line: midB[j], oldNo: null, newNo: start + j + 1 });
    }
  }

  for (let i = endA + 1, j = endB + 1; i < a.length; i++, j++) {
    ops.push({ type: "ctx", line: a[i], oldNo: i + 1, newNo: j + 1 });
  }

  let added = 0;
  let removed = 0;
  const keep = new Uint8Array(ops.length);
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type !== "ctx") {
      if (ops[idx].type === "add") added++;
      else removed++;
      const lo = Math.max(0, idx - contextLines);
      const hi = Math.min(ops.length - 1, idx + contextLines);
      for (let k = lo; k <= hi; k++) keep[k] = 1;
    }
  }

  const rows = [];
  let skipping = false;
  for (let idx = 0; idx < ops.length; idx++) {
    if (keep[idx]) {
      if (skipping && rows.length > 0) {
        rows.push({ type: "sep", line: "···" });
      }
      skipping = false;
      rows.push(ops[idx]);
    } else {
      skipping = true;
    }
  }

  return { rows, added, removed, changed: added > 0 || removed > 0 };
}

/**
 * Validates a pending AI edit before applying it to CodeMirror 6 (P2).
 */
export function validatePendingEdit(pendingEdit, activePath, currentDoc) {
  if (!pendingEdit) {
    return { ok: false, reason: "Tidak ada perubahan AI untuk diterapkan." };
  }
  if (!pendingEdit.generatedCode || !pendingEdit.generatedCode.trim()) {
    return { ok: false, reason: "Respons AI kosong — file tidak diubah." };
  }
  if (!activePath || activePath !== pendingEdit.path) {
    return {
      ok: false,
      reason: `Buka kembali file target (${pendingEdit.relPath}) sebelum Apply.`,
    };
  }
  if (currentDoc !== pendingEdit.baseDoc) {
    return {
      ok: false,
      reason:
        "File telah diubah manual sejak AI berjalan. Discard dan ulangi agar perubahanmu aman.",
    };
  }
  if (pendingEdit.proposedDoc === pendingEdit.baseDoc) {
    return { ok: false, reason: "Tidak ada perbedaan kode untuk diterapkan." };
  }
  return { ok: true, reason: "" };
}

export function initAI(ctx) {
  let aiConfig = loadAiConfig();
  let aiMode = "insert"; // "insert" | "rewrite" | "chat"
  let reqSeq = 0;
  let activeRequest = null; // { id, abortCtrl, batcher, waitTimer, cancelledBy, totalChars }
  let testAbortCtrl = null;
  let pendingEdit = null; // { path, relPath, mode, baseDoc, proposedDoc, generatedCode, from, to }
  let lastSnapshot = null; // { path, doc, from, to }

  const barEl = document.getElementById("ai-bar");
  const promptInput = document.getElementById("ai-prompt-input");
  const sendBtn = document.getElementById("btn-ai-send");
  const stopBtn = document.getElementById("btn-ai-stop");
  const revertBtn = document.getElementById("btn-ai-revert");
  const histBtn = document.getElementById("btn-ai-history");
  const statusEl = document.getElementById("ai-status-text");
  const modelPill = document.getElementById("ai-model-pill");

  const reviewBox = document.getElementById("ai-review-box");
  const reviewTargetEl = document.getElementById("ai-review-target");
  const reviewStatsEl = document.getElementById("ai-diff-stats");
  const diffBodyEl = document.getElementById("ai-diff-body");
  const applyBtn = document.getElementById("btn-ai-apply");
  const discardBtn = document.getElementById("btn-ai-discard");

  const historyBox = document.getElementById("ai-history-box");
  const historyListEl = document.getElementById("ai-history-list");
  const clearHistoryBtn = document.getElementById("btn-ai-clear-history");

  const cfgPresetBtns = document.querySelectorAll("[data-ai-preset]");
  const cfgBaseUrl = document.getElementById("ai-cfg-baseurl");
  const cfgApiKey = document.getElementById("ai-cfg-apikey");
  const cfgModel = document.getElementById("ai-cfg-model");
  const cfgMaxTokens = document.getElementById("ai-cfg-max-tokens");
  const cfgReasoning = document.getElementById("ai-cfg-reasoning");
  const cfgHint = document.getElementById("ai-cfg-hint");
  const cfgStatus = document.getElementById("ai-cfg-status");
  const cfgTestBtn = document.getElementById("btn-test-ai-cfg");

  function isRunning() {
    return activeRequest !== null;
  }

  function logDiag(reqId, msg) {
    ctx.logPanel(`[AI #${reqId}] ${sanitizeLogText(msg)}`);
  }

  function setStatus(text, isBusy = false) {
    if (!statusEl) return;
    statusEl.textContent = sanitizeLogText(text);
    statusEl.classList.toggle("busy", isBusy);
  }

  function recordHistory({ mode, model, prompt, file, summary }) {
    const ws = ctx.getWorkspaceRoot();
    if (!ws) return;
    const list = loadWorkspaceHistory(ws);
    list.unshift({
      ts: Date.now(),
      mode,
      model: String(model || "").split("/").pop(),
      prompt: sanitizeLogText(prompt).slice(0, 200),
      file: file || "-",
      summary: sanitizeLogText(summary).slice(0, 80),
    });
    saveWorkspaceHistory(ws, list);
    if (historyBox && !historyBox.classList.contains("hidden")) {
      renderHistoryList();
    }
  }

  function renderHistoryList() {
    if (!historyListEl) return;
    const ws = ctx.getWorkspaceRoot();
    const list = loadWorkspaceHistory(ws);
    historyListEl.innerHTML = "";
    if (!list.length) {
      historyListEl.innerHTML =
        '<div class="ai-hist-empty">Belum ada riwayat AI di workspace ini.</div>';
      return;
    }
    for (const item of list) {
      const row = document.createElement("button");
      row.className = "ai-hist-item";
      const d = new Date(item.ts);
      const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(
        d.getMinutes()
      ).padStart(2, "0")}`;
      const modeLabel =
        item.mode === "chat" ? "Ask" : item.mode === "rewrite" ? "Tulis Ulang" : "Sisipkan";
      row.innerHTML = `
        <div class="ai-hist-top">
          <span class="ai-hist-mode">${modeLabel}</span>
          <span class="ai-hist-meta">${item.file} · ${item.model} · ${timeStr}</span>
        </div>
        <div class="ai-hist-prompt"></div>
        <div class="ai-hist-summary"></div>
      `;
      row.querySelector(".ai-hist-prompt").textContent = item.prompt;
      row.querySelector(".ai-hist-summary").textContent = item.summary;
      row.addEventListener("click", () => {
        if (promptInput) {
          promptInput.value = item.prompt;
          promptInput.focus();
        }
        aiMode = item.mode === "chat" || item.mode === "rewrite" ? item.mode : "insert";
        if (historyBox) historyBox.classList.add("hidden");
        syncUiState();
      });
      historyListEl.appendChild(row);
    }
  }

  function clearReviewBox() {
    pendingEdit = null;
    if (reviewBox) reviewBox.classList.add("hidden");
    if (diffBodyEl) diffBodyEl.innerHTML = "";
    if (reviewStatsEl) reviewStatsEl.textContent = "";
    if (applyBtn) applyBtn.disabled = true;
  }

  function renderDiffPreview(oldDoc, newDoc, relPath) {
    if (!reviewBox || !diffBodyEl) return;
    const diff = computeLineDiff(oldDoc, newDoc, 2);
    reviewBox.classList.remove("hidden");
    if (reviewTargetEl) reviewTargetEl.textContent = relPath;

    if (!diff.changed) {
      if (reviewStatsEl) reviewStatsEl.textContent = "Tidak berubah";
      diffBodyEl.innerHTML =
        '<div class="diff-line ctx">Tidak ada perubahan kode dibanding file saat ini.</div>';
      if (applyBtn) applyBtn.disabled = true;
      return diff;
    }

    if (reviewStatsEl) {
      reviewStatsEl.innerHTML = `<span class="stat-add">+${diff.added}</span> <span class="stat-del">-${diff.removed}</span>`;
    }

    const frag = document.createDocumentFragment();
    const maxRenderRows = 250;
    const rowsToShow = diff.rows.slice(0, maxRenderRows);
    for (const r of rowsToShow) {
      const div = document.createElement("div");
      div.className = `diff-line ${r.type}`;
      const prefix =
        r.type === "add" ? "+" : r.type === "del" ? "-" : r.type === "sep" ? "" : " ";
      div.textContent = r.type === "sep" ? "···" : `${prefix} ${r.line}`;
      frag.appendChild(div);
    }
    if (diff.rows.length > maxRenderRows) {
      const more = document.createElement("div");
      more.className = "diff-line sep";
      more.textContent = `··· +${diff.rows.length - maxRenderRows} baris lainnya ···`;
      frag.appendChild(more);
    }

    diffBodyEl.innerHTML = "";
    diffBodyEl.appendChild(frag);
    if (applyBtn) applyBtn.disabled = false;
    return diff;
  }

  function syncUiState() {
    const running = isRunning();
    if (modelPill) {
      modelPill.textContent = aiConfig.model
        ? aiConfig.model.split("/").pop()
        : "Atur API";
      modelPill.classList.toggle("unconfigured", !aiConfig.apiKey);
    }
    if (sendBtn) sendBtn.classList.toggle("hidden", running);
    if (stopBtn) stopBtn.classList.toggle("hidden", !running);

    const activePath = ctx.getActivePath();
    const canRevert =
      !running && lastSnapshot && activePath && lastSnapshot.path === activePath;
    if (revertBtn) revertBtn.classList.toggle("hidden", !canRevert);

    if (applyBtn && pendingEdit && !running) {
      applyBtn.disabled =
        activePath !== pendingEdit.path || !pendingEdit.generatedCode.trim();
    }

    document.querySelectorAll("[data-ai-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.aiMode === aiMode);
    });
  }

  function emitEvent(ev) {
    if (!activeRequest || ev.requestId !== activeRequest.id) return;
    switch (ev.type) {
      case "ai_started":
        setStatus(ev.status || "Menyiapkan konteks...", true);
        break;
      case "ai_status":
        setStatus(ev.status, true);
        break;
      case "ai_completed":
        setStatus(ev.status || "Selesai", false);
        break;
      case "ai_cancelled":
        setStatus(ev.status || "Dibatalkan", false);
        break;
      case "ai_error":
        setStatus(`Error: ${ev.message}`, false);
        break;
    }
  }

  function cancelActiveRequest(reason = "user") {
    if (!activeRequest) return;
    const req = activeRequest;
    req.cancelledBy = reason;
    if (req.waitTimer) clearInterval(req.waitTimer);
    if (req.batcher) req.batcher.stop();
    try {
      req.abortCtrl.abort(reason);
    } catch {}
    if (reason === "user") {
      emitEvent({
        requestId: req.id,
        type: "ai_cancelled",
        status: `Dihentikan (${req.totalChars || 0} karakter diterima, file tidak diubah)`,
      });
      logDiag(req.id, `cancelled by user after ${req.totalChars || 0} chars`);
      ctx.showToast("Permintaan AI dibatalkan");
    } else if (reason === "replaced") {
      logDiag(req.id, "cancelled because a new request started");
    }
    activeRequest = null;
    syncUiState();
  }

  function applyPresetToModal(presetKey) {
    const p = AI_PRESETS[presetKey] || AI_PRESETS.custom;
    cfgPresetBtns.forEach((b) =>
      b.classList.toggle("active", b.dataset.aiPreset === presetKey)
    );
    if (presetKey !== "custom") {
      cfgBaseUrl.value = p.baseUrl;
      cfgModel.value = p.model;
      if (cfgReasoning) cfgReasoning.value = p.reasoningEffort || "";
    }
    if (cfgHint) cfgHint.textContent = p.hint;
  }

  function openAiConfigModal() {
    cfgBaseUrl.value = aiConfig.baseUrl || "";
    cfgApiKey.value = aiConfig.apiKey || "";
    cfgModel.value = aiConfig.model || "";
    if (cfgMaxTokens) cfgMaxTokens.value = String(aiConfig.maxTokens || 0);
    if (cfgReasoning) cfgReasoning.value = aiConfig.reasoningEffort || "";
    const presetKey = AI_PRESETS[aiConfig.preset] ? aiConfig.preset : "custom";
    cfgPresetBtns.forEach((b) =>
      b.classList.toggle("active", b.dataset.aiPreset === presetKey)
    );
    if (cfgHint)
      cfgHint.textContent = (AI_PRESETS[presetKey] || AI_PRESETS.custom).hint;
    if (cfgStatus) {
      cfgStatus.textContent = aiConfig.apiKey
        ? "API Key tersimpan lokal di perangkat."
        : "Masukkan API key gratis dari Gemini, Groq, atau OpenRouter.";
    }
    ctx.openModal("ai-config-modal");
  }

  function toggleAiBar(forceOpen) {
    if (!barEl) return;
    if (!ctx.getWorkspaceRoot()) {
      ctx.showToast("Buka folder proyek dulu");
      return;
    }
    const willOpen =
      typeof forceOpen === "boolean"
        ? forceOpen
        : barEl.classList.contains("hidden");
    barEl.classList.toggle("hidden", !willOpen);
    document
      .getElementById("btn-ai-toggle")
      ?.classList.toggle("active-ai", willOpen);
    syncUiState();
    if (willOpen) {
      if (!aiConfig.apiKey) {
        openAiConfigModal();
      } else {
        setTimeout(() => promptInput?.focus(), 50);
      }
    }
  }

  function buildMessages(userPrompt) {
    const view = ctx.getEditorView();
    const tab = ctx.getActiveTab();
    const activePath = ctx.getActivePath();
    const filename = tab ? tab.name : "untitled.txt";
    const rel = activePath ? ctx.relToRoot(activePath) : filename;
    const langLabel = ctx.detectLanguage(filename).label;
    const docText = view ? view.state.doc.toString() : "";
    const sel = view ? view.state.selection.main : { from: 0, to: 0 };
    const selectedText =
      view && sel.from !== sel.to ? view.state.sliceDoc(sel.from, sel.to) : "";

    const maxContextChars = 12_000;
    const trimmedDoc =
      docText.length > maxContextChars
        ? docText.slice(0, maxContextChars) + "\n/* ...konteks file dipotong... */"
        : docText;

    if (aiMode === "chat") {
      return [
        {
          role: "system",
          content:
            "Kamu adalah asisten coding di AdCode (Mode Ask). Jawab singkat, jelas, dan langsung ke solusi dalam Bahasa Indonesia. Jangan mengarang isi file yang tidak diberikan.",
        },
        {
          role: "user",
          content: `File aktif: ${rel} (${langLabel})\n${
            selectedText
              ? `Kode yang diseleksi:\n\`\`\`\n${selectedText}\n\`\`\`\n\n`
              : trimmedDoc
              ? `Isi file saat ini:\n\`\`\`\n${trimmedDoc}\n\`\`\`\n\n`
              : ""
          }Instruksi pengguna:\n${userPrompt}`,
        },
      ];
    }

    if (aiMode === "rewrite") {
      return [
        {
          role: "system",
          content:
            "Kamu adalah mesin editor kode di AdCode (Mode Tulis Ulang). Patuhi instruksi pengguna secara tepat dan pertahankan bagian kode lain yang tidak diminta diubah. Keluarkan HANYA isi file kode final yang lengkap dan valid, tanpa penjelasan, tanpa salam, dan tanpa pembungkus markdown ```.",
        },
        {
          role: "user",
          content: `File target: ${rel} (${langLabel})\n\nIsi file saat ini:\n${trimmedDoc}\n\nInstruksi pengguna (prioritas utama):\n${userPrompt}`,
        },
      ];
    }

    const beforeCursor = docText.slice(Math.max(0, sel.from - 3000), sel.from);
    const afterCursor = docText.slice(sel.to, Math.min(docText.length, sel.to + 1500));

    return [
      {
        role: "system",
        content:
          "Kamu adalah mesin editor kode di AdCode (Mode Sisipkan/Ganti). Patuhi instruksi pengguna secara tepat. Keluarkan HANYA potongan kode murni untuk disisipkan di posisi kursor (atau menggantikan teks yang diseleksi). Jangan tulis ulang bagian kode di luar target, jangan tambah penjelasan, dan jangan pakai pembungkus markdown ```.",
      },
      {
        role: "user",
        content: `File target: ${rel} (${langLabel})\n\n--- KODE SEBELUM KURSOR ---\n${beforeCursor}\n${
          selectedText
            ? `\n--- TEKS TERSELEKSI (GANTI HANYA BAGIAN INI) ---\n${selectedText}\n`
            : "\n--- POSISI KURSOR DI SINI ---\n"
        }\n--- KODE SESUDAH KURSOR ---\n${afterCursor}\n\nInstruksi pengguna (prioritas utama):\n${userPrompt}`,
      },
    ];
  }

  async function streamOpenAICompatible(cfg, messages, abortCtrl, callbacks) {
    const endpoint = normalizeCompletionsUrl(cfg.baseUrl);
    if (!endpoint) throw new Error("Base URL belum diisi");
    if (!cfg.apiKey) throw new Error("API Key belum diisi");
    if (!cfg.model) throw new Error("Model ID belum diisi");

    const headers = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${cfg.apiKey}`,
    };
    const isOpenRouter = endpoint.includes("openrouter.ai");
    if (isOpenRouter) {
      headers["HTTP-Referer"] = "https://github.com/astrojago/Adcode";
      headers["X-Title"] = "AdCode";
    }

    const bodyObj = {
      model: cfg.model,
      messages,
      stream: true,
      temperature: 0.2,
    };
    if (Number(cfg.maxTokens) > 0) {
      bodyObj.max_tokens = Number(cfg.maxTokens);
    }
    if (cfg.reasoningEffort) {
      bodyObj.reasoning_effort = cfg.reasoningEffort;
    }

    let timeoutReason = "";
    const connectTimer = setTimeout(() => {
      timeoutReason = `Timeout koneksi (server AI tidak merespons dalam ${Math.round(CONNECT_TIMEOUT_MS / 1000)} detik)`;
      abortCtrl.abort("connect_timeout");
    }, CONNECT_TIMEOUT_MS);

    const totalTimer = setTimeout(() => {
      timeoutReason = "Timeout total permintaan (melebihi 120 detik)";
      abortCtrl.abort("total_timeout");
    }, TOTAL_TIMEOUT_MS);

    let idleTimer = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        timeoutReason = `Stream terhenti (tidak ada data baru selama ${Math.round(IDLE_CHUNK_TIMEOUT_MS / 1000)} detik)`;
        abortCtrl.abort("idle_timeout");
      }, IDLE_CHUNK_TIMEOUT_MS);
    };

    let reader = null;
    try {
      const resp = await fetch(endpoint, {
        method: "POST",
        headers,
        signal: abortCtrl.signal,
        body: JSON.stringify(bodyObj),
      });
      clearTimeout(connectTimer);

      if (!resp.ok) {
        let errText = "";
        try {
          errText = await resp.text();
        } catch {}
        let parsedMsg = errText;
        try {
          const j = JSON.parse(errText);
          parsedMsg = j?.error?.message || j?.message || errText;
        } catch {}
        throw new Error(
          `HTTP ${resp.status}: ${sanitizeLogText(parsedMsg).slice(0, 220)}`
        );
      }

      const contentType = (resp.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("application/json")) {
        const data = await resp.json();
        const text = data?.choices?.[0]?.message?.content || "";
        callbacks.onStreamMode?.("non-streaming-json");
        if (text) callbacks.onContent(text);
        return { streamMode: "non-streaming-json", chunkCount: text ? 1 : 0 };
      }

      if (!resp.body || !resp.body.getReader) {
        callbacks.onStreamMode?.("buffered-text");
        const raw = await resp.text();
        const { events } = parseSseBuffer(raw, true);
        let chunkCount = 0;
        for (const ev of events) {
          if (ev.type === "reasoning") callbacks.onReasoning?.(ev.text);
          if (ev.type === "content") {
            chunkCount++;
            callbacks.onContent(ev.text);
          }
        }
        return { streamMode: "buffered-text", chunkCount };
      }

      callbacks.onStreamMode?.("sse");
      reader = resp.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let sseBuf = "";
      let chunkCount = 0;
      resetIdleTimer();

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        resetIdleTimer();
        sseBuf += decoder.decode(value, { stream: true });
        const parsed = parseSseBuffer(sseBuf, false);
        sseBuf = parsed.rest;

        for (const ev of parsed.events) {
          if (ev.type === "reasoning") callbacks.onReasoning?.(ev.text);
          if (ev.type === "content") {
            chunkCount++;
            callbacks.onContent(ev.text);
          }
        }
        if (parsed.done) break;
      }

      sseBuf += decoder.decode();
      if (sseBuf.trim()) {
        const parsed = parseSseBuffer(sseBuf, true);
        for (const ev of parsed.events) {
          if (ev.type === "reasoning") callbacks.onReasoning?.(ev.text);
          if (ev.type === "content") {
            chunkCount++;
            callbacks.onContent(ev.text);
          }
        }
      }

      return { streamMode: "sse", chunkCount };
    } catch (err) {
      if (timeoutReason) {
        throw new Error(timeoutReason);
      }
      throw err;
    } finally {
      clearTimeout(connectTimer);
      clearTimeout(totalTimer);
      if (idleTimer) clearTimeout(idleTimer);
      if (reader) {
        try {
          await reader.cancel();
        } catch {}
      }
    }
  }

  async function runAiPrompt() {
    const prompt = promptInput ? promptInput.value.trim() : "";
    if (!prompt) {
      ctx.showToast("Ketik instruksi untuk AI dulu");
      promptInput?.focus();
      return;
    }
    if (!aiConfig.apiKey) {
      ctx.showToast("Isi API Key dulu di AI Config");
      openAiConfigModal();
      return;
    }

    const view = ctx.getEditorView();
    const activePath = ctx.getActivePath();
    if (aiMode !== "chat" && (!view || !activePath)) {
      ctx.showToast("Buka file dulu agar AI bisa mengusulkan perubahan");
      return;
    }

    if (historyBox) historyBox.classList.add("hidden");

    if (activeRequest) {
      cancelActiveRequest("replaced");
    }

    const reqId = ++reqSeq;
    const abortCtrl = new AbortController();
    const startedAt = Date.now();
    const modelShort = aiConfig.model.split("/").pop();
    const relPath = activePath ? ctx.relToRoot(activePath) : "-";
    const reqState = {
      id: reqId,
      abortCtrl,
      batcher: null,
      waitTimer: null,
      cancelledBy: null,
      totalChars: 0,
      firstTokenAt: 0,
      streamMode: "unknown",
    };
    activeRequest = reqState;

    const messages = buildMessages(prompt);
    logDiag(reqId, `start mode=${aiMode} model=${aiConfig.model}`);

    emitEvent({
      requestId: reqId,
      type: "ai_started",
      status: `Mengirim instruksi ke ${modelShort}...`,
    });

    let thinkChars = 0;
    reqState.waitTimer = setInterval(() => {
      if (!activeRequest || activeRequest.id !== reqId || reqState.firstTokenAt) return;
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      if (thinkChars > 0) {
        emitEvent({
          requestId: reqId,
          type: "ai_status",
          status: `AI sedang berpikir (${secs}d, ${thinkChars} kar)...`,
        });
      } else if (secs >= SLOW_WARNING_SECS) {
        emitEvent({
          requestId: reqId,
          type: "ai_status",
          status: `Masih menunggu respons ${modelShort} (${secs}d) — tekan Stop jika ingin batal`,
        });
      } else {
        emitEvent({
          requestId: reqId,
          type: "ai_status",
          status: `Menunggu respons ${modelShort} (${secs}d)...`,
        });
      }
    }, 500);

    // === MODE ASK (read-only, never modifies file) ===
    if (aiMode === "chat") {
      clearReviewBox();
      syncUiState();
      ctx.openBottomPanel("log");
      ctx.logPanel(`AI Ask (${modelShort}) > ${prompt}`);
      const outEl = document.getElementById("panel-output");

      const chatBatcher = createFrameBatcher((batch) => {
        if (!activeRequest || activeRequest.id !== reqId) return;
        outEl.textContent += batch;
        outEl.scrollTop = outEl.scrollHeight;
      });
      reqState.batcher = chatBatcher;

      try {
        const meta = await streamOpenAICompatible(aiConfig, messages, abortCtrl, {
          onStreamMode: (m) => {
            reqState.streamMode = m;
          },
          onReasoning: (r) => {
            if (!activeRequest || activeRequest.id !== reqId) return;
            thinkChars += r.length;
          },
          onContent: (chunk) => {
            if (!activeRequest || activeRequest.id !== reqId) return;
            if (!reqState.firstTokenAt) {
              reqState.firstTokenAt = Date.now();
              clearInterval(reqState.waitTimer);
              emitEvent({
                requestId: reqId,
                type: "ai_status",
                status:
                  reqState.streamMode === "non-streaming-json"
                    ? "Provider mengirim respons non-streaming..."
                    : "AI sedang menulis jawaban...",
              });
            }
            reqState.totalChars += chunk.length;
            chatBatcher.push(chunk);
          },
        });

        if (!activeRequest || activeRequest.id !== reqId) return;
        chatBatcher.flushSync();
        outEl.textContent += "\n\n";

        const totalMs = Date.now() - startedAt;
        const ttftMs = reqState.firstTokenAt ? reqState.firstTokenAt - startedAt : totalMs;
        logDiag(
          reqId,
          `done stream=${meta.streamMode} ttft=${ttftMs}ms total=${totalMs}ms chunks=${meta.chunkCount} chars=${reqState.totalChars}`
        );

        const summary = `${reqState.totalChars} kar (${(totalMs / 1000).toFixed(1)}d)`;
        recordHistory({
          mode: "chat",
          model: aiConfig.model,
          prompt,
          file: relPath,
          summary,
        });

        emitEvent({
          requestId: reqId,
          type: "ai_completed",
          status:
            meta.streamMode === "non-streaming-json"
              ? `Selesai (non-streaming, ${(totalMs / 1000).toFixed(1)}d) — lihat tab OUTPUT`
              : `Selesai (${(totalMs / 1000).toFixed(1)}d, ${meta.chunkCount} chunk) — lihat tab OUTPUT`,
        });
        if (promptInput) promptInput.value = "";
      } catch (err) {
        if (!activeRequest || activeRequest.id !== reqId) return;
        chatBatcher.stop();
        if (err?.name === "AbortError" || reqState.cancelledBy) {
          emitEvent({ requestId: reqId, type: "ai_cancelled", status: "Dihentikan" });
        } else {
          const msg = sanitizeLogText(err?.message || String(err));
          emitEvent({ requestId: reqId, type: "ai_error", message: msg });
          ctx.showToast(`AI Error: ${msg}`);
          logDiag(reqId, `error=${msg}`);
        }
      } finally {
        clearInterval(reqState.waitTimer);
        if (activeRequest && activeRequest.id === reqId) {
          activeRequest = null;
          syncUiState();
        }
      }
      return;
    }

    // === MODE EDIT (insert / rewrite) — Editor stays usable while AI streams to Preview ===
    const sel = view.state.selection.main;
    const baseDoc = view.state.doc.toString();
    const editMode = aiMode;
    let generatedCode = "";

    pendingEdit = null;
    if (reviewBox) reviewBox.classList.remove("hidden");
    if (reviewTargetEl) reviewTargetEl.textContent = relPath;
    if (reviewStatsEl) reviewStatsEl.textContent = "Menunggu stream...";
    if (applyBtn) applyBtn.disabled = true;

    let livePre = null;
    if (diffBodyEl) {
      diffBodyEl.innerHTML = "";
      livePre = document.createElement("pre");
      livePre.className = "ai-live-pre";
      diffBodyEl.appendChild(livePre);
    }

    syncUiState();

    const previewBatcher = createFrameBatcher((batch) => {
      if (!batch || !activeRequest || activeRequest.id !== reqId) return;
      generatedCode += batch;
      reqState.totalChars = generatedCode.length;
      if (livePre) {
        livePre.textContent += batch;
        diffBodyEl.scrollTop = diffBodyEl.scrollHeight;
      }
      if (reviewStatsEl) {
        reviewStatsEl.textContent = `Streaming (${reqState.totalChars} kar)`;
      }
      emitEvent({
        requestId: reqId,
        type: "ai_status",
        status: `AI sedang menulis preview... (${reqState.totalChars} karakter)`,
      });
    });
    reqState.batcher = previewBatcher;

    const stripper = createFenceStripper((cleanChunk) => {
      if (!activeRequest || activeRequest.id !== reqId) return;
      previewBatcher.push(cleanChunk);
    });

    try {
      const meta = await streamOpenAICompatible(aiConfig, messages, abortCtrl, {
        onStreamMode: (m) => {
          reqState.streamMode = m;
        },
        onReasoning: (r) => {
          if (!activeRequest || activeRequest.id !== reqId) return;
          thinkChars += r.length;
        },
        onContent: (chunk) => {
          if (!activeRequest || activeRequest.id !== reqId) return;
          if (!reqState.firstTokenAt) {
            reqState.firstTokenAt = Date.now();
            clearInterval(reqState.waitTimer);
            emitEvent({
              requestId: reqId,
              type: "ai_status",
              status:
                reqState.streamMode === "non-streaming-json"
                  ? "Respons non-streaming diterima, menyiapkan diff..."
                  : "AI sedang menulis preview kode...",
            });
          }
          stripper.push(chunk);
        },
      });

      if (!activeRequest || activeRequest.id !== reqId) return;
      stripper.flush();
      previewBatcher.flushSync();

      const totalMs = Date.now() - startedAt;
      const ttftMs = reqState.firstTokenAt ? reqState.firstTokenAt - startedAt : totalMs;
      logDiag(
        reqId,
        `done stream=${meta.streamMode} ttft=${ttftMs}ms total=${totalMs}ms chunks=${meta.chunkCount} chars=${generatedCode.length}`
      );

      if (!generatedCode.trim()) {
        clearReviewBox();
        emitEvent({
          requestId: reqId,
          type: "ai_completed",
          status: "AI tidak mengembalikan kode (file tidak diubah)",
        });
        return;
      }

      const proposedDoc =
        editMode === "rewrite"
          ? generatedCode
          : baseDoc.slice(0, sel.from) + generatedCode + baseDoc.slice(sel.to);

      pendingEdit = {
        path: activePath,
        relPath,
        mode: editMode,
        baseDoc,
        proposedDoc,
        generatedCode,
        from: sel.from,
        to: sel.to,
      };

      const diff = renderDiffPreview(baseDoc, proposedDoc, relPath);
      const modeNote =
        meta.streamMode === "non-streaming-json" ? "non-streaming, " : "";

      recordHistory({
        mode: editMode,
        model: aiConfig.model,
        prompt,
        file: relPath,
        summary: diff && diff.changed ? `+${diff.added} / -${diff.removed}` : "Tidak berubah",
      });

      if (diff && diff.changed) {
        emitEvent({
          requestId: reqId,
          type: "ai_completed",
          status: `Preview siap (${modeNote}+${diff.added} / -${diff.removed}, ${(totalMs / 1000).toFixed(1)}d) — pilih Apply atau Discard`,
        });
        if (promptInput) promptInput.value = "";
      } else {
        emitEvent({
          requestId: reqId,
          type: "ai_completed",
          status: "Tidak ada perbedaan kode dengan file saat ini",
        });
      }
    } catch (err) {
      if (!activeRequest || activeRequest.id !== reqId) return;
      previewBatcher.stop();
      if (err?.name === "AbortError" || reqState.cancelledBy) {
        emitEvent({
          requestId: reqId,
          type: "ai_cancelled",
          status: `Dihentikan (${reqState.totalChars} karakter diterima, file tidak diubah)`,
        });
      } else {
        clearReviewBox();
        const msg = sanitizeLogText(err?.message || String(err));
        emitEvent({ requestId: reqId, type: "ai_error", message: msg });
        ctx.showToast(`AI Error: ${msg}`);
        logDiag(reqId, `error=${msg}`);
      }
    } finally {
      clearInterval(reqState.waitTimer);
      if (activeRequest && activeRequest.id === reqId) {
        activeRequest = null;
        syncUiState();
      }
    }
  }

  function applyPendingEdit() {
    const view = ctx.getEditorView();
    const activePath = ctx.getActivePath();
    const currentDoc = view ? view.state.doc.toString() : "";
    const check = validatePendingEdit(pendingEdit, activePath, currentDoc);
    if (!check.ok) {
      ctx.showToast(check.reason);
      setStatus(check.reason, false);
      return;
    }

    const edit = pendingEdit;
    const backup = {
      path: activePath,
      doc: currentDoc,
      from: edit.from,
      to: edit.to,
    };

    try {
      if (edit.mode === "rewrite") {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: edit.generatedCode },
          selection: { anchor: Math.min(edit.from, edit.generatedCode.length) },
          scrollIntoView: true,
        });
      } else {
        view.dispatch({
          changes: { from: edit.from, to: edit.to, insert: edit.generatedCode },
          selection: { anchor: edit.from + edit.generatedCode.length },
          scrollIntoView: true,
        });
      }
      lastSnapshot = backup;
      clearReviewBox();
      setStatus(
        "Perubahan diterapkan — tekan Save untuk menyimpan atau Revert untuk batal",
        false
      );
      ctx.showToast("Perubahan AI diterapkan (belum di-Save)");
      syncUiState();
    } catch (err) {
      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: backup.doc },
        });
      } catch {}
      const msg = sanitizeLogText(err?.message || String(err));
      setStatus(`Gagal menerapkan perubahan (file dipulihkan): ${msg}`, false);
      ctx.showToast("Gagal menerapkan perubahan, file dipulihkan");
    }
  }

  function discardPendingEdit() {
    if (isRunning()) {
      cancelActiveRequest("user");
    }
    clearReviewBox();
    setStatus("Preview perubahan dibuang (file tidak diubah)", false);
    ctx.showToast("Perubahan AI dibuang");
    syncUiState();
  }

  function stopAi() {
    cancelActiveRequest("user");
  }

  function revertLastAiEdit() {
    const view = ctx.getEditorView();
    const activePath = ctx.getActivePath();
    if (!lastSnapshot || !view || activePath !== lastSnapshot.path) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: lastSnapshot.doc },
      selection: {
        anchor: Math.min(lastSnapshot.from, lastSnapshot.doc.length),
        head: Math.min(lastSnapshot.to, lastSnapshot.doc.length),
      },
      scrollIntoView: true,
    });
    lastSnapshot = null;
    setStatus("Kode dikembalikan seperti semula", false);
    ctx.showToast("Perubahan AI dibatalkan");
    syncUiState();
  }

  async function testAiConnection() {
    const tempCfg = {
      ...aiConfig,
      baseUrl: cfgBaseUrl.value.trim(),
      apiKey: cfgApiKey.value.trim(),
      model: cfgModel.value.trim(),
      maxTokens: cfgMaxTokens ? Number(cfgMaxTokens.value) || 0 : 0,
      reasoningEffort: cfgReasoning ? cfgReasoning.value : "",
    };
    if (!tempCfg.baseUrl || !tempCfg.apiKey || !tempCfg.model) {
      if (cfgStatus)
        cfgStatus.textContent = "Lengkapi Base URL, API Key, dan Model dulu.";
      return;
    }
    if (testAbortCtrl) {
      try {
        testAbortCtrl.abort();
      } catch {}
    }
    testAbortCtrl = new AbortController();
    if (cfgTestBtn) cfgTestBtn.disabled = true;
    if (cfgStatus) cfgStatus.textContent = "Menguji koneksi API & streaming...";
    const t0 = Date.now();
    try {
      let reply = "";
      const meta = await streamOpenAICompatible(
        tempCfg,
        [{ role: "user", content: "Balas dengan satu kata: OK" }],
        testAbortCtrl,
        {
          onContent: (c) => {
            reply += c;
          },
        }
      );
      aiConfig = tempCfg;
      saveAiConfig(aiConfig);
      syncUiState();
      const ms = Date.now() - t0;
      if (cfgStatus) {
        cfgStatus.textContent = `Terhubung (${meta.streamMode}, ${ms}ms)! Respons: "${reply.trim().slice(0, 40) || "OK"}"`;
      }
      ctx.showToast("Koneksi AI berhasil!");
    } catch (err) {
      if (cfgStatus)
        cfgStatus.textContent = `Gagal: ${sanitizeLogText(err?.message || String(err))}`;
    } finally {
      testAbortCtrl = null;
      if (cfgTestBtn) cfgTestBtn.disabled = false;
    }
  }

  // Bind UI events
  document.getElementById("btn-ai-toggle")?.addEventListener("click", () => toggleAiBar());
  document.getElementById("btn-ai-close")?.addEventListener("click", () => toggleAiBar(false));
  document.getElementById("btn-ai-config")?.addEventListener("click", () => openAiConfigModal());
  modelPill?.addEventListener("click", () => openAiConfigModal());
  sendBtn?.addEventListener("click", () => runAiPrompt());
  stopBtn?.addEventListener("click", () => stopAi());
  revertBtn?.addEventListener("click", () => revertLastAiEdit());
  applyBtn?.addEventListener("click", () => applyPendingEdit());
  discardBtn?.addEventListener("click", () => discardPendingEdit());

  histBtn?.addEventListener("click", () => {
    if (!historyBox) return;
    const willShow = historyBox.classList.contains("hidden");
    historyBox.classList.toggle("hidden", !willShow);
    if (willShow) renderHistoryList();
  });
  clearHistoryBtn?.addEventListener("click", () => {
    const ws = ctx.getWorkspaceRoot();
    if (!ws) return;
    saveWorkspaceHistory(ws, []);
    renderHistoryList();
    ctx.showToast("Riwayat AI dibersihkan");
  });

  promptInput?.addEventListener("focus", () => {
    setTimeout(() => {
      try {
        promptInput.scrollIntoView({ block: "nearest" });
      } catch {}
    }, 120);
  });

  promptInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      runAiPrompt();
    }
  });

  document.querySelectorAll("[data-ai-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      aiMode = btn.dataset.aiMode;
      if (promptInput) {
        promptInput.placeholder =
          aiMode === "rewrite"
            ? "Suruh AI tulis ulang file ini (tampil di preview diff dulu)..."
            : aiMode === "chat"
            ? "Tanya AI soal kode di file ini (tidak mengubah file)..."
            : "Suruh AI edit/sisipkan kode di kursor atau seleksi...";
      }
      syncUiState();
    });
  });

  cfgPresetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      aiConfig.preset = btn.dataset.aiPreset;
      applyPresetToModal(btn.dataset.aiPreset);
    });
  });
  document
    .getElementById("btn-close-ai-cfg")
    ?.addEventListener("click", () => ctx.closeModal("ai-config-modal"));
  document
    .getElementById("btn-cancel-ai-cfg")
    ?.addEventListener("click", () => ctx.closeModal("ai-config-modal"));
  cfgTestBtn?.addEventListener("click", () => testAiConnection());
  document.getElementById("btn-save-ai-cfg")?.addEventListener("click", () => {
    const activePresetBtn = document.querySelector("[data-ai-preset].active");
    aiConfig = {
      preset: activePresetBtn ? activePresetBtn.dataset.aiPreset : "custom",
      baseUrl: cfgBaseUrl.value.trim(),
      apiKey: cfgApiKey.value.trim(),
      model: cfgModel.value.trim(),
      maxTokens: cfgMaxTokens ? Number(cfgMaxTokens.value) || 0 : 0,
      reasoningEffort: cfgReasoning ? cfgReasoning.value : "",
    };
    saveAiConfig(aiConfig);
    ctx.closeModal("ai-config-modal");
    syncUiState();
    ctx.showToast("Pengaturan AI disimpan");
  });

  syncUiState();

  return {
    toggleAiBar,
    openAiConfigModal,
    syncUiState,
    stopAi,
  };
}
