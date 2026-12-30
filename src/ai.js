const AI_CFG_KEY = "adcode_ai_cfg";

const CONNECT_TIMEOUT_MS = 20_000;
const IDLE_CHUNK_TIMEOUT_MS = 30_000;
const TOTAL_TIMEOUT_MS = 120_000;
const SLOW_WARNING_SECS = 8;

export const AI_PRESETS = {
  gemini: {
    label: "Gemini (Gratis & Cepat)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-3.8-flash",
    hint: "Ambil API key gratis (tanpa kartu kredit) di aistudio.google.com — respons cepat & lancar.",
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
};

function loadAiConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_CFG_KEY) || "{}");
    return { ...defaultAiConfig, ...saved };
  } catch {
    return { ...defaultAiConfig };
  }
}

function saveAiConfig(cfg) {
  localStorage.setItem(AI_CFG_KEY, JSON.stringify(cfg));
}

export function normalizeCompletionsUrl(baseUrl) {
  const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean}/chat/completions`;
}

/**
 * Redacts API keys or Bearer tokens before writing anything to logs or UI status.
 */
export function sanitizeLogText(text) {
  return String(text || "")
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_\-]{8,}|gsk_[A-Za-z0-9_\-]{8,}|AIza[0-9A-Za-z_\-]{12,}|ghp_[A-Za-z0-9]{10,})\b/g, "[REDACTED]");
}

/**
 * Parses complete SSE data lines from a buffer and returns { events, rest, done }.
 * Handles chunks split mid-line or mid-JSON safely.
 */
export function parseSseBuffer(buffer, flushAll = false) {
  const events = [];
  let done = false;
  const parts = buffer.split(/\r?\n/);
  const rest = flushAll ? "" : (parts.pop() || "");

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
          events.push({ type: "reasoning", text: String(delta.reasoning_content || delta.reasoning) });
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

    // Only hold back a potential closing fence if we saw an opening fence
    if (!hadOpeningFence) {
      onText(tailBuf);
      tailBuf = "";
      return;
    }

    const lastNl = tailBuf.lastIndexOf("\n");
    if (lastNl >= 0) {
      const afterNl = tailBuf.slice(lastNl + 1);
      // Hold back ONLY if after the last newline there are exclusively backticks/spaces (possible closing ```)
      if (/^[ \t`]*$/.test(afterNl) && afterNl.length <= 12) {
        const safe = tailBuf.slice(0, lastNl);
        if (safe) onText(safe);
        tailBuf = tailBuf.slice(lastNl); // keep leading "\n" in case closing fence needs it stripped
        return;
      }
    }

    // If tailBuf is just a leading newline + backticks, keep holding until we know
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
          if (nlIdx === -1) return; // Wait for end of opening fence line
          hadOpeningFence = true;
          const rest = trimmedStart.slice(nlIdx + 1);
          stage = "body";
          leadBuf = "";
          emitBody(rest);
        } else if (trimmedStart.length < 3 && "```".startsWith(trimmedStart)) {
          return; // Could still become ```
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
 * previous frame in one CodeMirror transaction (max 60fps, zero artificial delay).
 */
export function createFrameBatcher(onFlush, scheduleFn = (cb) => requestAnimationFrame(cb), cancelFn = (id) => cancelAnimationFrame(id)) {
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

export function initAI(ctx) {
  let aiConfig = loadAiConfig();
  let aiMode = "insert"; // "insert" | "rewrite" | "chat"
  let reqSeq = 0;
  let activeRequest = null; // { id, abortCtrl, batcher, waitTimer, cancelledBy }
  let testAbortCtrl = null;
  let lastSnapshot = null; // { path, doc, from, to }

  const barEl = document.getElementById("ai-bar");
  const promptInput = document.getElementById("ai-prompt-input");
  const sendBtn = document.getElementById("btn-ai-send");
  const stopBtn = document.getElementById("btn-ai-stop");
  const revertBtn = document.getElementById("btn-ai-revert");
  const statusEl = document.getElementById("ai-status-text");
  const modelPill = document.getElementById("ai-model-pill");

  const cfgPresetBtns = document.querySelectorAll("[data-ai-preset]");
  const cfgBaseUrl = document.getElementById("ai-cfg-baseurl");
  const cfgApiKey = document.getElementById("ai-cfg-apikey");
  const cfgModel = document.getElementById("ai-cfg-model");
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
    // Keep promptInput enabled so user can immediately type a new prompt (which cancels the old one)
    const activePath = ctx.getActivePath();
    const canRevert =
      !running && lastSnapshot && activePath && lastSnapshot.path === activePath;
    if (revertBtn) revertBtn.classList.toggle("hidden", !canRevert);

    document.querySelectorAll("[data-ai-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.aiMode === aiMode);
    });
  }

  function emitEvent(ev) {
    // Strictly ignore stale events from superseded or finished requests (P0)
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
        status: `Dihentikan (${req.totalChars || 0} karakter ditulis)`,
      });
      logDiag(req.id, `cancelled by user after ${req.totalChars || 0} chars`);
      ctx.showToast("Permintaan AI dibatalkan");
    } else if (reason === "replaced") {
      logDiag(req.id, "cancelled because a new request started");
    }
    activeRequest = null;
    ctx.setEditorReadOnly(false);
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
    }
    if (cfgHint) cfgHint.textContent = p.hint;
  }

  function openAiConfigModal() {
    cfgBaseUrl.value = aiConfig.baseUrl || "";
    cfgApiKey.value = aiConfig.apiKey || "";
    cfgModel.value = aiConfig.model || "";
    const presetKey = AI_PRESETS[aiConfig.preset] ? aiConfig.preset : "custom";
    cfgPresetBtns.forEach((b) =>
      b.classList.toggle("active", b.dataset.aiPreset === presetKey)
    );
    if (cfgHint) cfgHint.textContent = (AI_PRESETS[presetKey] || AI_PRESETS.custom).hint;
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
            "Kamu adalah mesin penulis kode langsung di editor AdCode. Patuhi instruksi pengguna secara tepat. Keluarkan HANYA isi file kode final yang lengkap dan valid, tanpa penjelasan, tanpa salam, dan tanpa pembungkus markdown ```.",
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
          "Kamu adalah mesin penulis kode langsung di editor AdCode. Patuhi instruksi pengguna secara tepat. Keluarkan HANYA potongan kode murni untuk disisipkan di posisi kursor (atau menggantikan teks yang diseleksi). Jangan tulis ulang bagian kode di luar target, jangan tambah penjelasan, dan jangan pakai pembungkus markdown ```.",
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

    let timeoutReason = "";
    const connectTimer = setTimeout(() => {
      timeoutReason = "Timeout koneksi (server AI tidak merespons dalam 20 detik)";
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
        timeoutReason = "Stream terhenti (tidak ada data baru selama 30 detik)";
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
        throw new Error(`HTTP ${resp.status}: ${sanitizeLogText(parsedMsg).slice(0, 220)}`);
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

      // Flush any trailing bytes / final SSE line without trailing newline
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
      ctx.showToast("Buka file dulu agar AI bisa menulis kode");
      return;
    }

    // If a previous request is still running, cleanly cancel it first (P0)
    if (activeRequest) {
      cancelActiveRequest("replaced");
    }

    const reqId = ++reqSeq;
    const abortCtrl = new AbortController();
    const startedAt = Date.now();
    const modelShort = aiConfig.model.split("/").pop();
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

    // === MODE ASK / CHAT (read-only, never modifies file) ===
    if (aiMode === "chat") {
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
        logDiag(reqId, `done stream=${meta.streamMode} ttft=${ttftMs}ms total=${totalMs}ms chunks=${meta.chunkCount} chars=${reqState.totalChars}`);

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

    // === MODE INSERT / REWRITE (True SSE Streaming -> Frame Batcher -> CodeMirror 6) ===
    const sel = view.state.selection.main;
    const prevSnapshot = {
      path: activePath,
      doc: view.state.doc.toString(),
      from: sel.from,
      to: sel.to,
    };
    lastSnapshot = prevSnapshot;

    let insertPos = aiMode === "rewrite" ? 0 : sel.from;
    let clearedTarget = false;

    ctx.setEditorReadOnly(true);
    syncUiState();

    const editorBatcher = createFrameBatcher((batch) => {
      if (!batch || !activeRequest || activeRequest.id !== reqId) return;
      if (ctx.getActivePath() !== activePath) return;

      if (!clearedTarget) {
        clearedTarget = true;
        if (aiMode === "rewrite") {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: batch },
            selection: { anchor: batch.length },
            scrollIntoView: true,
          });
          insertPos = batch.length;
          reqState.totalChars += batch.length;
          return;
        }
        if (sel.from !== sel.to) {
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: batch },
            selection: { anchor: sel.from + batch.length },
            scrollIntoView: true,
          });
          insertPos = sel.from + batch.length;
          reqState.totalChars += batch.length;
          return;
        }
      }

      const safePos = Math.min(insertPos, view.state.doc.length);
      view.dispatch({
        changes: { from: safePos, insert: batch },
        selection: { anchor: safePos + batch.length },
        scrollIntoView: true,
      });
      insertPos = safePos + batch.length;
      reqState.totalChars += batch.length;
      emitEvent({
        requestId: reqId,
        type: "ai_status",
        status: `AI sedang menulis... (${reqState.totalChars} karakter)`,
      });
    });
    reqState.batcher = editorBatcher;

    const stripper = createFenceStripper((cleanChunk) => {
      if (!activeRequest || activeRequest.id !== reqId) return;
      editorBatcher.push(cleanChunk);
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
                  ? "Respons non-streaming diterima, menerapkan..."
                  : "AI sedang menulis kode...",
            });
          }
          stripper.push(chunk);
        },
      });

      if (!activeRequest || activeRequest.id !== reqId) return;
      stripper.flush();
      editorBatcher.flushSync();

      const totalMs = Date.now() - startedAt;
      const ttftMs = reqState.firstTokenAt ? reqState.firstTokenAt - startedAt : totalMs;
      logDiag(reqId, `done stream=${meta.streamMode} ttft=${ttftMs}ms total=${totalMs}ms chunks=${meta.chunkCount} chars=${reqState.totalChars}`);

      if (reqState.totalChars > 0) {
        const modeNote =
          meta.streamMode === "non-streaming-json" ? "non-streaming, " : "";
        emitEvent({
          requestId: reqId,
          type: "ai_completed",
          status: `Selesai (${modeNote}${reqState.totalChars} kar, ${(totalMs / 1000).toFixed(1)}d) — klik Revert jika batal`,
        });
        if (promptInput) promptInput.value = "";
        ctx.showToast("AI selesai menulis kode");
      } else {
        lastSnapshot = null;
        emitEvent({
          requestId: reqId,
          type: "ai_completed",
          status: "AI tidak mengembalikan kode (file tidak diubah)",
        });
      }
    } catch (err) {
      if (!activeRequest || activeRequest.id !== reqId) return;
      editorBatcher.stop();
      if (err?.name === "AbortError" || reqState.cancelledBy) {
        emitEvent({
          requestId: reqId,
          type: "ai_cancelled",
          status: `Dihentikan (${reqState.totalChars} karakter ditulis)`,
        });
      } else {
        if (reqState.totalChars === 0) lastSnapshot = null;
        const msg = sanitizeLogText(err?.message || String(err));
        emitEvent({ requestId: reqId, type: "ai_error", message: msg });
        ctx.showToast(`AI Error: ${msg}`);
        logDiag(reqId, `error=${msg}`);
      }
    } finally {
      clearInterval(reqState.waitTimer);
      if (activeRequest && activeRequest.id === reqId) {
        activeRequest = null;
        ctx.setEditorReadOnly(false);
        syncUiState();
      }
    }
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
    };
    if (!tempCfg.baseUrl || !tempCfg.apiKey || !tempCfg.model) {
      if (cfgStatus) cfgStatus.textContent = "Lengkapi Base URL, API Key, dan Model dulu.";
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
      if (cfgStatus) cfgStatus.textContent = `Gagal: ${sanitizeLogText(err?.message || String(err))}`;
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
            ? "Suruh AI tulis ulang seluruh file ini..."
            : aiMode === "chat"
            ? "Tanya AI soal kode di file ini (tidak mengubah file)..."
            : "Suruh AI ketik kode di kursor / ganti seleksi...";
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
  document.getElementById("btn-close-ai-cfg")?.addEventListener("click", () => ctx.closeModal("ai-config-modal"));
  document.getElementById("btn-cancel-ai-cfg")?.addEventListener("click", () => ctx.closeModal("ai-config-modal"));
  cfgTestBtn?.addEventListener("click", () => testAiConnection());
  document.getElementById("btn-save-ai-cfg")?.addEventListener("click", () => {
    const activePresetBtn = document.querySelector("[data-ai-preset].active");
    aiConfig = {
      preset: activePresetBtn ? activePresetBtn.dataset.aiPreset : "custom",
      baseUrl: cfgBaseUrl.value.trim(),
      apiKey: cfgApiKey.value.trim(),
      model: cfgModel.value.trim(),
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
