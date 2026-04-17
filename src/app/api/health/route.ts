import { NextResponse } from "next/server";

/**
 * GET /api/health
 *
 * Health check endpoint. Returns project status, version, environment,
 * and whether each AI provider key has been configured.
 *
 * IMPORTANT: This endpoint NEVER returns the actual key values —
 * only a boolean indicating whether each key is present and non-empty.
 * Always returns HTTP 200 regardless of key configuration state.
 */
export function GET(): NextResponse {
  return NextResponse.json({
    status: "ok",
    project: "NewsForge",
    version: process.env.NEXT_PUBLIC_APP_VERSION ?? "0.1.0",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
    apiKeysConfigured: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      groq: Boolean(process.env.GROQ_API_KEY?.trim()),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    },
    pipeline: {
      layer1Model: "gemini-2.5-flash",
      layer2Model: "llama-3.3-70b-versatile",
      wordEnforcement: "code-side countWords() + retryWithGroq()",
      targetAccuracy: "≥90% timing accuracy, ≤±8% word count tolerance",
    },
  });
}
