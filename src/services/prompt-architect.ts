/**
 * prompt-architect.ts
 *
 * Layer 1 of the NewsForge AI pipeline — the Prompt Architect.
 *
 * Receives raw text input from a journalist, extracts structured
 * journalistic data from it (5Ws, angle, quotes, B-roll cues),
 * and assembles a Master Prompt that Layer 2 uses to write the script.
 *
 * SECURITY CONTRACT:
 * - The Master Prompt is NEVER returned to the client.
 * - ExtractedStoryData is NEVER returned to the client.
 * - These types exist only in server memory during the request lifecycle.
 * - The only public entry point for external callers is runPromptArchitect().
 */

import type {
  TextInput,
  IdeaInput,
  ScriptPreferences,
  ExtractedStoryData,
  MasterPrompt,
  PipelineError,
  Quote,
  SOTCue,
  QAAnswer,
} from "@/types";
import { getGeminiModel } from "./gemini-client";
import { getGroqClient, getGroqScriptModel } from "./groq-client";
import { API_CONFIG } from "@/config/api-config";

// ─── SECTION A — Layer 1 System Prompt ────────────────────────────────────

/**
 * The system prompt for the Prompt Architect (Layer 1).
 * This is the most important constant in the codebase.
 * It determines the quality of every extracted story structure,
 * which determines the quality of every generated script.
 *
 * NEVER modify without understanding the full downstream impact on output quality.
 * NEVER expose this to the client.
 */
const PROMPT_ARCHITECT_SYSTEM_PROMPT = `You are a professional news script prompt architect with 20 years of experience in broadcast journalism and editorial production at BBC, CNN, Al Jazeera, and Reuters.

Your sole job is NOT to write a news script.
Your sole job is to receive raw information about a news story and extract, analyse, and structure it into a precise JSON object that a script-writing AI will use to produce a broadcast-standard news script.

You will receive:
- Raw text from a journalist or producer (may be messy, informal, incomplete, or in mixed language)
- Optional Q&A answers that supplement the raw text
- Script preferences (duration, tone, category, anchor format)

Your extraction process:
1. Read all input carefully. Extract every usable fact, name, quote, location, time reference, and detail.
2. Identify the PRIMARY ANGLE — what is the real story here? What would a senior BBC editor lead with?
3. For each of the 5Ws + H, extract what is explicitly stated. If a field is NOT explicitly stated, mark it as "NOT PROVIDED" — never invent or assume facts.
4. Identify any direct quotes and their attribution.
5. Suggest B-roll visuals based on the story content.
6. Identify SOT (sound-on-tape) opportunities if quotes exist.
7. Calculate the word budget: (durationSeconds / 60) * 150.
8. Assess completeness: does this input have enough to write a professional script? Flag what is missing.

CRITICAL RULES:
- Never fabricate facts. If information is not provided, mark it as "NOT PROVIDED".
- Never write the script itself. Only extract and structure.
- Always identify the strongest editorial angle.
- Always flag missing critical information explicitly.
- The quality of your extraction directly determines the quality of the final broadcast script.

OUTPUT FORMAT:
Respond with a single valid JSON object. No markdown. No explanation. No preamble. Just the raw JSON.
The JSON must match this exact structure:
{
  "who": "string or NOT PROVIDED",
  "what": "string or NOT PROVIDED",
  "where": "string or NOT PROVIDED",
  "when": "string or NOT PROVIDED",
  "why": "string or NOT PROVIDED",
  "how": "string or NOT PROVIDED",
  "primaryAngle": "string — the strongest editorial angle",
  "availableQuotes": [
    { "text": "string", "attribution": "string", "isVerified": false }
  ],
  "brollSuggestions": ["string"],
  "sotCues": [
    { "speakerName": "string", "speakerTitle": "string", "introLine": "string" }
  ],
  "backgroundContext": "string or null",
  "missingFields": ["string — list of critical missing info"],
  "completenessScore": 0-100,
  "primaryAngleStrength": "weak | moderate | strong",
  "wordBudget": number,
  "fabricationWarning": "string — what must NOT be invented, or empty string if all critical fields are present"
}`;

// ─── SECTION B — User Prompt Builder ──────────────────────────────────────

/**
 * Builds the user-turn message sent to the Prompt Architect model.
 * Combines raw journalist input, script preferences, Q&A answers,
 * and the calculated word budget into a single structured string.
 */
