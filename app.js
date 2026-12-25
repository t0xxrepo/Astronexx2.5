const API_CHAT = "/api/chat";
const API_IMAGE = "/api/image";
const STORAGE_KEY = "astronexx_v25_sessions";
const IMG_STORAGE_KEY = "astronexx_v25_gallery";

const state = {
  workspace: "assistant",
  accuracyMode: "high",
  sessions: [],
  activeSessionId: null,
  chatAttachments: [],
  isGenerating: false,
  abortController: null,
  bg: { preset: "nebula", intensity: 1, paused: false }
};

function showToast(msg) {
  const existing = document.querySelector(".toast-banner");
  if (existing) existing.remove();
  const el = document.createElement("div");
  el.className = "toast-banner";
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 220); }, 2400);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

function uid() {
  return "s_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) state.sessions = JSON.parse(raw) || [];
  } catch { state.sessions = []; }
  if (!state.sessions.length) {
    const s = { id: uid(), title: "New Chat", messages: [] };
    state.sessions.push(s);
    state.activeSessionId = s.id;
  } else {
    state.activeSessionId = state.sessions[0].id;
  }
  renderSessions();
  renderMessages();
  renderGallery();
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.sessions.slice(0, 40))); } catch {}
}

function getActiveSession() {
  return state.sessions.find((s) => s.id === state.activeSessionId) || state.sessions[0];
}

function createNewSession() {
  const s = { id: uid(), title: "New Chat", messages: [] };
  state.sessions.unshift(s);
  state.activeSessionId = s.id;
  state.chatAttachments = [];
  renderChatAttachments();
  saveState();
  renderSessions();
  renderMessages();
  setWorkspace("assistant");
}

function switchSession(id) {
  state.activeSessionId = id;
  renderSessions();
  renderMessages();
}

function deleteSession(id, ev) {
  if (ev) ev.stopPropagation();
  state.sessions = state.sessions.filter((s) => s.id !== id);
  if (!state.sessions.length) {
    const s = { id: uid(), title: "New Chat", messages: [] };
    state.sessions.push(s);
    state.activeSessionId = s.id;
  } else if (state.activeSessionId === id) {
    state.activeSessionId = state.sessions[0].id;
  }
  saveState();
  renderSessions();
  renderMessages();
}

function clearAllHistory() {
  state.sessions = [{ id: uid(), title: "New Chat", messages: [] }];
  state.activeSessionId = state.sessions[0].id;
  localStorage.removeItem(IMG_STORAGE_KEY);
  saveState();
  renderSessions();
  renderMessages();
  renderGallery();
  showToast("History cleared.");
}

function renderSessions() {
  const box = document.getElementById("sessions-list");
  if (!box) return;
  box.innerHTML = state.sessions.map((s) => {
    const active = s.id === state.activeSessionId;
    return `<div onclick="switchSession('${s.id}')" class="group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${active ? "bg-cyan-500/15 text-cyan-100 border border-cyan-400/30" : "text-slate-300 hover:bg-slate-800/60"}">
      <span class="truncate">${escapeHtml(s.title || "New Chat")}</span>
      <button onclick="deleteSession('${s.id}', event)" class="opacity-60 hover:opacity-100 text-rose-300 px-1" title="Delete">×</button>
    </div>`;
  }).join("");
}

function setWorkspace(ws) {
  state.workspace = ws;
  const isImg = ws === "image";
  document.getElementById("workspace-assistant").classList.toggle("hidden", isImg);
  document.getElementById("workspace-image").classList.toggle("hidden", !isImg);
  document.getElementById("ws-assistant").classList.toggle("active", !isImg);
  document.getElementById("ws-image").classList.toggle("active", isImg);
  document.getElementById("header-title").textContent = isImg ? "Image Studio" : "AI Assistant";
  toggleSidebar(false);
}

function setAccuracyMode(mode) {
  state.accuracyMode = mode;
  const high = document.getElementById("mode-high");
  const bal = document.getElementById("mode-balanced");
  if (mode === "high") {
    high.className = "px-2.5 py-1 rounded-lg text-xs font-medium bg-cyan-500/20 text-cyan-200";
    bal.className = "px-2.5 py-1 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200";
  } else {
    bal.className = "px-2.5 py-1 rounded-lg text-xs font-medium bg-cyan-500/20 text-cyan-200";
    high.className = "px-2.5 py-1 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200";
  }
}

