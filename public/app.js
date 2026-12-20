const $ = (selector) => document.querySelector(selector);
const promptInput = $("#prompt");
const messagesEl = $("#messages");
const welcomeEl = $("#welcome");
const appShell = $(".app-shell");
const mobileHistoryToggle = $("#mobile-history-toggle");
const sidebarBackdrop = $("#sidebar-backdrop");
const providerSelect = $("#provider");
const providerPicker = $("#provider-picker");
const providerPickerTrigger = $("#provider-trigger");
const providerMenu = $("#provider-menu");
const providerOptionList = $("#provider-options");
const modeSelect = $("#mode");
const modePicker = $("#mode-picker");
const modePickerTrigger = $("#mode-trigger");
const modeMenu = $("#mode-menu");
const modeOptions = Array.from(document.querySelectorAll(".mode-option"));
const settingsProvider = $("#settings-provider");
const settingsDialog = $("#settings-dialog");
const projectDialog = $("#project-dialog");
let providerConfigs = [];
let conversation = [];
let currentConversationId = null;
let savedConversations = [];
let projects = [];
let selectedProjectId = null;
let editingProjectId = null;
let projectFiles = [];
let videoAnalysisFile = null;
let profile = { name: "", memories: [] };
let busy = false;

function setMobileSidebarOpen(open) {
  const isMobile = window.matchMedia("(max-width: 720px)").matches;
  const shouldOpen = open && isMobile;
  appShell.classList.toggle("mobile-sidebar-open", shouldOpen);
  mobileHistoryToggle.setAttribute("aria-expanded", String(shouldOpen));
  sidebarBackdrop.hidden = !shouldOpen;
  if (shouldOpen) {
    $("#new-chat").focus();
  } else if (isMobile && document.activeElement !== mobileHistoryToggle) {
    mobileHistoryToggle.focus();
  }
}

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
  const selected = providerConfigs.find((provider) => provider.id === current);
  const configuredRemote = providerConfigs.find(
    (provider) => provider.configured && provider.id !== "ollama",
  );
  const fallback = providerConfigs.find((provider) => provider.id === "openai") ||
    providerConfigs[0];
  providerSelect.value = selected?.id || configuredRemote?.id || fallback?.id || "";
  renderProviderPicker();
}

