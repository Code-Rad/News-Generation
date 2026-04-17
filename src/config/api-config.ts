/**
 * api-config.ts
 *
 * Single source of truth for all AI provider model names, endpoints,
 * and generation parameters. No logic lives here — only constants.
 *
 * To change a model or tweak a generation parameter, update it here.
 * Every service that imports this file will pick up the change automatically.
 */

export const API_CONFIG = {
  gemini: {
    model: "gemini-2.5-flash",
    maxTokens: 8192,
    temperature: 0.3,
  },
  groq: {
    scriptModel: "llama-3.3-70b-versatile",
    whisperModel: "whisper-large-v3",
    maxTokens: 4096,
    temperature: 0.4,
  },
  openrouter: {
    baseURL: "https://openrouter.ai/api/v1",
    fallbackModel: "meta-llama/llama-3.3-70b-instruct:free",
    maxTokens: 4096,
    temperature: 0.4,
  },
} as const;
