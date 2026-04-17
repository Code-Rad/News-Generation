# NewsForge — Full Context for New Claude Session
# Read this entire file before doing anything. It is the complete state of the project.
# After reading, you can continue from Prompt 6 of 12 without asking questions.

---

## 1. WHAT THIS PROJECT IS

**NewsForge** — AI-powered Professional Broadcast News Script Generator.
A journalist pastes raw story notes, the system extracts editorial structure,
asks follow-up questions if needed, and generates a broadcast-quality script
(CNN/BBC/Al Jazeera standard).

**Project path:** `C:\Internship\My Work\newsforge\`
*(The path has spaces — always quote it in shell commands.)*

**Owner:** Radhesh. Being built as a real product.

---

## 2. HOW TO START THE DEV SERVER

```bash
cd "C:\Internship\My Work\newsforge"
npm run dev
```

Server runs at `http://localhost:3000`

**CRITICAL:** Do NOT use `npm --prefix <path>` or `npx --prefix`.
Turbopack in Next.js 16 cannot resolve paths when launched via `--prefix` across directories.
Always `cd` into the project directory first.

---

## 3. TECH STACK — LOCKED, DO NOT CHANGE

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16.2.2, App Router ONLY (never Pages Router) |
| Language | TypeScript strict mode — `no any` EVER, zero exceptions |
| Styling | Tailwind CSS + shadcn/ui |
| AI Layer 1 | Google Gemini 2.5 Flash (`gemini-2.5-flash`) |
| AI Layer 2 | Groq Llama 3.3 70B (`llama-3.3-70b-versatile`) |
| Fallback | OpenRouter (`meta-llama/llama-3.3-70b-instruct:free`) |
| Validation | Zod v4 (important: v4 syntax differs from v3) |
| Components | shadcn/ui — never edit files in `src/components/ui/` manually |

---

## 4. ENVIRONMENT VARIABLES

File: `C:\Internship\My Work\newsforge\.env.local`

```
GEMINI_API_KEY=...
GROQ_API_KEY=...
OPENROUTER_API_KEY=...
NEXT_PUBLIC_APP_NAME=NewsForge
NEXT_PUBLIC_APP_VERSION=0.1.0
```

Both `gemini-client.ts` and `groq-client.ts` throw at module load time if keys are missing.

---

## 5. TWO-LAYER AI PIPELINE — CORE ARCHITECTURE

```
User raw text input
        │
        ▼
┌───────────────────────────────┐
│  LAYER 1 — Prompt Architect   │  ← Gemini 2.5 Flash (Groq fallback)
│  src/services/prompt-architect│
│  - Extracts 5W+H from raw text│
│  - Calculates completeness    │
│  - Assembles Master Prompt    │
│  INTERNAL ONLY — never client │
└───────────────┬───────────────┘
                │  MasterPrompt (server memory only)
                ▼
┌───────────────────────────────┐   Optional: Q&A engine fills gaps
│  LAYER 2 — Script Generator   │  ← Groq Llama 3.3 70B (OpenRouter fallback)
│  src/services/script-generator│  ← NOT YET BUILT (Prompt 5)
│  - Writes the broadcast script│
│  - Returns GeneratedScript    │
│  SAFE to return to client     │
└───────────────────────────────┘
```

**SECURITY CONTRACT — enforced in every route:**
- `ExtractedStoryData` → NEVER sent to client
- `MasterPrompt` → NEVER sent to client
- Only `GeneratedScript`, `QASession`, `QASessionSummary` go to client

---

## 6. COMPLETE FILE STRUCTURE (current state)