function renderProviderPicker() {
  providerOptionList.replaceChildren();
  for (const provider of providerConfigs) {
    const option = document.createElement("button");
    option.className = "provider-option";
    option.type = "button";
    option.dataset.provider = provider.id;
    option.setAttribute("aria-pressed", String(provider.id === providerSelect.value));

    const mark = document.createElement("span");
    mark.className = `provider-mark provider-mark-${provider.id}`;
    mark.textContent = {
      openai: "AI",
      anthropic: "A",
      xai: "X",
      gemini: "✳",
      ollama: "⌂",
    }[provider.id] || "AI";
    mark.setAttribute("aria-hidden", "true");

    const copy = document.createElement("span");
    copy.className = "provider-option-copy";
    const name = document.createElement("strong");
    name.textContent = provider.name;
    const status = document.createElement("small");
    status.textContent = provider.id === "ollama"
      ? "Runs on your computer"
      : provider.configured
        ? "API key saved"
        : "API key needed";
    copy.append(name, status);

    const state = document.createElement("span");
    const needsKey = provider.keyRequired && !provider.configured;
    state.className = `provider-option-state${needsKey ? " needs-key" : ""}`;
    state.textContent = provider.id === "ollama"
      ? "Local"
      : provider.configured
        ? "Key saved"
        : "Add key";

    const check = document.createElement("span");
    check.className = "provider-option-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";

    option.append(mark, copy, state, check);
    option.addEventListener("click", () => {
      providerSelect.value = provider.id;
      setProviderMenuOpen(false);
      providerSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    providerOptionList.append(option);
  }
  const savedKeyCount = providerConfigs.filter(
    (provider) => provider.keyRequired && provider.configured,
  ).length;
  $("#provider-ready-count").textContent =
    `${savedKeyCount} API key${savedKeyCount === 1 ? "" : "s"} saved`;
  syncProviderPicker();
}

function syncProviderPicker() {
  const provider = providerConfigs.find((item) => item.id === providerSelect.value);
  if (!provider) return;
  const shortName = {
    openai: "ChatGPT",
    anthropic: "Claude",
    xai: "Grok",
    gemini: "Gemini",
    ollama: "Local",
  }[provider.id] || provider.name;
  $("#provider-trigger-label").textContent = shortName;
  $("#provider-trigger-status").textContent = provider.id === "ollama"
    ? "Local"
    : provider.configured
      ? "Key saved"
      : "Add key";
  $("#provider-trigger-mark").textContent = {
    openai: "AI",
    anthropic: "A",
    xai: "X",
    gemini: "✳",
    ollama: "⌂",
  }[provider.id] || "AI";
  providerPickerTrigger.setAttribute(
    "aria-label",
    `${provider.name}, ${
      provider.id === "ollama"
        ? "local provider; connection not checked"
        : provider.configured
          ? "API key saved; connection not checked"
          : "API key required"
    }`,
  );
  for (const option of providerOptionList.querySelectorAll(".provider-option")) {
    option.setAttribute(
      "aria-pressed",
      String(option.dataset.provider === provider.id),
    );
  }
}

async function loadConfig() {
  const result = await api("/api/config");
  providerConfigs = result.providers;
  refreshProviderOptions();
}

async function loadState() {
  const result = await api("/api/state");
  profile = result.profile;
  savedConversations = result.conversations;
  renderProfile();
  renderHistory();
}

async function loadProjects() {
  const result = await api("/api/projects");
  projects = result.projects;
  if (!projects.some((project) => project.id === selectedProjectId)) {
    selectedProjectId = null;
  }
  renderProjects();
}

function renderProjects() {
  for (const select of [$("#project-select"), $("#mobile-project-select")]) {
    const selected = selectedProjectId || "";
    select.replaceChildren(new Option("No project", ""));
    projects.forEach((project) => {
      select.add(new Option(project.name, project.id));
    });
    select.value = selected;
  }
  const editorSelect = $("#project-editor-select");
  const editing = editorSelect.value;
  editorSelect.replaceChildren(new Option("Create a new project", ""));
  projects.forEach((project) => {
    editorSelect.add(new Option(project.name, project.id));
  });
  if (projects.some((project) => project.id === editing)) {
    editorSelect.value = editing;
  }
}

function renderProfile() {
  $("#profile-name").textContent = profile.name || "Your profile";
}

function renderHistory() {
  const list = $("#history-list");
  list.replaceChildren();
  $("#chat-count").textContent = String(savedConversations.length);
  if (!savedConversations.length) {
    const empty = document.createElement("p");
    empty.className = "history-empty";
    empty.textContent = "Your conversations will appear here.";
    list.append(empty);
    return;
  }
  for (const chat of savedConversations) {
    const row = document.createElement("div");
    row.className = `history-row${chat.id === currentConversationId ? " active" : ""}`;
    const open = document.createElement("button");
    open.className = "history-open";
    open.type = "button";
    open.textContent = chat.title || "New conversation";
    open.title = `${chat.title} · ${chat.messageCount} messages`;
    open.addEventListener("click", () => openConversation(chat.id));
    const remove = document.createElement("button");
    remove.className = "history-delete";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Delete ${chat.title}`);
    remove.addEventListener("click", () => deleteConversation(chat.id));
    row.append(open, remove);
    list.append(row);
  }
}

async function saveConversation() {
  if (!currentConversationId) {
    const created = await api("/api/conversations", {
      method: "POST",
      body: JSON.stringify({
        provider: providerSelect.value,
        mode: $("#mode").value,
        projectId: selectedProjectId,
      }),
    });
    currentConversationId = created.conversation.id;
  }
  const firstUserMessage = conversation.find((message) => message.role === "user");
  const result = await api(`/api/conversations/${currentConversationId}`, {
    method: "PUT",
    body: JSON.stringify({
      provider: providerSelect.value,
      mode: ["general", "coding", "research", "business", "personal"].includes($("#mode").value)
        ? $("#mode").value
        : "general",
      title: firstUserMessage?.content || "New conversation",
      messages: conversation,
      projectId: selectedProjectId,
    }),
  });
  const updated = result.conversation;
  savedConversations = [
    updated,
    ...savedConversations.filter((chat) => chat.id !== updated.id),
  ].slice(0, 100);
  renderHistory();
}

async function openConversation(id) {
  try {
    const result = await api(`/api/conversations/${id}`);
    const chat = result.conversation;
    currentConversationId = chat.id;
    conversation = chat.messages;
    if (providerConfigs.some((provider) => provider.id === chat.provider)) {
      providerSelect.value = chat.provider;
    }
    syncProviderPicker();
    selectedProjectId = projects.some((project) => project.id === chat.projectId)
      ? chat.projectId
      : null;
    renderProjects();
    if (["general", "coding", "research", "business", "personal"].includes(chat.mode)) {
      modeSelect.value = chat.mode;
    }
    syncModePicker();
    updateModeControls();
    welcomeEl.classList.add("hidden");
    messagesEl.classList.remove("hidden");
    messagesEl.replaceChildren();
    for (const message of conversation) {
      const element = appendMessage(message.role, message.content, message.meta || "");
      if (message.media) appendGeneratedMedia(element, message.media);
      if (message.artifact) appendBuildArtifact(element, message.artifact);
      if (message.sources) appendSources(element, message.sources);
    }
    renderHistory();
  } catch (error) {
    appendMessage("assistant", `Chat load nahi ho saki: ${error.message}`);
  }
}

async function deleteConversation(id) {
  const chat = savedConversations.find((item) => item.id === id);
  if (!chat || !window.confirm(`"${chat.title}" delete karni hai?`)) return;
  try {
    await api(`/api/conversations/${id}`, { method: "DELETE" });
    savedConversations = savedConversations.filter((item) => item.id !== id);
    if (currentConversationId === id) resetConversation();
    renderHistory();
  } catch (error) {
    appendMessage("assistant", `Chat delete nahi ho saki: ${error.message}`);
  }
}

function renderProjectFiles() {
  const list = $("#project-file-list");
  list.replaceChildren();
  for (const [index, file] of projectFiles.entries()) {
    const row = document.createElement("li");
    row.className = "project-file-row";
    const name = document.createElement("span");
    name.textContent = `${file.name} · ${file.content.length.toLocaleString()} chars`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "project-file-remove";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      projectFiles.splice(index, 1);
      renderProjectFiles();
    });
    row.append(name, remove);
    list.append(row);
  }
}

async function loadProjectEditor(id = "") {
  editingProjectId = id || null;
  $("#project-status").textContent = "";
  $("#project-status").classList.remove("error");
  $("#delete-project").classList.toggle("hidden", !id);
  if (!id) {
    $("#project-name").value = "";
    $("#project-instructions").value = "";
    projectFiles = [];
    renderProjectFiles();
    return;
  }
  try {
    const result = await api(`/api/projects/${id}`);
    $("#project-name").value = result.project.name;
    $("#project-instructions").value = result.project.instructions;
    projectFiles = result.project.files;
    renderProjectFiles();
  } catch (error) {
    $("#project-status").textContent = error.message;
    $("#project-status").classList.add("error");
  }
}

function openProjectDialog() {
  renderProjects();
  $("#project-editor-select").value = "";
  loadProjectEditor("");
  projectDialog.showModal();
}

async function saveProject() {
  const button = $("#save-project");
  const status = $("#project-status");
  const payload = {
    name: $("#project-name").value,
    instructions: $("#project-instructions").value,
    files: projectFiles,
  };
  const creatingProject = !editingProjectId;
  status.textContent = "";
  status.classList.remove("error");
  button.disabled = true;
  try {
    const result = await api(
      editingProjectId ? `/api/projects/${editingProjectId}` : "/api/projects",
      {
        method: editingProjectId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      },
    );
    const project = result.project;
    if (creatingProject || editingProjectId === selectedProjectId) {
      selectedProjectId = project.id;
    }
    await loadProjects();
    if (currentConversationId) await saveConversation();
    projectDialog.close();
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("error");
  } finally {
    button.disabled = false;
  }
}

async function deleteProject() {
  if (!editingProjectId) return;
  const project = projects.find((item) => item.id === editingProjectId);
  if (!window.confirm(`Delete "${project?.name || "this project"}"?`)) return;
  const deletingSelectedProject = selectedProjectId === editingProjectId;
  const button = $("#delete-project");
  button.disabled = true;
  try {
    await api(`/api/projects/${editingProjectId}`, { method: "DELETE" });
    if (deletingSelectedProject) selectedProjectId = null;
    if (currentConversationId && deletingSelectedProject) {
      await saveConversation();
    }
    await loadProjects();
    projectDialog.close();
  } catch (error) {
    const status = $("#project-status");
    status.textContent = error.message;
    status.classList.add("error");
  } finally {
    button.disabled = false;
  }
}

async function addProjectFiles(fileList) {
  const allowed = new Set([
    ".txt", ".md", ".markdown", ".csv", ".json", ".html", ".css", ".js",
    ".mjs", ".ts", ".tsx", ".py", ".go", ".rs", ".java", ".sql", ".yaml",
    ".yml", ".toml", ".xml", ".sh", ".ps1", ".log",
  ]);
  const additions = [];
  for (const file of fileList) {
    const name = file.name.split(/[\\/]/).pop();
    const lowerName = name.toLowerCase();
    const extension = lowerName.includes(".")
      ? `.${lowerName.split(".").pop()}`
      : "";
    if (
      !allowed.has(extension) ||
      /(?:^\.env(?:\.|$)|(?:^|[._-])(?:secrets?|credentials?|passwords?|tokens?)(?:[._-]|$)|(?:^|[._-])private[._-]?key(?:[._-]|$)|^id_(?:rsa|ed25519)(?:[._-]|$))/i.test(lowerName)
    ) {
      throw new Error(`${name} is not an allowed project text file.`);
    }
    if (file.size > 80000) {
      throw new Error(`${name} exceeds the 20,000-character text-file limit.`);
    }
    const content = await file.text();
    if (content.length > 20000 || content.includes("\0")) {
      throw new Error(`${name} exceeds the 20,000-character text-file limit.`);
    }
    additions.push({ name, content });
  }
  const combined = [...projectFiles, ...additions];
  if (combined.length > 20) throw new Error("A project can include up to 20 files.");
  if (combined.reduce((total, file) => total + file.content.length, 0) > 100000) {
    throw new Error("Project reference files are limited to 100,000 characters in total.");
  }
  const names = combined.map((file) => file.name.toLowerCase());
  if (new Set(names).size !== names.length) {
    throw new Error("Project file names must be unique.");
  }
  projectFiles = combined;
  renderProjectFiles();
}

function resetConversation() {
  currentConversationId = null;
  conversation = [];
  messagesEl.replaceChildren();
  messagesEl.classList.add("hidden");
  welcomeEl.classList.remove("hidden");
  renderHistory();
}

async function editProfile() {
  const name = window.prompt("Aap ko kis naam se bulaun?", profile.name || "");
  if (name === null) return;
  const memories = profile.memories.slice();
  const note = window.prompt(
    "Koi nayi baat ya preference yaad rakhni hai? Khali chhorein to skip ho jayega.",
    "",
  );
  if (note?.trim()) memories.push(note.trim().slice(0, 500));
  try {
    const result = await api("/api/profile", {
      method: "PUT",
      body: JSON.stringify({ name: name.trim(), memories: [...new Set(memories)].slice(-50) }),
    });
    profile = result.profile;
    renderProfile();
  } catch (error) {
    appendMessage("assistant", `Profile save nahi ho saka: ${error.message}`);
  }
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
    renderMarkdownText(container, text.slice(offset, match.index));
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    if (match[1]) code.className = `language-${match[1]}`;
    code.textContent = match[2].replace(/\n$/, "");
    pre.append(code);
    container.append(pre);
    offset = codeBlocks.lastIndex;
  }
  renderMarkdownText(container, text.slice(offset));
}

function appendInlineFormatting(container, text) {
  const tokens =
    /(\*\*.+?\*\*|__.+?__|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_|(?:\[[^\]]+\]\(https?:\/\/[^)\s]+\)))/g;
  let offset = 0;
  let match;
  while ((match = tokens.exec(text)) !== null) {
    container.append(document.createTextNode(text.slice(offset, match.index)));
    const token = match[0];
    if (token.startsWith("**") || token.startsWith("__")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      container.append(strong);
    } else if (token.startsWith("`")) {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      container.append(code);
    } else if (token.startsWith("*") || token.startsWith("_")) {
      const emphasis = document.createElement("em");
      emphasis.textContent = token.slice(1, -1);
      container.append(emphasis);
    } else {
      const [, label, href] = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = label;
      container.append(link);
    }
    offset = tokens.lastIndex;
  }
  container.append(document.createTextNode(text.slice(offset)));
}

function renderMarkdownText(container, text) {
  const lines = text.split("\n");
  let paragraph = [];
  let list = null;

  function flushParagraph() {
    if (!paragraph.length) return;
    const element = document.createElement("p");
    appendInlineFormatting(element, paragraph.join("\n"));
    container.append(element);
    paragraph = [];
  }

  function closeList() {
    list = null;
  }

  for (const line of lines) {
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    const bullet = line.match(/^ {0,3}[*+-]\s+(.+)$/);
    const numbered = line.match(/^ {0,3}\d{1,9}[.)]\s+(.+)$/);
    if (!line.trim()) {
      flushParagraph();
      closeList();
      continue;
    }
    if (heading) {
      flushParagraph();
      closeList();
      const element = document.createElement(`h${Math.min(heading[1].length, 4)}`);
      appendInlineFormatting(element, heading[2]);
      container.append(element);
      continue;
    }
    if (/^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line)) {
      flushParagraph();
      closeList();
      container.append(document.createElement("hr"));
      continue;
    }
    if (bullet || numbered) {
      flushParagraph();
      const type = bullet ? "ul" : "ol";
      if (!list || list.tagName.toLowerCase() !== type) {
        closeList();
        list = document.createElement(type);
        container.append(list);
      }
      const item = document.createElement("li");
      appendInlineFormatting(item, (bullet || numbered)[1]);
      list.append(item);
      continue;
    }
    const quote = line.match(/^ {0,3}>\s?(.*)$/);
    if (quote) {
      flushParagraph();
      closeList();
      const blockquote = document.createElement("blockquote");
      appendInlineFormatting(blockquote, quote[1]);
      container.append(blockquote);
      continue;
    }
    closeList();
    paragraph.push(line);
  }
  flushParagraph();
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

