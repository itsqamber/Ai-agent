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
  let capturedGeminiRequest;
  let capturedOpenAIRequest;
  let capturedOpenAIAuthorization;
  let gemini503Once = true;
  let malformedOutputAttempts = 0;
  let incompleteOutputAttempts = 0;

  const mockOllama = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    if (request.url === "/v1/chat/completions") {
      capturedOpenAIRequest = JSON.parse(body);
      capturedOpenAIAuthorization = request.headers.authorization;
      const system = capturedOpenAIRequest.messages?.[0]?.content || "";
      const answer = system.includes("builder. Create")
        ? JSON.stringify({
            files: [
              { path: "index.html", content: "<!doctype html><title>Generated</title>" },
              { path: "styles.css", content: "body { color: #222; }" },
              { path: "app.js", content: "console.log('ready');" },
              { path: "README.md", content: "Open index.html to get started." },
            ],
          })
        : "Mock OpenAI response";
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          choices: [{ message: { content: answer } }],
        }),
      );
      return;
    }
    if (request.url === "/v1beta/interactions") {
      capturedGeminiRequest = JSON.parse(body);
      if (capturedGeminiRequest.input?.includes("simulate connection drop")) {
        response.destroy();
        return;
      }
      if (gemini503Once) {
        gemini503Once = false;
        response.writeHead(503, {
          "Content-Type": "application/json",
          "Retry-After": "0",
        });
        response.end(JSON.stringify({ error: { message: "Temporary overload" } }));
        return;
      }
      if (capturedGeminiRequest.model === "gemini-omni-1.2-flash") {
        response.writeHead(429, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            error: {
              message:
                "Rate limit exceeded (limit: 0 requests per day on Free Tier).",
            },
          }),
        );
        return;
      }
      const answer = capturedGeminiRequest.system_instruction?.includes("builder. Create")
        ? `Generated files:\n\`\`\`json\n${JSON.stringify({
            files: [
              { path: "index.html", content: "<!doctype html><title>Generated</title>" },
              { path: "styles.css", content: "body { color: #222; }" },
              { path: "app.js", content: "console.log('ready');" },
              { path: "README.md", content: "Open index.html to get started." },
            ],
          })}\n\`\`\``
        : "Mock Gemini response";
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          steps: [
            {
              type: "model_output",
              content: [{ type: "text", text: answer }],
            },
          ],
        }),
      );
      return;
    }
    capturedOllamaRequest = JSON.parse(body);
    const system = capturedOllamaRequest.messages?.[0]?.content || "";
    const prompt = capturedOllamaRequest.messages?.[1]?.content || "";
    const correctionAttempt = system.includes("one correction attempt");
    const isMalformedCase = prompt.includes("malformed response");
    const isIncompleteCase = prompt.includes("single html file");
    const answer = system.includes("builder. Create")
      ? isMalformedCase && !correctionAttempt
        ? "I will create the project files now."
        : isMalformedCase
          ? [
              "<<<FILE:index.html>>>",
              "<!doctype html><title>Generated</title>",
              "<<<END FILE>>>",
              "<<<FILE:styles.css>>>",
              "body { color: #222; }",
              "<<<END FILE>>>",
              "<<<FILE:app.js>>>",
              "console.log('ready');",
              "<<<END FILE>>>",
              "<<<FILE:README.md>>>",
              "Open index.html to get started.",
              "<<<END FILE>>>",
            ].join("\n")
          : isIncompleteCase
            ? JSON.stringify({
                files: [
                  {
                    path: "index.html",
                    content:
                      "<!doctype html><html><head><title>Generated Cafe</title><style>body { color: crimson; }</style></head><body><h1>Cafe</h1><script>window.siteReady = true;</script></body></html>",
                  },
                ],
              })
            : JSON.stringify({
          files: prompt.includes("unsafe path")
            ? [{ path: "../outside.js", content: "unsafe" }]
            : [
                { path: "index.html", content: "<!doctype html><title>Generated</title>" },
                { path: "styles.css", content: "body { color: #222; }" },
                { path: "app.js", content: "console.log('ready');" },
                { path: "README.md", content: "Open index.html to get started." },
                ...(system.includes("progressive web app")
                  ? [
                      {
                        path: "manifest.webmanifest",
                        content: "{\"name\":\"Generated App\"}",
                      },
                      { path: "sw.js", content: "self.addEventListener('fetch', () => {});" },
                    ]
                  : []),
              ],
        })
      : "Mock response";
    if (isMalformedCase) malformedOutputAttempts += 1;
    if (isIncompleteCase) incompleteOutputAttempts += 1;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ message: { content: answer } }));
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
      ZEHN_GENERATED_PATH: join(dataDirectory, "generated"),
      ZEHN_GEMINI_API_BASE_URL: `http://127.0.0.1:${mockPort}`,
      ZEHN_OPENAI_API_BASE_URL: `http://127.0.0.1:${mockPort}`,
      GEMINI_API_KEY: "",
      OPENAI_API_KEY: "",
    },
    stdio: "ignore",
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

  const missingOpenAIKeyResponse = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "openai",
      messages: [{ role: "user", content: "Build a restaurant website." }],
    }),
  });
  assert.equal(missingOpenAIKeyResponse.status, 400);
  assert.match(
    (await missingOpenAIKeyResponse.json()).error,
    /Add an API key for ChatGPT \/ OpenAI/,
  );

  const openAISettingsResponse = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "openai",
      key: "test-only-openai-key",
    }),
  });
  assert.equal(openAISettingsResponse.status, 200);
  const openAIChatResponse = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "openai",
      messages: [{ role: "user", content: "Build a restaurant website." }],
    }),
  });
  assert.equal(openAIChatResponse.status, 200);
  assert.equal((await openAIChatResponse.json()).answer, "Mock OpenAI response");
  assert.equal(capturedOpenAIAuthorization, "Bearer test-only-openai-key");
  assert.equal(capturedOpenAIRequest.model, "gpt-6.1-terra");
  assert.equal(capturedOpenAIRequest.max_completion_tokens, 1600);
  assert.equal("max_output_tokens" in capturedOpenAIRequest, false);
  assert.match(capturedOpenAIRequest.messages[0].content, /general-purpose assistant/);
  assert.deepEqual(capturedOpenAIRequest.messages.slice(1), [
    { role: "user", content: "Build a restaurant website." },
  ]);
  const openAIBuildResponse = await fetch(`${baseUrl}/api/build`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "openai",
      type: "website",
      prompt: "Build a restaurant website.",
    }),
  });
  assert.equal(openAIBuildResponse.status, 200, await openAIBuildResponse.clone().text());
  const openAIBuild = await openAIBuildResponse.json();
  assert.ok(openAIBuild.files.includes("index.html"));
  assert.equal(capturedOpenAIRequest.max_completion_tokens, 6000);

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
  const geminiSettingsResponse = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "gemini",
      key: "test-only-gemini-key",
    }),
  });
  assert.equal(geminiSettingsResponse.status, 200);
  const geminiChatResponse = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "gemini",
      messages: [{ role: "user", content: "Hello Gemini." }],
    }),
  });
  assert.equal(geminiChatResponse.status, 200);
  assert.equal((await geminiChatResponse.json()).answer, "Mock Gemini response");
  assert.equal(gemini503Once, false);
  assert.equal(capturedGeminiRequest.generation_config.max_output_tokens, 1600);
  assert.equal("max_output_tokens" in capturedGeminiRequest, false);

  const connectionFailureResponse = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "gemini",
      messages: [{ role: "user", content: "simulate connection drop" }],
    }),
  });
  assert.equal(connectionFailureResponse.status, 502);
  assert.match(
    (await connectionFailureResponse.json()).error,
    /^Could not connect to Gemini(?: \([A-Z0-9_]+\))?\./,
  );

  const geminiBuildResponse = await fetch(`${baseUrl}/api/build`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "gemini",
      type: "website",
      prompt: "Build a restaurant website.",
    }),
  });
  assert.equal(geminiBuildResponse.status, 200, await geminiBuildResponse.clone().text());
  const geminiBuild = await geminiBuildResponse.json();
  assert.ok(geminiBuild.files.includes("index.html"));
  assert.equal(capturedGeminiRequest.generation_config.max_output_tokens, 6000);
  assert.equal("max_output_tokens" in capturedGeminiRequest, false);

  const rejectedVideoUrl = await fetch(`${baseUrl}/api/video-analysis`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: "Summarize this.",
      videoUrl: "https://youtube.com.evil.example/watch?v=abcdef12345",
    }),
  });
  assert.equal(rejectedVideoUrl.status, 400);
  const rejectedVideoType = await fetch(`${baseUrl}/api/video-analysis`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: "Summarize this.",
      mimeType: "video/avi",
      videoBase64: "YWJj",
    }),
  });
  assert.equal(rejectedVideoType.status, 400);
  const rejectedInvalidVideo = await fetch(`${baseUrl}/api/video-analysis`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: "Summarize this.",
      mimeType: "video/mp4",
      videoBase64: "YWJj",
    }),
  });
  assert.equal(rejectedInvalidVideo.status, 400);
  const youtubeAnalysis = await fetch(`${baseUrl}/api/video-analysis`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: "Summarize key scenes.",
      videoUrl: "https://youtu.be/abcdef12345?t=10",
    }),
  });
  assert.equal(youtubeAnalysis.status, 200);
  assert.equal((await youtubeAnalysis.json()).answer, "Mock Gemini response");
  assert.equal(capturedGeminiRequest.store, false);
  assert.equal(capturedGeminiRequest.generation_config.max_output_tokens, 2500);
  assert.equal("max_output_tokens" in capturedGeminiRequest, false);
  assert.equal(
    capturedGeminiRequest.input[1].uri,
    "https://www.youtube.com/watch?v=abcdef12345",
  );

  const mockVideoBytes = Buffer.alloc(12);
  mockVideoBytes.write("ftyp", 4, "ascii");
  const uploadedAnalysis = await fetch(`${baseUrl}/api/video-analysis`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: "Describe this uploaded clip.",
      mimeType: "video/mp4",
      videoBase64: mockVideoBytes.toString("base64"),
    }),
  });
  assert.equal(uploadedAnalysis.status, 200);
  assert.equal((await uploadedAnalysis.json()).answer, "Mock Gemini response");
  assert.equal(capturedGeminiRequest.input[1].mime_type, "video/mp4");
  assert.equal(
    capturedGeminiRequest.input[1].data,
    mockVideoBytes.toString("base64"),
  );

  const unavailableVideoResponse = await fetch(`${baseUrl}/api/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "video",
      prompt: "Create a short cartoon video.",
    }),
  });
  assert.equal(unavailableVideoResponse.status, 502);
  assert.match(
    (await unavailableVideoResponse.json()).error,
    /0 requests per day.*Enable a paid tier/s,
  );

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

  const buildResponse = await fetch(`${baseUrl}/api/build`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "website",
      provider: "ollama",
      projectId: project.id,
      prompt: "Build a simple website.",
    }),
  });
  assert.equal(buildResponse.status, 200, await buildResponse.clone().text());
  const build = await buildResponse.json();
  assert.deepEqual(build.files, [
    "index.html",
    "styles.css",
    "app.js",
    "README.md",
  ]);
  assert.match(capturedOllamaRequest.messages[0].content, /Use semantic headings/);
  assert.match(build.filename, /^zehn-ai-website-[0-9a-f-]+\.zip$/);

  const archiveResponse = await fetch(`${baseUrl}${build.url}`);
  assert.equal(archiveResponse.status, 200);
  assert.equal(archiveResponse.headers.get("content-type"), "application/zip");
  assert.match(
    archiveResponse.headers.get("content-disposition"),
    /attachment; filename="zehn-ai-website-/,
  );
  const archive = Buffer.from(await archiveResponse.arrayBuffer());
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  const localNameLength = archive.readUInt16LE(26);
  const localExtraLength = archive.readUInt16LE(28);
  const localContentLength = archive.readUInt32LE(22);
  assert.equal(
    archive.subarray(30, 30 + localNameLength).toString(),
    "index.html",
  );
  const localContentStart = 30 + localNameLength + localExtraLength;
  const generatedHtml = archive
    .subarray(localContentStart, localContentStart + localContentLength)
    .toString();
  assert.match(generatedHtml, /^<!doctype html>/i);
  assert.match(generatedHtml, /href="styles\.css"/);
  assert.match(generatedHtml, /<title>Generated<\/title>/);
  assert.match(generatedHtml, /src="app\.js"/);
  const endRecordOffset = archive.length - 22;
  assert.equal(archive.readUInt32LE(endRecordOffset), 0x06054b50);
  const centralDirectoryOffset = archive.readUInt32LE(endRecordOffset + 16);
  assert.equal(archive.readUInt32LE(centralDirectoryOffset), 0x02014b50);

  const appBuildResponse = await fetch(`${baseUrl}/api/build`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "app",
      provider: "ollama",
      prompt: "Build a small installable app.",
    }),
  });
  assert.equal(appBuildResponse.status, 200);
  const appBuild = await appBuildResponse.json();
  assert.ok(appBuild.files.includes("manifest.webmanifest"));
  assert.ok(appBuild.files.includes("sw.js"));

  const correctedBuildResponse = await fetch(`${baseUrl}/api/build`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "website",
      provider: "ollama",
      prompt: "Return a malformed response.",
    }),
  });
  assert.equal(correctedBuildResponse.status, 200);
  assert.equal(malformedOutputAttempts, 2);
  assert.match(capturedOllamaRequest.messages[0].content, /one correction attempt/);

  const scaffoldedBuildResponse = await fetch(`${baseUrl}/api/build`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "website",
      provider: "ollama",
      prompt: "Return a single html file.",
    }),
  });
  assert.equal(scaffoldedBuildResponse.status, 200);
  assert.equal(incompleteOutputAttempts, 1);
  const scaffoldedBuild = await scaffoldedBuildResponse.json();
  assert.deepEqual(scaffoldedBuild.files, [
    "index.html",
    "styles.css",
    "app.js",
    "README.md",
  ]);
  const scaffoldedArchive = Buffer.from(
    await (
      await fetch(`${baseUrl}${scaffoldedBuild.url}`)
    ).arrayBuffer(),
  );
  assert.ok(scaffoldedArchive.includes(Buffer.from("body { color: crimson; }")));
  assert.ok(scaffoldedArchive.includes(Buffer.from("window.siteReady = true;")));

  const unsafeBuild = await fetch(`${baseUrl}/api/build`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "website",
      provider: "ollama",
      prompt: "Return an unsafe path.",
    }),
  });
  assert.equal(unsafeBuild.status, 502);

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
        messages: [
          { role: "user", content: "Review these notes." },
          {
            role: "assistant",
            content: "Website source is ready.",
            artifact: { type: "project", url: build.url },
          },
        ],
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
  assert.equal(
    backup.conversations[0].messages[1].artifact.url,
    build.url,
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