```
C:\Internship\My Work\newsforge\
├── CLAUDE.md                          ← Project memory (always update after each prompt)
├── NEWSFORGE_CONTEXT.md               ← THIS FILE
├── .env.local                         ← API keys (never commit)
├── package.json
├── tsconfig.json
├── next.config.ts
└── src/
    ├── app/
    │   ├── layout.tsx
    │   ├── page.tsx
    │   ├── globals.css
    │   └── api/
    │       ├── health/route.ts                      ✅ built
    │       ├── test-architect/route.ts               ✅ built (dev only)
    │       ├── generate-script/route.ts              ✅ built
    │       ├── revise-script/route.ts                ❌ NOT YET (Prompt 7)
    │       ├── export-script/route.ts                ❌ NOT YET (Prompt 9)
    │       └── qa/
    │           ├── generate-questions/route.ts       ✅ built
    │           ├── record-answer/route.ts            ✅ built
    │           ├── record-skip/route.ts              ✅ built
    │           └── complete-session/route.ts         ✅ built
    ├── components/
    │   └── ui/                                       ✅ shadcn components (do not edit)
    ├── config/
    │   └── api-config.ts                             ✅ built
    ├── lib/
    │   ├── constants.ts                              ✅ built
    │   ├── utils.ts                                  ✅ built
    │   └── validators.ts                             ✅ built
    ├── services/
    │   ├── gemini-client.ts                          ✅ built
    │   ├── groq-client.ts                            ✅ built
    │   ├── prompt-architect.ts                       ✅ built
    │   ├── qa-engine.ts                              ✅ built
    │   ├── script-generator.ts                       ✅ built
    │   └── index.ts                                  ✅ built (barrel)
    └── types/
        ├── input.types.ts                            ✅ built
        ├── qa.types.ts                               ✅ built
        ├── pipeline.types.ts                         ✅ built
        ├── script.types.ts                           ✅ built
        ├── api.types.ts                              ✅ built
        └── index.ts                                  ✅ built (barrel)
```

---

## 7. ALL TYPES — COMPLETE DEFINITIONS

### src/types/input.types.ts
```typescript
export type InputMethod = "text" | "voice" | "document" | "template" | "idea";
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];
export type ScriptTone = (typeof SCRIPT_TONES)[number];
export type AnchorFormat = (typeof ANCHOR_FORMATS)[number];
export type ScriptLanguage = "english" | "hindi" | "bilingual";
export type ScriptDuration = (typeof SCRIPT_DURATIONS)[number]["value"]; // "30"|"60"|"90"|"120"|"180"

export interface TextInput { method: "text"; content: string; language: ScriptLanguage; }
export interface VoiceInput { method: "voice"; transcript: string; originalLanguage: string; durationSeconds: number; language: ScriptLanguage; }
export interface DocumentInput { method: "document"; extractedText: string; fileName: string; fileType: "pdf"|"docx"|"txt"; language: ScriptLanguage; }
export interface TemplateInput { method: "template"; templateId: string; templateName: string; filledFields: Record<string, string>; language: ScriptLanguage; }
export interface IdeaInput { method: "idea"; ideaText: string; qaAnswers: QAAnswer[]; language: ScriptLanguage; }
export type RawUserInput = TextInput | VoiceInput | DocumentInput | TemplateInput | IdeaInput;

export interface ScriptPreferences {
  duration: ScriptDuration;
  tone: ScriptTone;
  anchorFormat: AnchorFormat;
  category: NewsCategory;
  targetNetwork?: string;
}
export interface UserSubmission { id: string; input: RawUserInput; preferences: ScriptPreferences; submittedAt: string; }
```

### src/types/qa.types.ts
```typescript
export type QuestionCategory = "who"|"what"|"where"|"when"|"why"|"how"|"quotes"|"visuals"|"background"|"format";

export interface QAQuestion { id: string; category: QuestionCategory; questionText: string; helpText: string; isRequired: boolean; order: number; }
export interface QAAnswer { questionId: string; questionText: string; answer: string; answeredAt: string; }
export interface QASkippedQuestion { questionId: string; questionText: string; skippedAt: string; }

export interface QASession {
  sessionId: string;
  questions: QAQuestion[];
  answers: QAAnswer[];
  skippedQuestions: QASkippedQuestion[];
  startedAt: string;
  completedAt?: string;
  status: "active" | "completed" | "abandoned";
}
export interface QASessionSummary { totalQuestions: number; answeredCount: number; skippedCount: number; hasMinimumInfo: boolean; }
```