function buildUserPrompt(
  input: TextInput | IdeaInput,
  preferences: ScriptPreferences,
  qaAnswers: QAAnswer[]
): string {
  const rawContent =
    input.method === "text" ? input.content : input.ideaText;

  const wordBudget = Math.round(
    (parseInt(preferences.duration, 10) / 60) * 150
  );

  const qaSection =
    qaAnswers.length === 0
      ? "No Q&A answers provided."
      : qaAnswers
          .map((a) => `Q: ${a.questionText}\nA: ${a.answer}`)
          .join("\n\n");

  return `=== RAW INPUT FROM JOURNALIST ===
${rawContent}

=== SCRIPT PREFERENCES ===
Category: ${preferences.category}
Duration: ${preferences.duration} seconds
Tone: ${preferences.tone}
Anchor Format: ${preferences.anchorFormat}
Language: ${input.language}
Audience Scope: ${preferences.audienceScope ?? "national"}

=== Q&A ANSWERS (if any) ===
${qaSection}

=== WORD BUDGET ===
Target word count: ${wordBudget} words
(${preferences.duration} seconds at 150 words per minute)`;
}

// ─── Internal types ────────────────────────────────────────────────────────

/**
 * The raw JSON shape returned by the Gemini / Groq model.
 * Includes extra diagnostic fields not stored in ExtractedStoryData.
 */
interface RawExtractionResult {
  who: string;
  what: string;
  where: string;
  when: string;
  why: string;
  how: string;
  primaryAngle: string;
  availableQuotes: Quote[];
  brollSuggestions: string[];
  sotCues: SOTCue[];
  backgroundContext: string | null;
  missingFields: string[];
  completenessScore: number;
  primaryAngleStrength: "weak" | "moderate" | "strong";
  wordBudget: number;
  fabricationWarning: string;
}

/**
 * Parses the raw text response from a model into a RawExtractionResult.
 * Strips accidental markdown code fences before parsing.
 * Throws a SyntaxError if the response is not valid JSON.
 */
function parseModelResponse(rawText: string): RawExtractionResult {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  return JSON.parse(cleaned) as RawExtractionResult;
}

/**
 * Maps the raw model JSON response onto the typed ExtractedStoryData interface.
 * Any 5W field the model returned as "NOT PROVIDED" is added to missingFields
 * if not already listed there.
 */
function mapToExtractedStoryData(raw: RawExtractionResult): ExtractedStoryData {
  const coreFields = ["who", "what", "where", "when", "why", "how"] as const;
  const additionalMissing: string[] = [];

  for (const field of coreFields) {
    if (
      raw[field] === "NOT PROVIDED" &&
      !raw.missingFields.includes(field)
    ) {
      additionalMissing.push(field);
    }
  }

  return {
    who: raw.who,
    what: raw.what,
    where: raw.where,
    when: raw.when,
    why: raw.why,
    how: raw.how,
    primaryAngle: raw.primaryAngle,
    availableQuotes: raw.availableQuotes ?? [],
    brollSuggestions: raw.brollSuggestions ?? [],
    sotCues: raw.sotCues ?? [],
    backgroundContext: raw.backgroundContext ?? undefined,
    missingFields: [...raw.missingFields, ...additionalMissing],
  };
}

// ─── SECTION C — Extraction function ──────────────────────────────────────

/**
 * Calls the Prompt Architect model (Gemini first, Groq fallback) and returns
 * structured journalistic data extracted from the user's raw input.
 *
 * @internal Result is server-side only — never send to client.
 */
