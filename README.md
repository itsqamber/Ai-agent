# Zehn AI

A local-first AI chat workspace with general, coding, research, business, and personal modes. Connect OpenAI (ChatGPT), Anthropic (Claude), xAI (Grok), Google Gemini, or a local Ollama model. Optional Team mode runs Planner, Specialist, and Reviewer calls in parallel, then asks the selected model to synthesize their contributions. Gemini also powers image and video generation.

## Run

Requires Node.js 20 or newer. No npm dependencies are required.

```powershell
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000), then use **Models & keys** to add a provider key and select a model. On first load, Zehn AI selects a configured cloud provider when available; a later provider selection is preserved. The provider picker reports when a key is saved, not whether the network, model access, or billing is working. ChatGPT requires its own OpenAI API key; a Gemini key does not configure ChatGPT. Keys entered in the UI are saved in the local, Git-ignored `.local-settings.json` file so they survive restarts. The file contains plaintext secrets; protect the computer and never share or commit it. Chat history, the personal name, explicitly saved notes, and projects are stored locally in `.local-data.json`; up to 100 conversations and 50 projects are retained. The app recognizes name-saving requests such as “mera naam Qamber hai, yaad rakhna” and “Qamber ha ye save kr lo”. Select a past chat from **Recent chats**, or click the profile card to edit local memory. Use the download icon beside **Recent chats** to export chats, memory, and projects as JSON; the export deliberately excludes provider API keys.

## Projects and reference files

Create a project from the sidebar (or the mobile project selector), add reusable instructions, and attach up to 20 text/code reference files. Files are limited to 20,000 characters each and 100,000 characters total. Projects can be selected for individual conversations and are saved locally. When you send a message with a project selected, its instructions and file contents are included in the request to your chosen provider; only add files you are authorized to share, and never include API keys, passwords, or other credentials. Supported reference types include common text, code, markup, data, and configuration formats. Coding mode can propose reviewable diffs based on supplied project context, but Zehn AI does not execute uploaded code, apply patches, or modify original files.

| Provider | Environment variable | Default model |
| --- | --- | --- |
| OpenAI / ChatGPT | `OPENAI_API_KEY` | `gpt-6.1-terra` |
| Claude | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| Grok | `XAI_API_KEY` | `grok-3-mini` |
| Gemini | `GEMINI_API_KEY` | `gemini-helium` |
| Ollama | none | `llama3.2` |

Ollama must be installed and running locally, with the selected model already pulled. Configure a non-default server address in **Models & keys**. To use a different port, set `PORT` before `npm start`.

## Generate images and videos

Select **Image** or **Video** in the composer task menu, describe what you want, and send. These actions use the Gemini API key configured under **Models & keys -> Gemini**:

- Images use Google's current Gemini image-generation model, `gemini-nano-banana-3`.
- Videos use Gemini Omni Flash, `gemini-omni-1.2-flash`; choose landscape (16:9) or portrait (9:16) in the composer.
- Research mode uses Gemini's Google Search grounding and displays cited source links when Gemini is selected. Search grounding may require a paid API tier or quota.
- Generated files are saved in the local `generated/` folder and can be downloaded from the chat.
- Generation can take time and may incur provider charges. Your Google account must have API access and billing/quota available.

Google's current API documentation says Veo 3.1 Preview in the Gemini API was shut down on October 22, 2026; this app therefore uses Gemini Omni Flash for video instead of the retired Veo API model.

## Build a website or web app

Choose **Build website** or **Build web app (PWA)** in the composer, select a provider, and describe the result. Zehn AI packages the generated HTML, CSS, and JavaScript into a downloadable ZIP; PWA scaffolds also include a manifest and service worker. The builder uses explicit file blocks, accepts legacy JSON responses wrapped in prose or markdown fences, and fills missing CSS/JavaScript/README scaffold files from a generated HTML page when possible. It makes one correction attempt only when the response cannot be parsed or safely scaffolded. Temporary Gemini HTTP 503 overload responses are retried up to twice. This creates a source project, not a native Android/iOS app, hosted website, or verified production build. Generated code is not executed or deployed by the app. A configured provider key/model is required and usage may incur charges.

## Analyze a video

Choose **Analyze a video** and either select an MP4/WebM file up to 14 MB or paste a public YouTube URL. The video is sent to Gemini for analysis and is not saved by Zehn AI; Google's processing and privacy terms apply. YouTube URL support is provider-controlled and may change. The app does not crawl social-media accounts or download videos from other platforms; use only videos you are authorized to analyze.

## Notes

- Provider API usage may incur charges and follows the selected provider's privacy and retention policies.
- Team mode is a slower, multi-call option; use it when you value extra cross-checking over response speed.
- Google model availability, quotas, output sizes, and API access depend on your account and can change. Video generation has a five-minute server timeout and a 100 MB output-file limit.
- Team mode makes up to four provider calls per user message; the selected model performs the final synthesis.
- Live web research is currently available through Google Search grounding in Gemini Research mode. Other modes/providers do not browse. The app does not run submitted code or execute real-world actions.
- The UI sends a restrictive Content Security Policy and anti-framing, MIME-sniffing, referrer, and permissions headers. These browser protections are not authentication.
- Keep this development server bound to localhost. Do not expose it to an untrusted network without adding authentication, rate limiting, and production-grade secret management.

## Scope and next steps

This is a personal local app, not a copy of proprietary ChatGPT or Claude internals. Public product docs describe features such as project knowledge, file analysis, web research, and generated artifacts; this version has local chat history, saved user memory, project reference context, key-free backup export, Gemini-grounded research, and Gemini image/video generation. It does not automatically crawl social networks or analyze every video on the internet. That requires permissioned source access, platform APIs, and separate ingestion/storage limits. Only use sources and media you have the right to access.

Public feature references: [ChatGPT capabilities](https://help.openai.com/en/articles/9260256-chatgpt-capabilities-overview), [ChatGPT deep research](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt), [Claude projects](https://support.claude.com/en/articles/9517075-what-are-projects), and [Claude web search](https://support.claude.com/en/articles/10684626-enable-and-use-web-search).
