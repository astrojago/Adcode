const AI_CFG_KEY = "adcode_ai_cfg";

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
    hint: "Ambil API key gratis di console.groq.com — streaming super ngebut untuk live-typing.",
  },
  openrouter: {
    label: "OpenRouter (:free)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "nvidia/nemotron-3.5-lightning:free",
    hint: "Ambil API key gratis di openrouter.ai. Model lightning jauh lebih cepat dibanding openrouter/free.",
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

function normalizeCompletionsUrl(baseUrl) {
  const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean}/chat/completions`;
}

/**
 * Strips leading ```lang\n and trailing ``` fences in real time during SSE streaming
 * so only clean code is typed into CodeMirror 6.
 */
function createFenceStripper(onText) {
  let stage = "leading"; // "leading" | "body"
  let leadBuf = "";
  let tailBuf = "";

  const emitBody = (text) => {
    if (!text) return;
    tailBuf += text;
    const lastNl = tailBuf.lastIndexOf("\n");
    if (lastNl >= 0) {
      const afterNl = tailBuf.slice(lastNl + 1);
      if (/^[`\s]*$/.test(afterNl) && afterNl.length <= 12) {
        const safe = tailBuf.slice(0, lastNl + 1);
        if (safe) onText(safe);
        tailBuf = afterNl;
        return;
      }
    }
    const m = tailBuf.match(/(\r?\n?`{1,3}\s*)$/);
    if (m) {
      const safe = tailBuf.slice(0, tailBuf.length - m[1].length);
      if (safe) onText(safe);
      tailBuf = m[1];
    } else {
      onText(tailBuf);
      tailBuf = "";
    }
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
        const cleaned = leadBuf.replace(/^\s*```[^\n]*\n?/, "");
        if (cleaned) onText(cleaned);
        leadBuf = "";
      }
      if (tailBuf) {
        const cleaned = tailBuf.replace(/\r?\n?```\s*$/, "");
        if (cleaned) onText(cleaned);
        tailBuf = "";
      }
    },
  };
}

/**
 * Smooth 60fps typewriter queue so even if an API/WebView delivers a large burst,
 * the code always visibly types character-by-character into CodeMirror 6.
 */
function createTypewriter(onWriteChunk) {
  let queue = "";
  let rafId = null;
  let stopped = false;
  let doneResolvers = [];

  const notifyIfEmpty = () => {
    if (!queue && !rafId) {
      const list = doneResolvers;
      doneResolvers = [];
      list.forEach((fn) => fn());
    }
  };

  const tick = () => {
    rafId = null;
    if (stopped) {
      queue = "";
      notifyIfEmpty();
      return;
    }
    if (!queue) {
      notifyIfEmpty();
      return;
    }
    // Dynamic pacing: visibly smooth (~3 chars/frame normally), speeds up gracefully on huge bursts
    const len = queue.length;
    const step =
      len > 800 ? 24 :
      len > 300 ? 12 :
      len > 120 ? 6 :
      len > 40 ? 4 : 2;
    const slice = queue.slice(0, step);
    queue = queue.slice(step);
    onWriteChunk(slice);

    if (queue.length > 0 && !stopped) {
      rafId = requestAnimationFrame(tick);
    } else {
      notifyIfEmpty();
    }
  };

  return {
    enqueue(text) {
      if (!text || stopped) return;
      queue += text;
      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    },
    stop() {
      stopped = true;
      queue = "";
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      notifyIfEmpty();
    },
    waitUntilDone() {
      if (!queue && !rafId) return Promise.resolve();
      return new Promise((resolve) => doneResolvers.push(resolve));
    },
  };
}

export function initAI(ctx) {
  let aiConfig = loadAiConfig();
  let aiMode = "insert"; // "insert" | "rewrite" | "chat"
  let aiRunning = false;
  let abortCtrl = null;
  let activeTypewriter = null;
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

  function setStatus(text, isBusy = false) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.classList.toggle("busy", isBusy);
  }

  function syncUiState() {
    if (modelPill) {
      modelPill.textContent = aiConfig.model
        ? aiConfig.model.split("/").pop()
        : "Atur API";
      modelPill.classList.toggle("unconfigured", !aiConfig.apiKey);
    }
    if (sendBtn) sendBtn.classList.toggle("hidden", aiRunning);
    if (stopBtn) stopBtn.classList.toggle("hidden", !aiRunning);
    if (promptInput) promptInput.disabled = aiRunning;

    const activePath = ctx.getActivePath();
    const canRevert =
      !aiRunning && lastSnapshot && activePath && lastSnapshot.path === activePath;
    if (revertBtn) revertBtn.classList.toggle("hidden", !canRevert);

    document.querySelectorAll("[data-ai-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.aiMode === aiMode);
    });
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

    const maxContextChars = 14000;
    const trimmedDoc =
      docText.length > maxContextChars
        ? docText.slice(0, maxContextChars) + "\n/* ...dipotong... */"
        : docText;

    if (aiMode === "chat") {
      return [
        {
          role: "system",
          content:
            "Kamu adalah asisten coding ahli di dalam editor AdCode. Jawab singkat, jelas, dan langsung pada solusi dalam Bahasa Indonesia.",
        },
        {
          role: "user",
          content: `File aktif: ${rel} (${langLabel})\n${
            selectedText
              ? `Kode yang diseleksi:\n\`\`\`\n${selectedText}\n\`\`\`\n\n`
              : trimmedDoc
              ? `Isi file saat ini:\n\`\`\`\n${trimmedDoc}\n\`\`\`\n\n`
              : ""
          }Permintaan: ${userPrompt}`,
        },
      ];
    }

    if (aiMode === "rewrite") {
      return [
        {
          role: "system",
          content:
            "Kamu adalah mesin penulis kode langsung di editor AdCode. Keluarkan HANYA isi file kode final yang lengkap dan valid. JANGAN sertakan penjelasan, salam, atau blok markdown ```.",
        },
        {
          role: "user",
          content: `File: ${rel} (${langLabel})\nIsi file saat ini:\n${trimmedDoc}\n\nInstruksi untuk menulis ulang file ini:\n${userPrompt}`,
        },
      ];
    }

    const beforeCursor = docText.slice(Math.max(0, sel.from - 3000), sel.from);
    const afterCursor = docText.slice(sel.to, Math.min(docText.length, sel.to + 1500));

    return [
      {
        role: "system",
        content:
          "Kamu adalah mesin penulis kode langsung di editor AdCode. Keluarkan HANYA potongan kode murni yang akan langsung disisipkan di posisi kursor (atau menggantikan teks yang diseleksi). JANGAN tulis ulang bagian kode yang sudah ada di luar seleksi, JANGAN tambahkan penjelasan, dan JANGAN gunakan pembungkus markdown ```.",
      },
      {
        role: "user",
        content: `File: ${rel} (${langLabel})\n\n--- KODE SEBELUM KURSOR ---\n${beforeCursor}\n${
          selectedText
            ? `\n--- TEKS YANG DISELEKSI (GANTI BAGIAN INI) ---\n${selectedText}\n`
            : "\n--- POSISI KURSOR DI SINI ---\n"
        }\n--- KODE SESUDAH KURSOR ---\n${afterCursor}\n\nInstruksi:\n${userPrompt}`,
      },
    ];
  }

  async function streamOpenAICompatible(messages, { onContent, onReasoning }) {
    const endpoint = normalizeCompletionsUrl(aiConfig.baseUrl);
    if (!endpoint) throw new Error("Base URL belum diisi");
    if (!aiConfig.apiKey) throw new Error("API Key belum diisi");
    if (!aiConfig.model) throw new Error("Model ID belum diisi");

    abortCtrl = new AbortController();
    const headers = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${aiConfig.apiKey}`,
    };
    const isOpenRouter = endpoint.includes("openrouter.ai");
    if (isOpenRouter) {
      headers["HTTP-Referer"] = "https://github.com/astrojago/Adcode";
      headers["X-Title"] = "AdCode";
    }

    const bodyObj = {
      model: aiConfig.model,
      messages,
      stream: true,
      temperature: 0.2,
    };
    // Avoid slow hidden chain-of-thought on OpenRouter models that support reasoning toggle
    if (isOpenRouter) {
      bodyObj.reasoning = { effort: "low", exclude: true };
    }

    const resp = await fetch(endpoint, {
      method: "POST",
      headers,
      signal: abortCtrl.signal,
      body: JSON.stringify(bodyObj),
    });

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
      throw new Error(`HTTP ${resp.status}: ${String(parsedMsg).slice(0, 220)}`);
    }

    const contentType = resp.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await resp.json();
      const text = data?.choices?.[0]?.message?.content || "";
      if (text) onContent(text);
      return;
    }

    if (!resp.body || !resp.body.getReader) {
      const raw = await resp.text();
      for (const line of raw.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const j = JSON.parse(payload);
          const delta = j?.choices?.[0]?.delta;
          if (delta?.content) onContent(delta.content);
        } catch {}
      }
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let sseBuf = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });
      const lines = sseBuf.split(/\r?\n/);
      sseBuf = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") return;
        try {
          const j = JSON.parse(payload);
          const delta = j?.choices?.[0]?.delta;
          if (!delta) continue;
          if ((delta.reasoning_content || delta.reasoning) && !delta.content && onReasoning) {
            onReasoning(delta.reasoning_content || delta.reasoning);
          }
          if (delta.content) {
            onContent(delta.content);
          }
        } catch {}
      }
    }
  }

  async function runAiPrompt() {
    if (aiRunning) return;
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

    aiRunning = true;
    const messages = buildMessages(prompt);

    if (aiMode === "chat") {
      syncUiState();
      setStatus("AI sedang menjawab...", true);
      ctx.openBottomPanel("log");
      ctx.logPanel(`AI (${aiConfig.model}) > ${prompt}`);
      const outEl = document.getElementById("panel-output");
      let thinkChars = 0;
      let wroteAny = false;
      try {
        await streamOpenAICompatible(messages, {
          onReasoning: (r) => {
            thinkChars += r.length;
            setStatus(`AI sedang berpikir (${thinkChars} kar)...`, true);
          },
          onContent: (chunk) => {
            if (!wroteAny) {
              wroteAny = true;
              setStatus("AI sedang menjawab...", true);
            }
            outEl.textContent += chunk;
            outEl.scrollTop = outEl.scrollHeight;
          },
        });
        outEl.textContent += "\n\n";
        setStatus("Selesai (lihat tab OUTPUT)");
        if (promptInput) promptInput.value = "";
      } catch (err) {
        if (err?.name === "AbortError") {
          setStatus("Dihentikan");
          ctx.logPanel("AI dibatalkan oleh pengguna.");
        } else {
          setStatus(`Error: ${err.message}`);
          ctx.showToast(`AI Error: ${err.message}`);
          ctx.logPanel(`AI Error: ${err.message}`);
        }
      } finally {
        aiRunning = false;
        abortCtrl = null;
        syncUiState();
      }
      return;
    }

    // Live-typing directly into CodeMirror 6 with smooth 60fps typewriter queue
    const sel = view.state.selection.main;
    lastSnapshot = {
      path: activePath,
      doc: view.state.doc.toString(),
      from: sel.from,
      to: sel.to,
    };

    let insertPos = aiMode === "rewrite" ? 0 : sel.from;
    let clearedTarget = false;
    let totalChars = 0;
    let thinkChars = 0;
    const startedAt = Date.now();
    const waitTimer = setInterval(() => {
      if (!clearedTarget && aiRunning) {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        if (thinkChars > 0) {
          setStatus(`AI sedang berpikir (${secs}d, ${thinkChars} kar)...`, true);
        } else {
          setStatus(`Menunggu respons ${aiConfig.model.split("/").pop()} (${secs}d)...`, true);
        }
      }
    }, 500);

    ctx.setEditorReadOnly(true);
    syncUiState();
    setStatus(`Menghubungkan ke ${aiConfig.model.split("/").pop()}...`, true);

    const typewriter = createTypewriter((slice) => {
      if (!slice) return;
      if (ctx.getActivePath() !== activePath) return;

      if (!clearedTarget) {
        clearedTarget = true;
        clearInterval(waitTimer);
        setStatus("AI sedang mengetik kode...", true);
        if (aiMode === "rewrite") {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: slice },
            selection: { anchor: slice.length },
            scrollIntoView: true,
          });
          insertPos = slice.length;
          totalChars += slice.length;
          return;
        }
        if (sel.from !== sel.to) {
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: slice },
            selection: { anchor: sel.from + slice.length },
            scrollIntoView: true,
          });
          insertPos = sel.from + slice.length;
          totalChars += slice.length;
          return;
        }
      }

      const safePos = Math.min(insertPos, view.state.doc.length);
      view.dispatch({
        changes: { from: safePos, insert: slice },
        selection: { anchor: safePos + slice.length },
        scrollIntoView: true,
      });
      insertPos = safePos + slice.length;
      totalChars += slice.length;
      setStatus(`AI mengetik... (${totalChars} karakter)`, true);
    });
    activeTypewriter = typewriter;

    const stripper = createFenceStripper((cleanChunk) => {
      typewriter.enqueue(cleanChunk);
    });

    try {
      await streamOpenAICompatible(messages, {
        onReasoning: (r) => {
          thinkChars += r.length;
        },
        onContent: (chunk) => stripper.push(chunk),
      });
      stripper.flush();
      await typewriter.waitUntilDone();

      if (totalChars > 0) {
        setStatus(`Selesai (${totalChars} karakter) — klik Revert jika batal`);
        if (promptInput) promptInput.value = "";
        ctx.showToast("AI selesai menulis kode");
      } else {
        lastSnapshot = null;
        setStatus("AI tidak mengembalikan kode");
      }
    } catch (err) {
      stripper.flush();
      typewriter.stop();
      if (err?.name === "AbortError") {
        setStatus(`Dihentikan (${totalChars} karakter ditulis)`);
        ctx.showToast("Pengetikan AI dihentikan");
      } else {
        if (totalChars === 0) lastSnapshot = null;
        setStatus(`Error: ${err.message}`);
        ctx.showToast(`AI Error: ${err.message}`);
        ctx.logPanel(`AI Error: ${err.message}`);
      }
    } finally {
      clearInterval(waitTimer);
      aiRunning = false;
      abortCtrl = null;
      activeTypewriter = null;
      ctx.setEditorReadOnly(false);
      syncUiState();
    }
  }

  function stopAi() {
    if (abortCtrl) abortCtrl.abort();
    if (activeTypewriter) activeTypewriter.stop();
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
    setStatus("Kode dikembalikan seperti semula");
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
    const prevCfg = aiConfig;
    aiConfig = tempCfg;
    if (cfgStatus) cfgStatus.textContent = "Menguji koneksi API...";
    try {
      let reply = "";
      await streamOpenAICompatible(
        [{ role: "user", content: "Balas dengan satu kata: OK" }],
        {
          onContent: (c) => {
            reply += c;
          },
        }
      );
      saveAiConfig(aiConfig);
      syncUiState();
      if (cfgStatus) {
        cfgStatus.textContent = `Terhubung! Respons: "${reply.trim().slice(0, 40) || "OK"}"`;
      }
      ctx.showToast("Koneksi AI berhasil!");
    } catch (err) {
      aiConfig = prevCfg;
      if (cfgStatus) cfgStatus.textContent = `Gagal: ${err.message}`;
    } finally {
      abortCtrl = null;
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
            ? "Tanya AI soal kode di file ini..."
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
  document.getElementById("btn-test-ai-cfg")?.addEventListener("click", () => testAiConnection());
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
  };
}