function appendBuildArtifact(message, artifact) {
  const link = document.createElement("a");
  link.className = "media-download";
  link.href = artifact.url;
  link.download = artifact.filename;
  link.textContent = `Download ${artifact.filename}`;
  message.querySelector(".message-body").append(link);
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
  const mode = modeSelect.value;
  const mediaMode = mode === "image" || mode === "video";
  const videoAnalysisMode = mode === "analyze-video";
  const buildMode = mode === "build-website" || mode === "build-app";
  const groundedResearch = mode === "research" && providerSelect.value === "gemini";
  if (videoAnalysisMode && providerConfigs.some((provider) => provider.id === "gemini")) {
    providerSelect.value = "gemini";
  }
  syncProviderPicker();
  $("#video-analysis-controls").classList.toggle("hidden", !videoAnalysisMode);
  $("#aspect-ratio-wrap").classList.toggle("hidden", mode !== "video");
  providerSelect.disabled = mediaMode || videoAnalysisMode;
  providerPickerTrigger.disabled = providerSelect.disabled;
  $("#multi-agent").disabled =
    mediaMode || videoAnalysisMode || buildMode || groundedResearch;
  if (groundedResearch) $("#multi-agent").checked = false;
  if (mode === "image") {
    promptInput.placeholder = "Describe the image you want Gemini to create...";
    $("#disclaimer").textContent = "Gemini image generation requires a configured API key and may incur charges.";
  } else if (mode === "video") {
    promptInput.placeholder = "Describe the video scene, action, camera, and style...";
    $("#disclaimer").textContent = "Gemini video generation may take several minutes and may incur charges.";
  } else if (videoAnalysisMode) {
    promptInput.placeholder = "What would you like to learn from this video?";
    $("#disclaimer").textContent = "Gemini analyzes your selected video or public YouTube link. Video content is sent to Google; size, access, and quota limits apply.";
    $("#video-analysis-status").textContent =
      "Short MP4/WebM files up to 14 MB or public YouTube links.";
    $("#video-analysis-status").classList.remove("error");
  } else if (groundedResearch) {
    promptInput.placeholder = "Ask a question to research with Google Search...";
    $("#disclaimer").textContent = "Gemini Research uses Google Search and shows source links; search usage may require paid API access.";
  } else if (mode === "research") {
    promptInput.placeholder = "For live web research, select Gemini as the provider...";
    $("#disclaimer").textContent = "Live Google Search grounding is available when Gemini is selected.";
  } else if (mode === "coding") {
    promptInput.placeholder = "Describe code, a bug, or the change you want to review...";
    $("#disclaimer").textContent = "Coding mode can propose a reviewable diff from supplied project files; it does not apply or run changes.";
  } else if (buildMode) {
    promptInput.placeholder =
      mode === "build-website"
        ? "Describe the website you want built..."
        : "Describe the web app you want built...";
    $("#disclaimer").textContent = "Build creates a downloadable source ZIP; it does not run or deploy it. Provider use may incur charges.";
  } else {
    promptInput.placeholder = "Ask anything, or describe what you want to make...";
    $("#disclaimer").textContent = "AI can make mistakes. Check important information. Your provider's usage and privacy terms apply.";
  }
  if (selectedProjectId) {
    $("#disclaimer").textContent += " Selected project context is sent to the provider.";
  }
}