function toggleSidebar(open) {
  const sb = document.getElementById("sidebar");
  if (!sb) return;
  if (open) sb.classList.remove("-translate-x-full");
  else if (window.innerWidth < 1024) sb.classList.add("-translate-x-full");
}

function applyTemplate(text) {
  setWorkspace("assistant");
  const input = document.getElementById("chat-input");
  input.value = text;
  input.focus();
}

function quickGenerateFromChat() {
  const input = document.getElementById("chat-input");
  const val = input.value.trim();
  setWorkspace("image");
  if (val) document.getElementById("img-prompt").value = val;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = reader.result;
      const fallback = () => resolve({
        dataUrl: rawUrl,
        base64: rawUrl.split(",")[1],
        mimeType: file.type || "image/png",
        name: file.name || "image.png"
      });
      if (!file.size || file.size <= 700 * 1024 || file.type === "image/gif") return fallback();
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1600;
          let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          const url = canvas.toDataURL("image/jpeg", 0.84);
          resolve({ dataUrl: url, base64: url.split(",")[1], mimeType: "image/jpeg", name: file.name || "image.jpg" });
        } catch { fallback(); }
      };
      img.onerror = fallback;
      img.src = rawUrl;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleChatFileSelect(ev) {
  const files = Array.from(ev.target.files || []);
  for (const f of files.slice(0, 4)) {
    const item = await fileToBase64(f);
    state.chatAttachments.push(item);
  }
  ev.target.value = "";
  renderChatAttachments();
}

function renderChatAttachments() {
  const box = document.getElementById("chat-attachments");
  if (!box) return;
  box.innerHTML = state.chatAttachments.map((a, idx) => `
    <div class="relative inline-flex items-center gap-2 px-2 py-1 rounded-xl bg-slate-900/90 border border-slate-700 text-xs">
      <img src="${a.dataUrl}" class="w-8 h-8 rounded object-cover" alt="attachment" />
      <span class="max-w-[120px] truncate text-slate-200">${escapeHtml(a.name)}</span>
      <button onclick="removeAttachment(${idx})" class="text-rose-300 hover:text-rose-100">×</button>
    </div>
  `).join("");
}

function removeAttachment(idx) {
  state.chatAttachments.splice(idx, 1);
  renderChatAttachments();
}

function renderMessages() {
  const s = getActiveSession();
  const box = document.getElementById("chat-messages");
  if (!s || !box) return;

  if (!s.messages.length) {
    box.innerHTML = `
      <div class="max-w-2xl mx-auto mt-10 text-center space-y-3">
        <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs bg-cyan-500/10 border border-cyan-400/30 text-cyan-200">AstroNexx 2.5 Advance</div>
        <h2 class="font-display text-2xl sm:text-3xl font-bold text-white">Welcome to AstroNexx 2.5</h2>
        <p class="text-sm text-slate-400">Multi-turn reasoning, image analysis, code reviews, Markdown/JSON export, and built-in <button onclick="setWorkspace('image')" class="text-cyan-300 underline">Image Studio</button>.</p>
      </div>`;
    return;
  }

  box.innerHTML = s.messages.map((m, i) => {
    const isUser = m.role === "user";
    const parsed = window.marked ? window.marked.parse(m.text || "") : escapeHtml(m.text || "");
    const imgsHtml = (m.images || []).map((src) => `<img src="${src}" class="mt-2 rounded-xl max-w-xs border border-slate-700/70" alt="uploaded" />`).join("");
    const genImgHtml = m.generatedImage
      ? `<div class="gen-img-card"><img src="${m.generatedImage}" alt="Generated image" /><div class="gen-img-bar"><span>Generated Visual</span><button onclick="downloadDataUrl('${m.generatedImage}', 'astronexx-image.png')">Download</button></div></div>`
      : "";
    return `
      <div class="flex ${isUser ? "justify-end" : "justify-start"}">
        <div class="max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 ${isUser ? "bg-gradient-to-br from-cyan-500/25 to-indigo-500/25 border border-cyan-400/35 text-white" : "glass border border-slate-800 text-slate-100"}">
          <div class="prose prose-invert prose-sm max-w-none">${parsed}</div>
          ${imgsHtml}
          ${genImgHtml}
          <div class="mt-2 flex items-center gap-3 text-[11px] text-slate-400">
            <button onclick="copyMessage(${i})" class="hover:text-cyan-200">Copy</button>
            ${!isUser ? `<button onclick="regenerateFrom(${i})" class="hover:text-cyan-200">Regenerate</button>` : ""}
          </div>
        </div>
      </div>`;
  }).join("");
  box.scrollTop = box.scrollHeight;
}