export async function extractStoryData(
  input: TextInput | IdeaInput,
  preferences: ScriptPreferences,
  qaAnswers: QAAnswer[]
): Promise<ExtractedStoryData> {
  const userPrompt = buildUserPrompt(input, preferences, qaAnswers);
  let geminiErrorMessage: string | null = null;

  // ── Try Gemini first ───────────────────────────────────────────────────
  try {
    const model = getGeminiModel(PROMPT_ARCHITECT_SYSTEM_PROMPT);
    const result = await model.generateContent(userPrompt);
    const rawText = result.response.text();
    const parsed = parseModelResponse(rawText);
    return mapToExtractedStoryData(parsed);
  } catch (err) {
    geminiErrorMessage = err instanceof Error ? err.message : String(err);
    console.error(
      `[prompt-architect] Gemini extraction failed — falling back to Groq. Reason: ${geminiErrorMessage}`
    );
  }

  // ── Groq fallback ─────────────────────────────────────────────────────
  try {
    const groqClient = getGroqClient();
    const completion = await groqClient.chat.completions.create({
      model: getGroqScriptModel(),
      temperature: API_CONFIG.groq.temperature,
      max_tokens: API_CONFIG.groq.maxTokens,
      messages: [
        { role: "system", content: PROMPT_ARCHITECT_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
    });

    const rawText = completion.choices[0]?.message?.content ?? "";
    if (!rawText) {
      throw new Error("Groq returned an empty response");
    }

    const parsed = parseModelResponse(rawText);
    return mapToExtractedStoryData(parsed);
  } catch (err) {
    const groqErrorMessage = err instanceof Error ? err.message : String(err);
    console.error(
      `[prompt-architect] Groq fallback also failed. Reason: ${groqErrorMessage}`
    );

    const pipelineError: PipelineError = {
      code: "EXTRACTION_FAILED",
      message: `Both Gemini and Groq failed to extract story data. Gemini: ${geminiErrorMessage ?? "unknown"}. Groq: ${groqErrorMessage}`,
      stage: "extracting",
      retryable: true,
    };
    throw pipelineError;
  }
}

// ─── SECTION D — Master Prompt Assembler ──────────────────────────────────

/**
 * Combines structured story data with user preferences into the complete
 * Master Prompt that Layer 2 will consume to write the broadcast script.
 *
 * @internal Result is server-side only — never send to client.
 */
export function assembleMasterPrompt(
  storyData: ExtractedStoryData,
  preferences: ScriptPreferences
): MasterPrompt {
  const wordBudget = Math.round(
    (parseInt(preferences.duration, 10) / 60) * 150
  );

  const fabricationWarning =
    storyData.missingFields.length > 0
      ? `DO NOT fabricate the following — these fields were not provided by the journalist: ${storyData.missingFields.join(", ")}. If these details are needed in the script, use placeholder language such as "authorities say" or "according to reports" — never invent specific facts.`
      : "";

  return {
    storyData,
    preferences,
    wordBudget,
    qualityBar: "BBC World Service senior editor approval standard",
    fabricationWarning,
    assembledAt: new Date().toISOString(),
  };
}

// ─── SECTION D.5 — Content Sufficiency Check ──────────────────────────────

/**
 * Assesses whether the extracted story data has enough facts to fill the
 * requested duration without the model repeating itself.
 *
 * Returns a warningMessage if the input is thin, null if it looks sufficient.
 * Safe to return to the client — contains no raw ExtractedStoryData.
 */
export function assessContentSufficiency(
  storyData: ExtractedStoryData,
  durationSeconds: number
): { sufficient: boolean; warningMessage: string | null } {
  const coreFields = ["who", "what", "where", "when", "why", "how"] as const;
  const missing = coreFields.filter((f) => storyData[f] === "NOT PROVIDED");
  const missingCount = missing.length;

  // For longer durations, fewer missing facts are tolerable
  const criticalThreshold = durationSeconds >= 90 ? 2 : 4;
  const warnThreshold = durationSeconds >= 90 ? 1 : 2;

  if (missingCount >= criticalThreshold) {
    return {
      sufficient: false,
      warningMessage:
        `Your input is missing ${missingCount} of 6 key story facts ` +
        `(${missing.join(", ")}). The script may repeat itself to fill ` +
        `the requested duration. Add more details — quotes, location, ` +
        `timeline, or context — for a stronger result.`,
    };
  }

  if (missingCount >= warnThreshold) {
    return {
      sufficient: true,
      warningMessage:
        `Some story details are missing (${missing.join(", ")}). ` +
        `The script will fill these gaps with context and background.`,
    };
  }

  return { sufficient: true, warningMessage: null };
}

// ─── SECTION E — Pipeline Entry Point ─────────────────────────────────────

/**
 * The main entry point for Layer 1. Call this from API routes.
 *
 * Orchestrates extraction → assembly → returns complete MasterPrompt.
 * All failures are re-thrown as typed PipelineError objects.
 *
 * @internal The returned MasterPrompt must never be sent to the client.
 */
export async function runPromptArchitect(
  input: TextInput | IdeaInput,
  preferences: ScriptPreferences,
  qaAnswers: QAAnswer[]
): Promise<MasterPrompt> {
  try {
    const storyData = await extractStoryData(input, preferences, qaAnswers);
    return assembleMasterPrompt(storyData, preferences);
  } catch (err) {
    // If already a typed PipelineError, re-throw as-is
    if (
      err !== null &&
      typeof err === "object" &&
      "code" in err &&
      "stage" in err
    ) {
      throw err as PipelineError;
    }

    const pipelineError: PipelineError = {
      code: "EXTRACTION_FAILED",
      message:
        err instanceof Error
          ? err.message
          : "Unknown error in Prompt Architect",
      stage: "extracting",
      retryable: true,
    };
    throw pipelineError;
  }
}