function syncModePicker() {
  const selected = modeOptions.find((option) => option.dataset.mode === modeSelect.value);
  if (!selected) return;
  $("#mode-trigger-label").textContent =
    selected.querySelector(".mode-option-label").textContent;
  $("#mode-trigger-icon").textContent =
    selected.querySelector(".mode-option-icon").textContent;
  for (const option of modeOptions) {
    const active = option === selected;
    option.classList.toggle("active", active);
    option.setAttribute("aria-pressed", String(active));
  }
}

function setModeMenuOpen(open, restoreFocus = false) {
  modeMenu.classList.toggle("hidden", !open);
  modePickerTrigger.setAttribute("aria-expanded", String(open));
  if (open) {
    (modeOptions.find((option) => option.dataset.mode === modeSelect.value) ||
      modeOptions[0]).focus();
  } else if (restoreFocus) {
    modePickerTrigger.focus();
  }
}

function getProviderOptions() {
  return Array.from(providerOptionList.querySelectorAll(".provider-option"));
}

function positionProviderMenu() {
  const pickerBounds = providerPicker.getBoundingClientRect();
  const menuWidth = providerMenu.getBoundingClientRect().width;
  const minLeft = 14;
  const maxLeft = Math.max(minLeft, window.innerWidth - menuWidth - 14);
  const left = Math.max(
    minLeft,
    Math.min(pickerBounds.right - menuWidth, maxLeft),
  );
  providerMenu.style.left = `${left - pickerBounds.left}px`;
  providerMenu.style.right = "auto";
}