### src/types/pipeline.types.ts (SERVER-SIDE ONLY — never send to client)
```typescript
export interface Quote { text: string; attribution: string; isVerified: boolean; }
export interface SOTCue { speakerName: string; speakerTitle: string; introLine: string; duration?: number; }

export interface ExtractedStoryData {
  who: string; what: string; where: string; when: string; why: string; how: string;
  primaryAngle: string;
  availableQuotes: Quote[];
  brollSuggestions: string[];
  sotCues: SOTCue[];
  backgroundContext?: string;
  missingFields: string[];
}

export interface MasterPrompt {
  storyData: ExtractedStoryData;
  preferences: ScriptPreferences;
  wordBudget: number;
  qualityBar: string;
  fabricationWarning: string;
  assembledAt: string;
}

export type PipelineStage = "idle"|"extracting"|"assembling"|"generating"|"complete"|"error";
export type PipelineErrorCode = "EXTRACTION_FAILED"|"ASSEMBLY_FAILED"|"GENERATION_FAILED"|"API_UNAVAILABLE"|"RATE_LIMIT_EXCEEDED"|"INVALID_INPUT"|"INSUFFICIENT_DATA";
export interface PipelineError { code: PipelineErrorCode; message: string; stage: PipelineStage; retryable: boolean; }
```

### src/types/script.types.ts (safe to send to client)
```typescript
export type ScriptSegmentType = "cold-open"|"lead"|"body"|"sot"|"broll"|"transition"|"signoff";

export interface ScriptSegment { type: ScriptSegmentType; label: string; content: string; durationEstimate?: number; speakerNote?: string; }

export interface GeneratedScript {
  id: string;
  segments: ScriptSegment[];
  fullText: string;
  wordCount: number;
  estimatedDuration: number;
  targetDuration: number;
  language: ScriptLanguage;
  category: NewsCategory;
  tone: ScriptTone;
  anchorFormat: AnchorFormat;
  generatedAt: string;
  modelUsed: string;
  version: number;
}
export interface ScriptRevisionRequest { scriptId: string; revisionType: "tone"|"length"|"section"|"full"; targetSection?: ScriptSegmentType; instruction: string; }
export type ExportFormat = "docx" | "pdf" | "txt";
```

### src/types/api.types.ts
```typescript
export interface ApiResponse<T> { success: boolean; data?: T; error?: ApiError; timestamp: string; }
export interface ApiError { code: string; message: string; details?: string; }
export interface GenerateScriptRequest { submission: UserSubmission; }
export interface GenerateScriptResponse { script: GeneratedScript; processingTimeMs: number; }
export interface ReviseScriptRequest { revision: ScriptRevisionRequest; currentScript: GeneratedScript; originalSubmission: UserSubmission; }
export interface ReviseScriptResponse { script: GeneratedScript; processingTimeMs: number; }
```

---

## 8. CONSTANTS (src/lib/constants.ts)

```typescript
export const SCRIPT_DURATIONS = [
  { label: "30 seconds", value: "30", wordCount: 75 },
  { label: "60 seconds", value: "60", wordCount: 150 },
  { label: "90 seconds", value: "90", wordCount: 225 },
  { label: "2 minutes", value: "120", wordCount: 300 },
  { label: "3 minutes", value: "180", wordCount: 450 },
] as const;

export const NEWS_CATEGORIES = ["Breaking News","Politics","Crime & Justice","Business & Economy","International","Technology","Health","Environment","Sports","Entertainment","Human Interest","Investigative"] as const;

export const SCRIPT_TONES = ["Urgent / Breaking","Neutral / Informational","Investigative","Human Interest / Soft","Analytical"] as const;

export const ANCHOR_FORMATS = ["Single Anchor","Anchor + Field Reporter Toss","Voiceover Only","Anchor + SOT Heavy"] as const;
```

---

## 9. API CONFIG (src/config/api-config.ts)

