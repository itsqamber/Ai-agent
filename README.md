# Zehn AI

A local-first AI chat workspace with general, coding, research, business, and personal modes. Connect OpenAI (ChatGPT), Anthropic (Claude), xAI (Grok), Google Gemini, or a local Ollama model. Optional Team mode runs Planner, Specialist, and Reviewer calls in parallel, then asks the selected model to synthesize their contributions. Gemini also powers image and video generation.

## Run

Requires Node.js 20 or newer. No npm dependencies are required.

```powershell
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000), then use **Models & keys** to add a provider key and select a model. Keys entered in the UI are saved in the local, Git-ignored `.local-settings.json` file so they survive restarts. The file contains plaintext secrets; protect the computer and never share or commit it. You can instead provide keys as environment variables before starting:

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

## Notes

- Provider API usage may incur charges and follows the selected provider's privacy and retention policies.
- Team mode is a slower, multi-call option; use it when you value extra cross-checking over response speed.
- Google model availability, quotas, output sizes, and API access depend on your account and can change. Video generation has a five-minute server timeout and a 100 MB output-file limit.
- Team mode makes up to four provider calls per user message; the selected model performs the final synthesis.
- Live web research is currently available through Google Search grounding in Gemini Research mode. Other modes/providers do not browse. The app does not run submitted code or execute real-world actions.
- Keep this development server bound to localhost. Do not expose it to an untrusted network without adding authentication, rate limiting, and production-grade secret management.