function setProviderMenuOpen(open, restoreFocus = false) {
  const options = getProviderOptions();
  providerMenu.classList.toggle("hidden", !open);
  providerPickerTrigger.setAttribute("aria-expanded", String(open));
  if (open) {
    positionProviderMenu();
    (options.find((option) => option.dataset.provider === providerSelect.value) ||
      options[0])?.focus();
  } else if (restoreFocus) {
    providerPickerTrigger.focus();
  }
}

function setBusy(value) {
  busy = value;
  $("#send").disabled = value;
  promptInput.disabled = value;
  $("#video-file").disabled = value;
  $("#video-url").disabled = value;
  $("#send").innerHTML = value ? "<span>…</span>" : "<span>↑</span>";
}

function readVideoAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const separator = result.indexOf(",");
      if (separator < 0) {
        reject(new Error("Could not read the selected video."));
        return;
      }
      resolve(result.slice(separator + 1));
    };
    reader.onerror = () => reject(new Error("Could not read the selected video."));
    reader.readAsDataURL(file);
  });
}

async function sendMessage(text = promptInput.value.trim()) {
  const mode = $("#mode").value;
  const mediaMode = mode === "image" || mode === "video";
  const videoAnalysisMode = mode === "analyze-video";
  const buildMode = mode === "build-website" || mode === "build-app";
  if (videoAnalysisMode && !text) {
    text = "Summarize the key scenes and events, with timestamps where possible.";
  }
  if (!text || busy) return;
  if (videoAnalysisMode && !videoAnalysisFile && !$("#video-url").value.trim()) {
    $("#video-analysis-status").textContent =
      "Choose an MP4/WebM file or paste a public YouTube link first.";
    $("#video-analysis-status").classList.add("error");
    return;
  }
  welcomeEl.classList.add("hidden");
  messagesEl.classList.remove("hidden");
  conversation.push({ role: "user", content: text });
  appendMessage("user", text);
  promptInput.value = "";
  promptInput.style.height = "auto";
  const typing = appendMessage(
    "assistant",
    mediaMode
      ? `Creating ${mode}…`
      : buildMode
        ? "Building your project…"
        : "Thinking…",
  );
  typing.querySelector(".message-content").classList.add("typing");
  setBusy(true);
  try {
    await saveConversation();
    let endpoint = "/api/chat";
    let requestBody;
    if (mediaMode) {
      endpoint = "/api/media";
      requestBody = {
        type: mode,
        prompt: text,
        aspectRatio: $("#aspect-ratio").value,
      };
    } else if (buildMode) {
      endpoint = "/api/build";
      requestBody = {
        type: mode === "build-website" ? "website" : "app",
        prompt: text,
        provider: providerSelect.value,
        projectId: selectedProjectId,
      };
    } else if (videoAnalysisMode) {
      endpoint = "/api/video-analysis";
      requestBody = { prompt: text, projectId: selectedProjectId };
      if (videoAnalysisFile) {
        requestBody.mimeType = videoAnalysisFile.mimeType;
        requestBody.videoBase64 = await readVideoAsBase64(videoAnalysisFile.file);
      } else {
        requestBody.videoUrl = $("#video-url").value.trim();
      }
    } else {
      requestBody = {
        provider: providerSelect.value,
        mode,
        multiAgent: $("#multi-agent").checked,
        projectId: selectedProjectId,
        messages: conversation.slice(-20),
      };
    }
    const result = await api(endpoint, {
      method: "POST",
      body: JSON.stringify(requestBody),
    });
    typing.remove();
    if (mediaMode) {
      const savedMedia = {
        type: result.type,
        url: result.url,
        model: result.model,
      };
      conversation.push({
        role: "assistant",
        content: `Generated ${mode} using Google Gemini.`,
        meta: `Google Gemini · ${result.model}`,
        media: savedMedia,
        createdAt: new Date().toISOString(),
      });
      const generated = appendMessage(
        "assistant",
        `Your ${mode} is ready.`,
        `Google Gemini · ${result.model}`,
      );
      appendGeneratedMedia(generated, savedMedia);
      await saveConversation();
      return;
    }
    if (videoAnalysisMode) {
      const meta = `Gemini video analysis · ${result.model}`;
      conversation.push({
        role: "assistant",
        content: result.answer,
        meta,
        createdAt: new Date().toISOString(),
      });
      appendMessage("assistant", result.answer, meta);
      videoAnalysisFile = null;
      $("#video-file").value = "";
      $("#video-file-name").textContent = "No video selected";
      $("#video-url").value = "";
      await saveConversation();
      return;
    }
    if (buildMode) {
      const artifact = {
        type: "project",
        url: result.url,
        filename: result.filename,
      };
      const answer = `## Your ${result.type === "website" ? "website" : "web app"} source is ready\n\nIncluded files:\n${result.files.map((file) => `- \`${file}\``).join("\n")}`;
      const meta =
        `${providerConfigs.find((item) => item.id === providerSelect.value)?.name || "AI"} · ${result.model}`;
      conversation.push({
        role: "assistant",
        content: answer,
        meta,
        artifact,
        createdAt: new Date().toISOString(),
      });
      const generated = appendMessage("assistant", answer, meta);
      appendBuildArtifact(generated, artifact);
      await saveConversation();
      return;
    }
    if (result.profile) {
      profile = result.profile;
      renderProfile();
    }
    const teamMeta = result.memorySaved
      ? "Saved to local memory"
      : result.agents.length
        ? `Team synthesis · ${result.agents.join(" · ")}`
        : result.sources?.length
          ? `Google Search · ${result.sources.length} sources`
          : providerConfigs.find((item) => item.id === providerSelect.value)?.name || "";
    conversation.push({
      role: "assistant",
      content: result.answer,
      meta: teamMeta,
      sources: result.sources || [],
      createdAt: new Date().toISOString(),
    });
    const answerMessage = appendMessage("assistant", result.answer, teamMeta);
    appendSources(answerMessage, result.sources);
    await saveConversation();
    if (result.warnings?.length) {
      appendMessage("assistant", `Some specialist agents could not respond: ${result.warnings.join(" ")}`);
    }
  } catch (error) {
    typing.remove();
    promptInput.value = text;
    promptInput.style.height = "auto";
    promptInput.style.height = `${Math.min(promptInput.scrollHeight, 180)}px`;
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
modeSelect.addEventListener("change", () => {
  syncModePicker();
  updateModeControls();
});
modePickerTrigger.addEventListener("click", () => {
  setModeMenuOpen(modePickerTrigger.getAttribute("aria-expanded") !== "true");
});
for (const option of modeOptions) {
  option.addEventListener("click", () => {
    modeSelect.value = option.dataset.mode;
    modeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    setModeMenuOpen(false, true);
  });
}
modePicker.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && modePickerTrigger.getAttribute("aria-expanded") === "true") {
    event.preventDefault();
    setModeMenuOpen(false, true);
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const currentIndex = modeOptions.indexOf(document.activeElement);
  if (currentIndex < 0) return;
  event.preventDefault();
  const nextIndex =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? modeOptions.length - 1
        : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + modeOptions.length) %
          modeOptions.length;
  modeOptions[nextIndex].focus();
});
modePicker.addEventListener("focusout", () => {
  requestAnimationFrame(() => {
    if (
      modePickerTrigger.getAttribute("aria-expanded") === "true" &&
      !modePicker.contains(document.activeElement)
    ) {
      setModeMenuOpen(false);
    }
  });
});
providerPickerTrigger.addEventListener("click", () => {
  setProviderMenuOpen(providerPickerTrigger.getAttribute("aria-expanded") !== "true");
});
providerPicker.addEventListener("keydown", (event) => {
  const options = getProviderOptions();
  if (
    event.key === "Escape" &&
    providerPickerTrigger.getAttribute("aria-expanded") === "true"
  ) {
    event.preventDefault();
    setProviderMenuOpen(false, true);
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const currentIndex = options.indexOf(document.activeElement);
  if (currentIndex < 0) return;
  event.preventDefault();
  const nextIndex =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? options.length - 1
        : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + options.length) %
          options.length;
  options[nextIndex].focus();
});
providerPicker.addEventListener("focusout", () => {
  requestAnimationFrame(() => {
    if (
      providerPickerTrigger.getAttribute("aria-expanded") === "true" &&
      !providerPicker.contains(document.activeElement)
    ) {
      setProviderMenuOpen(false);
    }
  });
});
window.addEventListener("resize", () => {
  if (providerPickerTrigger.getAttribute("aria-expanded") === "true") {
    positionProviderMenu();
  }
  if (!window.matchMedia("(max-width: 720px)").matches) {
    setMobileSidebarOpen(false);
  }
});
document.addEventListener("pointerdown", (event) => {
  if (
    modePickerTrigger.getAttribute("aria-expanded") === "true" &&
    !modePicker.contains(event.target)
  ) {
    setModeMenuOpen(false);
  }
  if (
    providerPickerTrigger.getAttribute("aria-expanded") === "true" &&
    !providerPicker.contains(event.target)
  ) {
    setProviderMenuOpen(false);
  }
});
$("#open-profile").addEventListener("click", editProfile);
$("#video-file").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const extension = file.name.toLowerCase().split(".").pop();
  const expectedMime =
    extension === "mp4"
      ? "video/mp4"
      : extension === "webm"
        ? "video/webm"
        : "";
  const mimeType = file.type || expectedMime;
  const status = $("#video-analysis-status");
  if (!expectedMime || mimeType !== expectedMime) {
    status.textContent = "Only MP4 and WebM videos are supported.";
    status.classList.add("error");
    event.target.value = "";
    return;
  }
  if (file.size === 0 || file.size > 14 * 1024 * 1024) {
    status.textContent = "Choose a non-empty video file up to 14 MB.";
    status.classList.add("error");
    event.target.value = "";
    return;
  }
  videoAnalysisFile = { file, mimeType };
  $("#video-url").value = "";
  $("#video-file-name").textContent = file.name;
  status.textContent = "The selected video is sent to Gemini only when you submit.";
  status.classList.remove("error");
});
$("#video-url").addEventListener("input", (event) => {
  if (!event.target.value.trim()) return;
  videoAnalysisFile = null;
  $("#video-file").value = "";
  $("#video-file-name").textContent = "No video selected";
  $("#video-analysis-status").textContent =
    "Only public YouTube links are accepted.";
  $("#video-analysis-status").classList.remove("error");
});
$("#create-project").addEventListener("click", openProjectDialog);
$("#mobile-create-project").addEventListener("click", openProjectDialog);
$("#manage-projects").addEventListener("click", openProjectDialog);
$("#project-editor-select").addEventListener("change", (event) => {
  loadProjectEditor(event.target.value);
});
$("#project-select").addEventListener("change", async (event) => {
  selectedProjectId = event.target.value || null;
  $("#mobile-project-select").value = event.target.value;
  updateModeControls();
  if (currentConversationId) {
    try {
      await saveConversation();
    } catch (error) {
      appendMessage("assistant", `Project selection save nahi ho saki: ${error.message}`);
    }
  }
});
$("#mobile-project-select").addEventListener("change", () => {
  $("#project-select").value = $("#mobile-project-select").value;
  $("#project-select").dispatchEvent(new Event("change"));
});
$("#project-files").addEventListener("change", async (event) => {
  const status = $("#project-status");
  status.textContent = "";
  status.classList.remove("error");
  try {
    await addProjectFiles(event.target.files);
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("error");
  } finally {
    event.target.value = "";
  }
});
$("#save-project").addEventListener("click", saveProject);
$("#delete-project").addEventListener("click", deleteProject);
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
  setMobileSidebarOpen(false);
  resetConversation();
  promptInput.focus();
});
mobileHistoryToggle.addEventListener("click", () => {
  setMobileSidebarOpen(mobileHistoryToggle.getAttribute("aria-expanded") !== "true");
});
sidebarBackdrop.addEventListener("click", () => setMobileSidebarOpen(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && mobileHistoryToggle.getAttribute("aria-expanded") === "true") {
    setMobileSidebarOpen(false);
  }
});
$("#history-list").addEventListener("click", (event) => {
  if (event.target.closest(".history-open")) {
    setMobileSidebarOpen(false);
  }
});
$("#open-settings").addEventListener("click", () => openSettings());
$("#settings-icon").addEventListener("click", () => openSettings());
providerSelect.addEventListener("change", () => {
  const provider = providerConfigs.find((item) => item.id === providerSelect.value);
  syncProviderPicker();
  if (provider && !provider.configured) openSettings(provider.id);
  updateModeControls();
});
$("#provider-manage").addEventListener("click", () => {
  setProviderMenuOpen(false);
  openSettings(providerSelect.value);
});
settingsProvider.addEventListener("change", renderSettingsFields);
document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => {
    promptInput.value = button.dataset.prompt;
    if (button.dataset.mode) {
      modeSelect.value = button.dataset.mode;
      modeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    }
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
    syncProviderPicker();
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
    syncProviderPicker();
    status.textContent = "Saved key removed.";
    renderSettingsFields();
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("error");
  }
});

Promise.all([loadConfig(), loadState(), loadProjects()]).catch((error) => {
  appendMessage("assistant", `Local server se data load nahi ho saka: ${error.message}`);
});
syncModePicker();
updateModeControls();