```typescript
export const API_CONFIG = {
  gemini:     { model: "gemini-2.5-flash", maxTokens: 8192, temperature: 0.3 },
  groq:       { scriptModel: "llama-3.3-70b-versatile", whisperModel: "whisper-large-v3", maxTokens: 4096, temperature: 0.4 },
  openrouter: { baseURL: "https://openrouter.ai/api/v1", fallbackModel: "meta-llama/llama-3.3-70b-instruct:free", maxTokens: 4096, temperature: 0.4 },
} as const;
```

---

## 10. SERVICES SUMMARY

### gemini-client.ts
- `getGeminiModel(systemInstruction?: string): GenerativeModel`
- Creates a FRESH model instance per call (not cached)
- systemInstruction MUST be set at model creation time — not call time
- The `GoogleGenerativeAI` client object is cached; the model is not

### groq-client.ts
- `getGroqClient(): Groq` — cached singleton
- `getGroqScriptModel(): string` — returns `API_CONFIG.groq.scriptModel`

### prompt-architect.ts (Layer 1)
- `extractStoryData(input, preferences, qaAnswers): Promise<ExtractedStoryData>` — Gemini→Groq→throws PipelineError
- `assembleMasterPrompt(storyData, preferences): MasterPrompt` — pure function, no AI call
- `runPromptArchitect(input, preferences, qaAnswers): Promise<MasterPrompt>` — public entry point

**Word budget formula:** `Math.round((parseInt(duration, 10) / 60) * 150)`
**Quality bar string baked into every MasterPrompt:** `"BBC World Service senior editor approval standard"`

### qa-engine.ts (Prompt 4)
All state functions are IMMUTABLE — they return new objects, never mutate input.

- `runQAEngine(input, preferences, storyData): Promise<QASession>` — main entry, generates questions
- `createQASession(questions): QASession`
- `recordAnswer(session, questionId, answerText): QASession`
- `recordSkip(session, questionId): QASession`
- `completeSession(session): QASession`
- `abandonSession(session): QASession`
- `getSessionSummary(session, completenessScore): QASessionSummary`

**`hasMinimumInfo`:** `completenessScore >= 60 || session.answers.length >= 3`
**Max questions:** 8. If completenessScore > 80, generate at most 3.
**Question generation:** Gemini → Groq → hardcoded fallback (never fails)
**No server-side session storage:** session travels as JSON in every request body

---

## 11. API ROUTES — BUILT SO FAR

### GET /api/health
Returns `{ status, version, apiKeysConfigured: { gemini, groq, openrouter } }`

### GET+POST /api/test-architect
POST body: `{ rawText, duration, category, tone, anchorFormat, language }`
Returns summary only (completenessScore, primaryAngle, extractedFields, wordBudget, missingFields count)
Dev-only route — never returns ExtractedStoryData

### POST /api/qa/generate-questions
Body: `{ rawText, duration, category, tone, anchorFormat, language, targetNetwork? }`
Returns: `{ session: QASession, summary: QASessionSummary, completenessScore: number }`
Duration valid values: `"30" | "60" | "90" | "120" | "180"` (strings, not numbers)

### POST /api/qa/record-answer
Body: `{ session: QASession, questionId: string, answer: string }`
Returns: `{ session: QASession, summary: QASessionSummary }`

### POST /api/qa/record-skip
Body: `{ session: QASession, questionId: string }`
Returns: updated `QASession`

### POST /api/qa/complete-session
Body: `{ session: QASession, action: "complete" | "abandon" }`
Returns: `{ session: QASession, summary: QASessionSummary }`

---

## 12. VALIDATORS (src/lib/validators.ts) — KEY NOTES

- **Zod v4** — `z.enum()` accepts plain mutable arrays. Spread `as const` arrays: `z.enum([...SCRIPT_TONES])`
- `GetQuestionsRequestSchema` uses `z.string().min(1)` for tone/anchorFormat/category (not enum) — route handler must cast: `tone as ScriptTone`, `anchorFormat as AnchorFormat`, `category as NewsCategory`
- `QASessionSchema` is a full Zod shape of the QASession — passed in every QA route body
- All route handlers follow the same pattern: parse JSON → safeParse → return 400 on failure → try/catch on AI calls → return 500 on error