function copyMessage(index) {
  const s = getActiveSession();
  const m = s && s.messages[index];
  if (!m) return;
  navigator.clipboard?.writeText(m.text || "");
  showToast("Copied to clipboard.");
}

function cancelActiveRequest() {
  if (state.abortController) state.abortController.abort();
  state.isGenerating = false;
  document.getElementById("stop-btn").classList.add("hidden");
  showToast("Stopped.");
}

function buildContents(messages) {
  return messages.slice(-12).map((m) => {
    const parts = [];
    if (m.text) parts.push({ text: m.text });
    for (const src of (m.images || [])) {
      const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(src);
      if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
    return { role: m.role === "user" ? "user" : "model", parts };
  }).filter((x) => x.parts.length > 0);
}

async function sendToCore(contents, mode, signal) {
  const res = await fetch(API_CHAT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents, mode }),
    signal
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  if (!data.text) throw new Error("Empty response from AstroNexx core.");
  return data.text;
}

async function sendChatMessage(overrideMessages = null) {
  if (state.isGenerating) return;
  const s = getActiveSession();
  const input = document.getElementById("chat-input");
  let prompt = input.value.trim();

  if (!overrideMessages) {
    if (!prompt && !state.chatAttachments.length) return;
    const imgs = state.chatAttachments.map((a) => a.dataUrl);
    if (s.messages.length === 0) s.title = (prompt || "Image Session").slice(0, 36);
    s.messages.push({ role: "user", text: prompt || "Analyze this image.", images: imgs });
    input.value = "";
    state.chatAttachments = [];
    renderChatAttachments();
  }

  state.isGenerating = true;
  state.abortController = new AbortController();
  document.getElementById("stop-btn").classList.remove("hidden");
  s.messages.push({ role: "model", text: "Thinking..." });
  saveState();
  renderMessages();

  try {
    const contents = buildContents(overrideMessages || s.messages.slice(0, -1));
    const reply = await sendToCore(contents, state.accuracyMode, state.abortController.signal);
    s.messages[s.messages.length - 1] = { role: "model", text: reply };
  } catch (err) {
    const msg = err && err.name === "AbortError" ? "Generation stopped." : `Error: ${err.message}`;
    s.messages[s.messages.length - 1] = { role: "model", text: msg };
  } finally {
    state.isGenerating = false;
    state.abortController = null;
    document.getElementById("stop-btn").classList.add("hidden");
    saveState();
    renderMessages();
  }
}

async function regenerateFrom(idx) {
  const s = getActiveSession();
  if (!s || state.isGenerating) return;
  const prior = s.messages.slice(0, idx);
  if (!prior.length) return;
  s.messages = prior;
  saveState();
  renderMessages();
  await sendChatMessage(prior);
}

function presetPrompt(text) {
  document.getElementById("img-prompt").value = text;
}

function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

function loadGallery() {
  try { return JSON.parse(localStorage.getItem(IMG_STORAGE_KEY) || "[]"); } catch { return []; }
}

function renderGallery() {
  const box = document.getElementById("img-gallery");
  if (!box) return;
  const items = loadGallery();
  box.innerHTML = items.map((item) => `
    <div class="gen-img-card">
      <img src="${item.dataUrl}" alt="${escapeHtml(item.prompt)}" />
      <div class="gen-img-bar">
        <span class="truncate">${escapeHtml(item.prompt)}</span>
        <button onclick="downloadDataUrl('${item.dataUrl}', 'astronexx-${item.id}.png')">Save</button>
      </div>
    </div>
  `).join("");
}

async function generateStudioImage() {
  const promptEl = document.getElementById("img-prompt");
  const statusEl = document.getElementById("img-status");
  const btn = document.getElementById("img-gen-btn");
  const prompt = promptEl.value.trim();
  if (!prompt) { statusEl.textContent = "Enter a prompt first."; return; }

  const aspectRatio = document.getElementById("img-aspect").value;
  const stylePreset = document.getElementById("img-style").value;

  btn.disabled = true;
  statusEl.textContent = "Generating image via AstroNexx server proxy...";

  try {
    const res = await fetch(API_IMAGE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, aspectRatio, stylePreset })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.imageDataUrl) throw new Error(data.error || "Image generation failed.");

    const gallery = loadGallery();
    gallery.unshift({ id: Date.now().toString(36), prompt, dataUrl: data.imageDataUrl });
    try { localStorage.setItem(IMG_STORAGE_KEY, JSON.stringify(gallery.slice(0, 12))); } catch {}
    renderGallery();

    const s = getActiveSession();
    s.messages.push({ role: "model", text: `Generated image for: **${escapeHtml(prompt)}**`, generatedImage: data.imageDataUrl });
    saveState();
    renderMessages();
    statusEl.textContent = "Image generated and saved to gallery.";
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
}

