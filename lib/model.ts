import { anthropic } from "@ai-sdk/anthropic";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModelV1 } from "ai";

// Swap the agent's brain with one env var: MODEL_PROVIDER.
//   groq      (default) — free hosted, open-source Llama 3.3 70B, deploys to Vercel
//   ollama    — fully local, zero key, dev only (cannot run on Vercel)
//   anthropic — Claude (paid)
// Override the specific model with MODEL_ID.

export const PROVIDER = (process.env.MODEL_PROVIDER ?? "groq").toLowerCase();

export function getModel(): LanguageModelV1 {
  switch (PROVIDER) {
    case "anthropic":
      return anthropic(process.env.MODEL_ID ?? "claude-sonnet-4-6");

    case "ollama": {
      // Ollama exposes an OpenAI-compatible API. No real key needed.
      const ollama = createOpenAI({
        baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
        apiKey: "ollama",
      });
      return ollama(process.env.MODEL_ID ?? "llama3.3");
    }

    case "groq":
    default: {
      const groq = createGroq(); // reads GROQ_API_KEY
      return groq(process.env.MODEL_ID ?? "llama-3.3-70b-versatile");
    }
  }
}