---

## 13. VERIFIED TEST RESULTS (all passing as of Prompt 4)

| Test | Endpoint | Input | Result |
|------|----------|-------|--------|
| Health check | GET /api/health | — | `status: ok`, both keys configured |
| Layer 1 detailed | POST /api/test-architect | Ghaziabad fire story | `completenessScore: 100`, `extractedFields: 6`, `wordBudget: 150` |
| QA vague | POST /api/qa/generate-questions | "Fire broke out somewhere" | `completenessScore: 17`, `8 questions`, `status: active` |
| QA detailed | POST /api/qa/generate-questions | Ghaziabad fire detail | `completenessScore: 100`, `3 questions`, `hasMinimumInfo: true` |
| Record answer | POST /api/qa/record-answer | session + q1 answer | `answeredCount: 1`, answer stored immutably |
| Complete session | POST /api/qa/complete-session | session + "complete" | `status: completed`, `completedAt: set` |
| Script generation | POST /api/generate-script | Karol Bagh fire (60s, Breaking News) | `success: true`, `modelUsed: llama-3.3-70b-versatile`, `wordCount: 65`, `segmentCount: 3`, `processingTimeMs: 9448`, masterPrompt absent |

---

## 14. DECISIONS LOCKED — DO NOT REVISIT

1. App Router only. Never Pages Router.
2. `no any` — zero exceptions, strict TypeScript everywhere.
3. All types imported from `"@/types"` barrel only.
4. All model names from `src/config/api-config.ts` only.
5. API keys from `process.env` only. Never hardcoded.
6. `MasterPrompt` and `ExtractedStoryData` — NEVER sent to client.
7. Word budget: `(durationSeconds / 60) * 150` words.
8. Layer 1 temperature: `0.3`. Layer 2 temperature: `0.4`.
9. Input scope: TEXT ONLY for now. Other types exist but are not implemented.
10. Q&A is fully optional — zero answers is valid.
11. All Q&A state mutations are immutable (return new objects).
12. Script quality bar: "BBC World Service senior editor approval standard". Non-negotiable.

---

## 15. KNOWN GOTCHAS

- **Path spaces:** `"C:\Internship\My Work\newsforge"` — always quote in bash commands
- **Duration is a string:** `"60"` not `60`. The Zod schema validates string enum values.
- **Zod v4 enum syntax:** `z.enum([...READONLY_CONST])` — spread required to make it mutable
- **Gemini model:** fresh instance per call (see gemini-client.ts). Do not cache the model object.
- **`getSessionSummary` completenessScore param:** routes that don't have the original score pass `0` — the frontend tracks it from the generate-questions response.
- **Windows OS, bash shell via Git Bash/MSYS2:** use `/` paths in bash, but Node.js needs Windows paths (`C:\...`). Use `process.env.TEMP` for temp files in Node scripts.
- **`npx tsc --noEmit`** — run this to type-check without building. Must exit 0 before any prompt is considered complete.
- **`npm run build`** — must exit 0. Currently builds 9 routes successfully.
- **OpenRouter headers:** ALL FOUR required — `Authorization`, `Content-Type`, `HTTP-Referer: https://newsforge.app`, `X-Title: NewsForge`. Missing any returns 403 silently.
- **`LLMScriptResponseSchema`** validates only `{ segments: [...] }` — the LLM response shape. `GeneratedScriptSchema` (internal, not exported) validates the full object for revision/export routes. Do not confuse them.
- **Input method guard in generate-script route:** voice/document/template return 400 before Layer 1 runs. Only "text" and "idea" reach the pipeline.

---

## 16. PROMPT SERIES STATUS

