import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
const serverFile = fileURLToPath(new URL("../server.mjs", import.meta.url));

async function availablePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Zehn AI test server exited early.");
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error("Zehn AI test server did not start.");
}

test("projects validate and persist context, conversation links, and key-free exports", async (t) => {
  const dataDirectory = await mkdtemp(join(tmpdir(), "zehn-project-test-"));
  const dataPath = join(dataDirectory, "local-data.json");
  const settingsPath = join(dataDirectory, "local-settings.json");
  const port = await availablePort();
  let capturedOllamaRequest;

  const mockOllama = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    capturedOllamaRequest = JSON.parse(body);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ message: { content: "Mock response" } }));
  });
  mockOllama.listen(0, "127.0.0.1");
  await once(mockOllama, "listening");
  const mockPort = mockOllama.address().port;

  const child = spawn(process.execPath, [serverFile], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      ZEHN_DATA_PATH: dataPath,
      ZEHN_SETTINGS_PATH: settingsPath,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    child.kill();
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", resolve);
      setTimeout(resolve, 1000).unref();
    });
    mockOllama.closeAllConnections();
    await new Promise((resolve) => mockOllama.close(resolve));
    await rm(dataDirectory, { recursive: true, force: true });
  });
  await waitForServer(`${baseUrl}/api/projects`, child);

  const homepage = await fetch(baseUrl);
  assert.equal(homepage.status, 200);
  assert.match(homepage.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(homepage.headers.get("x-frame-options"), "DENY");
  assert.equal(homepage.headers.get("x-content-type-options"), "nosniff");

  const create = await fetch(`${baseUrl}/api/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Website",
      instructions: "Prefer accessible HTML.",
      files: [{ name: "notes.md", content: "Use semantic headings." }],
    }),
  });
  assert.equal(create.status, 201, await create.clone().text());
  const { project } = await create.json();

  const invalidFile = await fetch(`${baseUrl}/api/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Invalid",
      files: [{ name: ".env", content: "not-a-real-secret" }],
    }),
  });
  assert.equal(invalidFile.status, 400);

  const conversationResponse = await fetch(`${baseUrl}/api/conversations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "ollama", projectId: project.id }),
  });
  assert.equal(conversationResponse.status, 201);
  const { conversation } = await conversationResponse.json();
  assert.equal(conversation.projectId, project.id);

  const settingsResponse = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "ollama",
      baseUrl: `http://127.0.0.1:${mockPort}`,
      model: "test-model",
    }),
  });
  assert.equal(settingsResponse.status, 200);

  const chatResponse = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "ollama",
      mode: "coding",
      projectId: project.id,
      messages: [{ role: "user", content: "Review these notes." }],
    }),
  });
  assert.equal(chatResponse.status, 200);
  assert.equal((await chatResponse.json()).answer, "Mock response");
  const systemMessage = capturedOllamaRequest.messages[0].content;
  assert.match(systemMessage, /Active project: Website/);
  assert.match(systemMessage, /Prefer accessible HTML\./);
  assert.match(systemMessage, /Use semantic headings\./);
  assert.match(systemMessage, /reviewable unified diff/i);
  assert.match(systemMessage, /does not apply patches or run code/i);

  const savedMessages = await fetch(
    `${baseUrl}/api/conversations/${conversation.id}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "ollama",
        mode: "coding",
        projectId: project.id,
        title: "Website notes",
        messages: [{ role: "user", content: "Review these notes." }],
      }),
    },
  );
  assert.equal(savedMessages.status, 200);

  const keySettings = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "openai", key: "test-only-secret" }),
  });
  assert.equal(keySettings.status, 200);
  const exportResponse = await fetch(`${baseUrl}/api/export`);
  assert.equal(exportResponse.status, 200);
  assert.match(
    exportResponse.headers.get("content-disposition"),
    /zehn-ai-backup\.json/,
  );
  const backup = await exportResponse.json();
  assert.equal(backup.format, "zehn-ai-backup");
  assert.equal(backup.projects[0].id, project.id);
  assert.equal(backup.conversations[0].projectId, project.id);
  assert.equal(
    backup.conversations[0].messages[0].content,
    "Review these notes.",
  );
  assert.equal(JSON.stringify(backup).includes("test-only-secret"), false);

  const deleteResponse = await fetch(`${baseUrl}/api/projects/${project.id}`, {
    method: "DELETE",
  });
  assert.equal(deleteResponse.status, 200);
  const detachedConversation = await fetch(
    `${baseUrl}/api/conversations/${conversation.id}`,
  );
  assert.equal((await detachedConversation.json()).conversation.projectId, null);
});
