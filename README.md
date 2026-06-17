# Repo Explainer

> Point an AI agent at any public GitHub repository. It crawls the file tree, reads the files that matter, and explains the architecture — citing the real source as it goes.

Built with **Next.js (App Router)** and the **Vercel AI SDK**, running on a **free, open-source model** by default (**Llama 3.3 70B** via Groq). The agent runs a real tool-use loop: it decides which files to open, reads them through the GitHub API, and grounds every answer in code it actually saw. The UI streams the agent's tool calls live as a **crawl log**, so you watch it work.

![Repo Explainer](https://img.shields.io/badge/Next.js-15-000) ![AI SDK](https://img.shields.io/badge/Vercel_AI_SDK-4-d4f24a) ![Model](https://img.shields.io/badge/Llama_3.3_70B-free-d4f24a)

## What it shows off

- **Agentic tool use** — a multi-step loop (`list_files` → `read_file` → reason → answer), not a single prompt.
- **Streaming UI** — responses and tool calls stream token-by-token via the AI SDK.
- **Server-side secrets** — the API key never touches the browser; all model + GitHub calls run in a Next.js route handler.
- **Production-ready deploy** — zero-config on Vercel, with streaming that stays inside function limits.

## Architecture

```
app/
  page.tsx          UI: repo connect bar, transcript, live crawl log, composer
  markdown.tsx      dependency-free Markdown renderer for the agent's prose
  api/chat/route.ts the agent — streamText + tool-calling loop
lib/
  model.ts          swappable model provider (groq | ollama | anthropic)
  github.ts         GitHub REST wrapper: parse repo, file tree, read file
```

The browser sends the chat history plus a `repo`. The route handler resolves the
default branch, then hands Claude two tools bound to that repo. Claude loops
(up to `maxSteps`) — listing files, reading the relevant ones — and streams a
cited explanation back. Tool invocations render in the UI as the crawl log.

## Choose your model

The agent's brain is swappable with one env var, `MODEL_PROVIDER`:

| Provider | Model | Key needed? | Deploys to Vercel? |
| --- | --- | --- | --- |
| **`groq`** (default) | Llama 3.3 70B (open source) | free key | ✅ yes |
| **`ollama`** | any local model, e.g. `llama3.3` | **none** | ❌ local only |
| **`anthropic`** | Claude Sonnet 4.6 | paid key | ✅ yes |

> The key (when one is needed) lives **only** on the server — in `lib/model.ts`
> and `.env.local` (gitignored). It's never bundled into the browser or
> committed to git.

## Run locally

```bash
npm install
cp .env.example .env.local      # default provider is groq
npm run dev                     # http://localhost:3000
```

**Free hosted (default):** grab a free key at
[console.groq.com/keys](https://console.groq.com/keys) and set `GROQ_API_KEY`.

**Zero-key local:** install [Ollama](https://ollama.com), run `ollama pull llama3.3`,
then set `MODEL_PROVIDER=ollama` — no API key at all.

A `GITHUB_TOKEN` is optional — it lifts the GitHub rate limit from 60 to 5000
requests/hour ([create one here](https://github.com/settings/tokens), no scopes
needed for public repos).

## Deploy to Vercel

This is the part people usually trip on with AI apps. Here it's three steps:

1. **Push to GitHub**, then import the repo at [vercel.com/new](https://vercel.com/new). Vercel auto-detects Next.js — no config needed.
2. **Add environment variables** in the Vercel project settings:
   - `GROQ_API_KEY` (required — free, the default provider)
   - `GITHUB_TOKEN` (optional, recommended)
   - *(switch providers anytime with `MODEL_PROVIDER` + the matching key)*
3. **Deploy.** That's it.

Why it just works here, when AI deploys often don't:

- **No exposed keys.** The model is only ever called from `app/api/chat/route.ts` (server-side). Nothing secret is bundled into the client.
- **No timeouts.** The route streams its response and sets `maxDuration = 60`, so long agent loops stay within Vercel's serverless function limits instead of hitting the default cutoff.
- **No build config.** It's a stock Next.js app, so Vercel's defaults are exactly right.

## How the agent thinks

The system prompt tells the agent to start broad (`list_files`), read only
high-signal files, cite paths in backticks, and admit when something isn't in
the repo rather than guess. Tweak the loop in `app/api/chat/route.ts` —
`maxSteps`, the system prompt, or add tools (search, blame, dependency graph).

---

Built as a portfolio piece. MIT licensed — fork it, extend it, ship it.