| Prompt | Topic | Status |
|--------|-------|--------|
| 1 | Project scaffold, dependencies, health check | ✅ Complete & verified |
| 2 | TypeScript type system, Zod validators | ✅ Complete & verified |
| 3 | CLAUDE.md + Prompt Architect (Layer 1) | ✅ Complete & verified |
| 4 | Q&A Interview Engine | ✅ Complete & verified |
| 5 | Script Generator service (Layer 2) + /api/generate-script | ✅ Complete & verified |
| **6** | **Script display UI — main page component** | **← START HERE** |
| 7 | Script revision — /api/revise-script | ❌ Not started |
| 8 | Export — /api/export-script (DOCX, PDF, TXT) | ❌ Not started |
| 9 | Script history / session state | ❌ Not started |
| 10 | Idea input mode (IdeaInput → full QA flow) | ❌ Not started |
| 11 | Error states, loading states, edge cases | ❌ Not started |
| 12 | Final polish, production readiness | ❌ Not started |

---

## 17. WHAT TO BUILD NEXT — PROMPT 6

**Goal:** Build the Script Display UI — the main page component where journalists enter story information and see their generated script.

**This is the first UI work in the project.** All previous prompts were backend-only.

**Files to create/update:**
- `src/app/page.tsx` — replace the scaffold placeholder with the real UI
- `src/components/ScriptForm.tsx` — input form (text area + preferences selectors)
- `src/components/ScriptDisplay.tsx` — renders the `GeneratedScript` segments

**What the UI must do:**
1. Form accepts: raw story text, duration (dropdown from `SCRIPT_DURATIONS`), category (dropdown from `NEWS_CATEGORIES`), tone (dropdown from `SCRIPT_TONES`), anchor format (dropdown from `ANCHOR_FORMATS`)
2. On submit: POST to `/api/generate-script` with a `UserSubmission` payload
3. Show loading state while waiting (pipeline takes ~5–10 seconds)
4. On success: render each segment with its label, type badge, and content
5. Show word count, estimated duration, model used, and processing time
6. Error handling: show error message if 400/422/500 returned

**Type safety rules (same as all other files):**
- No `any`. All types from `"@/types"` barrel.
- Use `GeneratedScript`, `ScriptSegment`, `ScriptPreferences` from types.
- Use constants from `"@/lib/constants"` for dropdown values.
- Use shadcn/ui components: `Button`, `Textarea`, `Select`, `Card`, `Badge`.

**Do NOT build:** revision UI, export UI, Q&A flow UI — those are later prompts.

---

## 18. SCRIPT GENERATOR SERVICE — IMPLEMENTATION NOTES (Prompt 5, built)

`src/services/script-generator.ts`:
- `runScriptGenerator(masterPrompt, submission): Promise<GeneratedScript>` — public entry
- `buildSystemPrompt(masterPrompt)` — embeds wordBudget, qualityBar, fabricationWarning verbatim
- `buildStoryBriefing(masterPrompt)` — formats 5W+H, quotes, broll, sotCues as structured briefing
- `callGroq(systemPrompt, briefing)` — uses `getGroqClient()` singleton
- `callOpenRouter(systemPrompt, briefing)` — uses `fetch()`, requires all 4 headers
- `parseAndValidateLLMResponse(rawText)` — strips fences, JSON.parse, `LLMScriptResponseSchema.safeParse`
- `buildGeneratedScript(segments, modelUsed, masterPrompt, submission)` — assembles full `GeneratedScript`

`LLMScriptResponseSchema` in `validators.ts` — validates `{ segments: Array<{type, label, content, ...}> }` min 1 item. Used only in `script-generator.ts`.

---

## 19. HOW TO USE THIS FILE IN A NEW SESSION

1. Read this entire file top to bottom.
2. Open the project: `C:\Internship\My Work\newsforge\`
3. The build currently passes — `npm run build` exits 0 with 9 routes.
4. Start from **Prompt 6** — build the Script Display UI in `src/app/page.tsx`.
5. After each prompt completes: update `CLAUDE.md`, run `npx tsc --noEmit`, run `npm run build`, run the curl test.
6. This file (`NEWSFORGE_CONTEXT.md`) should also be updated at the end of each prompt to reflect the new state.