function exportChatMarkdown() {
  const s = getActiveSession();
  if (!s) return;
  const md = `# ${s.title}\n\n` + s.messages.map((m) => `### ${m.role.toUpperCase()}\n\n${m.text || ""}`).join("\n\n---\n\n");
  const blob = new Blob([md], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  downloadDataUrl(url, `${s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "chat"}.md`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Exported Markdown.");
}

function exportChatJSON() {
  const s = getActiveSession();
  if (!s) return;
  const blob = new Blob([JSON.stringify(s, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  downloadDataUrl(url, `${s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "chat"}.json`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Exported JSON.");
}

function toggleBgPopover() { document.getElementById("bg-popover")?.classList.toggle("hidden"); }
function toggleBgPause() {
  state.bg.paused = !state.bg.paused;
  const b = document.getElementById("bg-pause-btn");
  if (b) b.textContent = state.bg.paused ? "Resume" : "Pause";
}
function setBgPreset(p) { state.bg.preset = p; }
function setBgIntensity(v) {
  state.bg.intensity = Number(v) / 100;
  const lbl = document.getElementById("bg-intensity-val");
  if (lbl) lbl.textContent = `${v}%`;
}

function initBgCanvas() {
  const canvas = document.getElementById("bg-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const stars = Array.from({ length: 70 }, () => ({
    x: Math.random(), y: Math.random(), r: Math.random() * 1.6 + 0.4, s: Math.random() * 0.0006 + 0.0002
  }));
  let t = 0;
  function frame() {
    if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) {
      canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    }
    if (!state.bg.paused) t += 0.012 * state.bg.intensity;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const g = ctx.createRadialGradient(canvas.width * 0.2, canvas.height * 0.2, 20, canvas.width * 0.5, canvas.height * 0.5, Math.max(canvas.width, canvas.height));
    if (state.bg.preset === "aurora") {
      g.addColorStop(0, `rgba(16,185,129,${0.12 * state.bg.intensity})`);
      g.addColorStop(0.5, `rgba(34,211,238,${0.08 * state.bg.intensity})`);
      g.addColorStop(1, "rgba(4,6,13,0.96)");
    } else if (state.bg.preset === "grid") {
      g.addColorStop(0, `rgba(99,102,241,${0.12 * state.bg.intensity})`);
      g.addColorStop(1, "rgba(4,6,13,0.98)");
    } else {
      g.addColorStop(0, `rgba(34,211,238,${0.11 * state.bg.intensity})`);
      g.addColorStop(0.5, `rgba(99,102,241,${0.08 * state.bg.intensity})`);
      g.addColorStop(1, "rgba(4,6,13,0.96)");
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = `rgba(226,232,240,${0.55 * Math.min(1, state.bg.intensity)})`;
    for (const st of stars) {
      const y = ((st.y + t * st.s * 30) % 1) * canvas.height;
      ctx.beginPath();
      ctx.arc(st.x * canvas.width, y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

window.addEventListener("DOMContentLoaded", () => {
  loadState();
  initBgCanvas();

  const input = document.getElementById("chat-input");
  input?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  });

  input?.addEventListener("paste", async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    for (const it of items) {
      if (it.type && it.type.startsWith("image/")) {
        const file = it.getAsFile();
        if (file) state.chatAttachments.push(await fileToBase64(file));
      }
    }
    renderChatAttachments();
  });

  const drop = document.getElementById("drop-zone");
  drop?.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("border-cyan-400"); });
  drop?.addEventListener("dragleave", () => drop.classList.remove("border-cyan-400"));
  drop?.addEventListener("drop", async (e) => {
    e.preventDefault();
    drop.classList.remove("border-cyan-400");
    const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith("image/"));
    for (const f of files.slice(0, 4)) state.chatAttachments.push(await fileToBase64(f));
    renderChatAttachments();
  });

  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      createNewSession();
    } else if (e.key === "Escape") {
      document.getElementById("bg-popover")?.classList.add("hidden");
      toggleSidebar(false);
    }
  });
});
