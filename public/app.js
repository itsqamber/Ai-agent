const $ = (selector) => document.querySelector(selector);
const promptInput = $("#prompt");
const messagesEl = $("#messages");
const welcomeEl = $("#welcome");
const providerSelect = $("#provider");
const settingsProvider = $("#settings-provider");
const settingsDialog = $("#settings-dialog");
let providerConfigs = [];
let conversation = [];
let busy = false;

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
    });
  } catch {
    throw new Error("Local server se rabta nahi ho raha. F:\\agent mein `npm start` chala kar http://127.0.0.1:3000 kholein.");
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Server ne invalid response diya. Terminal mein server error check karein.");
  }
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

function refreshProviderOptions() {
  const current = providerSelect.value;
  providerSelect.replaceChildren();
  settingsProvider.replaceChildren();
  providerConfigs.forEach((provider) => {
    const status = provider.configured ? "" : " · add key";
    const option = new Option(`${provider.name}${status}`, provider.id);
    providerSelect.add(option.cloneNode(true));
    settingsProvider.add(option);
  });
  if (providerConfigs.some((provider) => provider.id === current)) {
    providerSelect.value = current;
  }
}

async function loadConfig() {
  const result = await api("/api/config");
  providerConfigs = result.providers;
  refreshProviderOptions();
}

function appendMessage(role, text, meta = "") {
  const wrapper = document.createElement("article");
  wrapper.className = `message ${role}`;
  if (role === "assistant") {
    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.textContent = "✳";
    wrapper.append(avatar);
  }
  const body = document.createElement("div");
  body.className = "message-body";
  const content = document.createElement("div");
  content.className = "message-content";
  if (role === "assistant") {
    renderAnswer(content, text);
  } else {
    content.textContent = text;
  }
  body.append(content);
  if (meta) {
    const note = document.createElement("div");
    note.className = "message-meta";
    note.textContent = meta;
    body.append(note);
  }
  wrapper.append(body);
  messagesEl.append(wrapper);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return wrapper;
}

function renderAnswer(container, text) {
  const codeBlocks = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let offset = 0;
  let match;
  while ((match = codeBlocks.exec(text)) !== null) {
    container.append(document.createTextNode(text.slice(offset, match.index)));
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    if (match[1]) code.className = `language-${match[1]}`;
    code.textContent = match[2].replace(/\n$/, "");
    pre.append(code);
    container.append(pre);
    offset = codeBlocks.lastIndex;
  }
  container.append(document.createTextNode(text.slice(offset)));
}

function appendGeneratedMedia(message, media) {
  const body = message.querySelector(".message-body");
  if (media.type === "image") {
    const image = document.createElement("img");
    image.className = "generated-media";
    image.src = media.url;
    image.alt = "AI-generated image";
    body.append(image);
  } else {
    const video = document.createElement("video");
    video.className = "generated-media";
    video.src = media.url;
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    body.append(video);
  }
  const download = document.createElement("a");
  download.className = "media-download";
  download.href = media.url;
  download.download = `zehn-ai-${media.type}`;
  download.textContent = `Download ${media.type}`;
  body.append(download);
}

function appendSources(message, sources) {
  if (!Array.isArray(sources) || !sources.length) return;
  const section = document.createElement("section");
  section.className = "source-list";
  const label = document.createElement("b");
  label.textContent = "Sources";
  section.append(label);
  const list = document.createElement("ul");
  for (const source of sources) {
    let url;
    try {
      url = new URL(source.url);
    } catch {
      continue;
    }
    if (!["http:", "https:"].includes(url.protocol)) continue;
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = source.title || url.hostname;
    item.append(link);
    list.append(item);
  }
  if (list.childElementCount) {
    section.append(list);
    message.querySelector(".message-body").append(section);
  }
}

function updateModeControls() {
  const mode = $("#mode").value;
  const mediaMode = mode === "image" || mode === "video";
  const groundedResearch = mode === "research" && providerSelect.value === "gemini";
  $("#aspect-ratio-wrap").classList.toggle("hidden", mode !== "video");
  providerSelect.disabled = mediaMode;
  $("#multi-agent").disabled = mediaMode || groundedResearch;
  if (groundedResearch) $("#multi-agent").checked = false;
  if (mode === "image") {
    promptInput.placeholder = "Describe the image you want Gemini to create...";
    $("#disclaimer").textContent = "Gemini image generation requires a configured API key and may incur charges.";
  } else if (mode === "video") {
    promptInput.placeholder = "Describe the video scene, action, camera, and style...";
    $("#disclaimer").textContent = "Gemini video generation may take several minutes and may incur charges.";
  } else if (groundedResearch) {
    promptInput.placeholder = "Ask a question to research with Google Search...";
    $("#disclaimer").textContent = "Gemini Research uses Google Search and shows source links; search usage may require paid API access.";
  } else if (mode === "research") {
    promptInput.placeholder = "For live web research, select Gemini as the provider...";
    $("#disclaimer").textContent = "Live Google Search grounding is available when Gemini is selected.";
  } else {
    promptInput.placeholder = "Ask anything, or describe what you want to make...";
    $("#disclaimer").textContent = "AI can make mistakes. Check important information. Your provider's usage and privacy terms apply.";
  }
}

function setBusy(value) {
  busy = value;
  $("#send").disabled = value;
  promptInput.disabled = value;
  $("#send").innerHTML = value ? "<span>…</span>" : "<span>↑</span>";
}

