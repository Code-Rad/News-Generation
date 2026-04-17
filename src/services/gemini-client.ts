/**
 * gemini-client.ts
 *
 * Singleton initialiser for the Google Gemini SDK.
 * Fails fast at module load if GEMINI_API_KEY is not set —
 * so the server surfaces a clear error at startup, not mid-request.
 *
 * Usage:
 *   import { getGeminiModel } from "@/services/gemini-client";
 *   const model = getGeminiModel("Your system instruction here");
 *   const result = await model.generateContent(userPrompt);
 */

import { GoogleGenerativeAI, type GenerativeModel } from "@google/generative-ai";
import { API_CONFIG } from "@/config/api-config";

// ─── Key validation at module load time ───────────────────────────────────

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  throw new Error(
    "[gemini-client] GEMINI_API_KEY is not set in environment variables. " +
      "Add it to .env.local and restart the server."
  );
}

// ─── Singleton client ─────────────────────────────────────────────────────

const geminiClient = new GoogleGenerativeAI(apiKey);

/**
 * Returns a configured GenerativeModel instance.
 *
 * When `systemInstruction` is provided, a new model instance is created
 * with that instruction baked in. Each caller with a distinct system prompt
 * gets its own model instance (Layer 1 and Layer 2 have different personas).
 *
 * Model, temperature, and maxOutputTokens always come from API_CONFIG.
 * Do not pass a different model name — change API_CONFIG instead.
 */
export function getGeminiModel(systemInstruction?: string): GenerativeModel {
  return geminiClient.getGenerativeModel({
    model: API_CONFIG.gemini.model,
    generationConfig: {
      temperature: API_CONFIG.gemini.temperature,
      maxOutputTokens: API_CONFIG.gemini.maxTokens,
    },
    ...(systemInstruction ? { systemInstruction } : {}),
  });
}