async function sendMessage(text = promptInput.value.trim()) {
  if (!text || busy) return;
  const mode = $("#mode").value;
  const mediaMode = mode === "image" || mode === "video";
  welcomeEl.classList.add("hidden");
  messagesEl.classList.remove("hidden");
  conversation.push({ role: "user", content: text });
  appendMessage("user", text);
  promptInput.value = "";
  promptInput.style.height = "auto";
  const typing = appendMessage("assistant", mediaMode ? `Creating ${mode}…` : "Thinking…");
  typing.querySelector(".message-content").classList.add("typing");
  setBusy(true);
  try {
    const result = await api(mediaMode ? "/api/media" : "/api/chat", {
      method: "POST",
      body: JSON.stringify(
        mediaMode
          ? {
              type: mode,
              prompt: text,
              aspectRatio: $("#aspect-ratio").value,
            }
          : {
              provider: providerSelect.value,
              mode,
              multiAgent: $("#multi-agent").checked,
              messages: conversation.slice(-20),
            },
      ),
    });
    typing.remove();
    if (mediaMode) {
      conversation.push({
        role: "assistant",
        content: `Generated ${mode} using Google Gemini.`,
      });
      const generated = appendMessage(
        "assistant",
        `Your ${mode} is ready.`,
        `Google Gemini · ${result.model}`,
      );
      appendGeneratedMedia(generated, result);
      return;
    }
    conversation.push({ role: "assistant", content: result.answer });
    const teamMeta = result.agents.length
      ? `Team synthesis · ${result.agents.join(" · ")}`
      : result.sources?.length
        ? `Google Search · ${result.sources.length} sources`
        : providerConfigs.find((item) => item.id === providerSelect.value)?.name || "";
    const answerMessage = appendMessage("assistant", result.answer, teamMeta);
    appendSources(answerMessage, result.sources);
    if (result.warnings?.length) {
      appendMessage("assistant", `Some specialist agents could not respond: ${result.warnings.join(" ")}`);
    }
  } catch (error) {
    typing.remove();
    appendMessage("assistant", `I couldn't complete that request: ${error.message}`);
  } finally {
    setBusy(false);
    promptInput.focus();
  }
}

function openSettings(providerId = providerSelect.value || "openai") {
  settingsProvider.value = providerId;
  renderSettingsFields();
  $("#settings-status").textContent = "";
  $("#settings-status").classList.remove("error");
  settingsDialog.showModal();
}

function renderSettingsFields() {
  const provider = providerConfigs.find((item) => item.id === settingsProvider.value);
  if (!provider) return;
  const local = provider.id === "ollama";
  $("#key-field").classList.toggle("hidden", local);
  $("#ollama-field").classList.toggle("hidden", !local);
  $("#api-key").value = "";
  $("#api-key").placeholder = provider.configured ? "Key saved on this computer — enter to replace" : "Paste API key";
  $("#model-name").value = provider.model;
  $("#ollama-url").value = provider.baseUrl || "http://localhost:11434";
  $("#clear-key").classList.toggle("hidden", local || !provider.configured);
}

$("#send").addEventListener("click", () => sendMessage());
$("#mode").addEventListener("change", updateModeControls);
promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});
promptInput.addEventListener("input", () => {
  promptInput.style.height = "auto";
  promptInput.style.height = `${Math.min(promptInput.scrollHeight, 180)}px`;
});
$("#new-chat").addEventListener("click", () => {
  conversation = [];
  messagesEl.replaceChildren();
  messagesEl.classList.add("hidden");
  welcomeEl.classList.remove("hidden");
  promptInput.focus();
});
$("#open-settings").addEventListener("click", () => openSettings());
$("#settings-icon").addEventListener("click", () => openSettings());
providerSelect.addEventListener("change", () => {
  const provider = providerConfigs.find((item) => item.id === providerSelect.value);
  if (provider && !provider.configured) openSettings(provider.id);
  updateModeControls();
});
settingsProvider.addEventListener("change", renderSettingsFields);
document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => {
    promptInput.value = button.dataset.prompt;
    promptInput.focus();
    promptInput.style.height = "auto";
    promptInput.style.height = `${Math.min(promptInput.scrollHeight, 180)}px`;
  });
});
$("#save-settings").addEventListener("click", async () => {
  const button = $("#save-settings");
  const status = $("#settings-status");
  status.textContent = "";
  status.classList.remove("error");
  button.disabled = true;
  try {
    const providerId = settingsProvider.value;
    const payload = {
      provider: providerId,
      key: $("#api-key").value,
      model: $("#model-name").value,
    };
    if (providerId === "ollama") payload.baseUrl = $("#ollama-url").value;
    const result = await api("/api/settings", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    providerConfigs = result.providers;
    refreshProviderOptions();
    providerSelect.value = providerId;
    status.textContent = "Settings saved locally on this computer.";
    renderSettingsFields();
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("error");
  } finally {
    button.disabled = false;
  }
});
$("#clear-key").addEventListener("click", async () => {
  const providerId = settingsProvider.value;
  const status = $("#settings-status");
  try {
    const result = await api("/api/settings", {
      method: "POST",
      body: JSON.stringify({ provider: providerId, clearKey: true }),
    });
    providerConfigs = result.providers;
    refreshProviderOptions();
    providerSelect.value = providerId;
    status.textContent = "Saved key removed.";
    renderSettingsFields();
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("error");
  }
});

loadConfig().catch((error) => {
  appendMessage("assistant", `Could not load provider settings: ${error.message}`);
});
updateModeControls();
