# NewsForge — Project Memory for Claude Code

## What This Project Is
NewsForge is an AI-powered Professional Broadcast News Script
Generator. It takes raw text input from journalists and news
producers and generates broadcast-standard news scripts
comparable in quality to CNN, BBC, Al Jazeera, and Reuters.

## Critical Architecture Rules
- This is a TWO-LAYER AI PIPELINE. Never collapse it into one.
- Layer 1 (Prompt Architect): Extracts story structure from
  raw text. Assembles Master Prompt. INTERNAL ONLY.
  Never exposed to client. Never logged. Never returned in
  any API response.
- Layer 2 (Script Generator): Consumes Master Prompt.
  Produces the final broadcast script. This is what the
  user receives.
- The Master Prompt is the bridge between layers.
  It lives only in server memory during the request lifecycle.

## Input Scope (Current)
TEXT ONLY. The user types or pastes raw story information.
Voice, audio, and document inputs are out of scope for now.
Types for those exist in src/types/ but are NOT implemented.

## Tech Stack
- Next.js 16 with App Router (no Pages Router ever)
- TypeScript strict mode (no `any` ever)
- Tailwind CSS + shadcn/ui
- Google Gemini 2.5 Flash (Layer 1 — Prompt Architect)
- Groq Llama 3.3 70B (Layer 2 — Script Generator + fallback)
- OpenRouter free models (secondary fallback)

## Folder Structure
src/
├── app/
│   ├── layout.tsx
│   ├── page.tsx
│   ├── globals.css
│   └── api/
│       ├── health/route.ts
│       ├── test-architect/route.ts   (dev only — remove before prod)
│       ├── generate-script/route.ts  (Layer 1 → Layer 2 pipeline)
│       ├── export-script/route.ts    (docx / pdf / txt export)
│       └── qa/
│           ├── generate-questions/route.ts
│           ├── record-answer/route.ts
│           ├── record-skip/route.ts
│           └── complete-session/route.ts
├── components/
│   └── ui/              (shadcn — do not edit manually)
├── lib/
│   ├── constants.ts     (all app constants)
│   ├── utils.ts         (shared utilities)
│   └── validators.ts    (Zod schemas)
├── services/            (AI pipeline services live here)
│   ├── gemini-client.ts (Gemini SDK singleton)
│   ├── groq-client.ts   (Groq SDK singleton)
│   ├── prompt-architect.ts  (Layer 1 — Prompt Architect)
│   ├── qa-engine.ts     (Q&A session state machine)
│   ├── script-generator.ts  (Layer 2 — Precision Broadcast Engine)
│   └── index.ts         (barrel export)
├── types/               (all TypeScript types — single source)
│   ├── input.types.ts
│   ├── qa.types.ts
│   ├── pipeline.types.ts
│   ├── script.types.ts
│   ├── api.types.ts
│   └── index.ts         (barrel export — always import from here)
└── config/
    └── api-config.ts    (model names and provider config)

## Environment Variables
GEMINI_API_KEY        — Google AI Studio (Layer 1)
GROQ_API_KEY          — Groq (Layer 2 + fallback)
OPENROUTER_API_KEY    — OpenRouter (secondary fallback)
NEXT_PUBLIC_APP_NAME  — "NewsForge"
NEXT_PUBLIC_APP_VERSION — "0.1.0"

## Decisions Locked — Do Not Revisit
1. App Router only. Never Pages Router.
2. No `any` type anywhere. Ever.
3. All types imported from "@/types" barrel only.
4. Model names only from src/config/api-config.ts.
5. API keys only from process.env. Never hardcoded.
6. Master Prompt never sent to client.
7. Word targets live in DURATION_WORD_TARGETS (constants.ts) — single source.
   30s: 68–82 (target 75). 60s: 140–162 (target 150).
   90s: 210–240 (target 225). 120s: 280–320 (target 300).
   180s: 420–480 (target 450). 150wpm flat rate, no pause deductions.
   Enforcement is CODE-SIDE via countWords() + retryWithGroq() in
   script-generator.ts. Model self-reporting is NOT trusted. recalculateMetadata()
   overwrites all model claims with reality after every generation.
8. Layer 1 temperature: 0.3. Layer 2 temperature: 0.4.
9. Input: text only (current scope).
10. Q&A is fully optional and user-controlled.

## What Has Been Built (Updated per prompt)
- Prompt 1: Full project scaffold, health check API,
  all dependencies installed, environment configured.
- Prompt 2: Complete TypeScript type system (6 files),
  Zod validators, barrel export. Zero any types.
- Prompt 3: CLAUDE.md created. Prompt Architect
  service (Layer 1) built. Gemini primary with Groq
  fallback. Test endpoint at /api/test-architect
  verified with live API response (extractedFields=6,
  completenessScore=100, wordBudget=150 confirmed).
- Prompt 4: Q&A Interview Engine built. QA session
  types (QAQuestion, QAAnswer, QASession, etc.) in
  src/types/qa.types.ts. State management in
  src/services/qa-engine.ts (immutable, all functions
  return new objects). Four API routes:
    /api/qa/generate-questions  (Layer 1 → QA engine)
    /api/qa/record-answer
    /api/qa/record-skip
    /api/qa/complete-session
  Verified: vague input → completenessScore=17, 8 Qs;
  detailed input → completenessScore=100, 3 Qs;
  record-answer → answer stored, session immutable;
  complete-session → status="completed", completedAt set.
  hasMinimumInfo: completenessScore>=60 OR answeredCount>=3.
- Prompt 6: Design system established. 12 components built
  in src/components/newsforge/. Dark broadcast aesthetic
  (#0a0a0a bg, #dc2626 accent). CSS tokens in globals.css
  :root, mapped via @theme inline to Tailwind nf-* classes.
  Inter font, dark class on <html>. All verified in browser:
  HTTP 200, dark class applied, all component content present
  including nf-pulse-dot, nf-bar-slide, font-mono, CategoryBadge,
  ScriptSegmentCard, StepIndicator, GeneratingLoader.
- Prompt 7: Text Input Collection Interface built. InputStep
  component (src/components/newsforge/input-step.tsx) — "use client",
  multi-section form: hero heading, font-mono textarea (min-h-200px,
  char count 0/10,000), 4 select dropdowns (duration/category/tone/
  anchorFormat), 3 language toggle buttons (English/Hindi/Bilingual),
  optional targetNetwork input. Submit handler: validates rawText ≥10
  chars, builds UserSubmission with crypto.randomUUID(), POSTs flat
  body to /api/qa/generate-questions (rawText + preference fields),
  receives {session, summary} from API, calls onSubmitSuccess.
  Error translation by HTTP status (400/429/500/network).
  GeneratingLoader shown while isSubmitting=true.
  page.tsx replaced with 3-step flow state container: step 1=InputStep,
  steps 2+3=inline placeholders. npx tsc --noEmit clean, npm run build
  passes. /api/qa/generate-questions endpoint already existed from
  Prompt 4 — response shape is {session: QASession, summary:
  QASessionSummary, completenessScore} (NOT GetQuestionsResponse type).
- Prompt 5: Script Generator Service (Layer 2) initial build.
  src/services/script-generator.ts — runScriptGenerator().
  Groq Llama 3.3 70B primary, OpenRouter fallback.
  Defensive JSON parsing with markdown-fence stripping.
  Zod validation (LLMScriptResponseSchema) on every response.
  PipelineError thrown if all providers fail.
  src/app/api/generate-script/route.ts — production route.
  POST only. Accepts UserSubmission, runs Layer 1 → Layer 2,
  returns ApiResponse<GenerateScriptResponse>. MasterPrompt
  never exposed. Initial verify: wordCount=65, segmentCount=3.
  NOTE: Layer 2 system prompt was completely rewritten in Prompt 8.
- Prompt 8: Precision broadcast script engine + Q&A UI.
  LAYER 2 REWRITE — src/services/script-generator.ts:
    BROADCAST_SYSTEM_PROMPT constant — 25-year veteran broadcast
    journalist persona, stateless, no template literals.
    NET_WORD_TARGETS: {30:{words:62,tolerance:4}, 60:{words:119,
    tolerance:6}, 90:{words:178,tolerance:8}, 120:{words:238,
    tolerance:10}, 180:{words:357,tolerance:15}}.
    buildStoryBriefing(masterPrompt, submission) — second param
    added so language from submission.input.language is included.
    LLM JSON response shape: {scriptText, spokenWordCount,
    pauseBreakdown, effectiveDurationSeconds, targetDurationSeconds,
    accuracyPercentage, withinTolerance, ttsReadyConfirmation}.
    Self-verification loop: 4-step count→calculate→compare→revise.
    buildGeneratedScript maps LLM response → GeneratedScript with
    ttsMetadata populated. spokenWordCount → wordCount,
    effectiveDurationSeconds → estimatedDuration.
  TYPE UPDATES — src/types/script.types.ts:
    TTSPauseBreakdown interface (6 fields).
    TTSMetadata interface (6 fields).
    GeneratedScript.ttsMetadata?: TTSMetadata added.
  VALIDATOR UPDATES — src/lib/validators.ts:
    TTSPauseBreakdownSchema and TTSMetadataSchema added.
    LLMScriptResponseSchema replaced with broadcast shape.
    GeneratedScriptSchema gets ttsMetadata: TTSMetadataSchema.optional().
  CONSTANT UPDATES — src/lib/constants.ts:
    SCRIPT_DURATIONS.wordCount updated to net spoken word targets.
  Q&A UI — src/components/newsforge/qa-step.tsx (new file):
    Phases: "menu" → "answering" → "done".
    Zero-question auto-trigger via useRef(false) + useEffect on mount.
    buildUpdatedSubmission: TextInput → IdeaInput when answers exist.
    Loader stage progression: "extracting"→"assembling"→"generating".
    POSTs to /api/qa/record-answer, /api/qa/record-skip,
    /api/qa/complete-session. On done → calls onGenerateScript.
    Direct sibling imports (not barrel) to avoid circular references.
    isGenerating shows GeneratingLoader; error shows ErrorDisplay.
  PAGE UPDATES — src/app/page.tsx:
    handleGenerateScript POSTs to /api/generate-script.
    Handles 429/500/422 error codes distinctly.
    setGeneratedScript + advances to step 3 on success.
    Step 2 renders <QAStep> with all props wired.
    Step 3 shows preview: 200-char excerpt, wordCount,
    estimatedDuration, withinTolerance badge.
    qaCompletenessScore = hasMinimumInfo ? 70 : 35 (approximation).
  VERIFIED FLOW TEST 3 RESULTS (60s breaking news):
    spokenWordCount=119 ✅ (target 113–125)
    effectiveDurationSeconds=59.5 ✅ (target 57–63)
    accuracyPercentage=99.2 ✅ (>90%)
    withinTolerance=true ✅
    Zero brackets/production cues ✅
    ttsMetadata in JS bundle ✅
    npm run build zero errors ✅
    npx tsc --noEmit zero errors ✅
- Prompt 9: Script display screen (Step 3) built. Full script
  rendered in paragraphs with monospace font and generous spacing.
  Timing metadata (4 stat boxes) displayed. Copy to clipboard with
  Sonner toast + "Copied ✓" button state. TXT, DOCX, PDF export all
  working via /api/export-script route (docx package + jsPDF dynamic
  import for Node.js safety). Regenerate panel with 4 preference
  dropdowns + overlay on old script during regeneration.
  Start Over resets full flow. ScriptStep exported from barrel.
  20/20 criteria verified. npm run build zero errors.
- Pre-Prompt-10 fixes (complete — superseded by critical length fix below):
  audienceScope replaces targetNetwork everywhere. AUDIENCE_SCOPE constant +
  AudienceScope type in constants.ts. input-step.tsx toggle buttons.
  Bilingual instruction upgraded with NDTV/Aaj Tak example template.
  See git history for full detail.
- Critical script length fix (code-side word count enforcement):
  PROBLEM: model miscounts its own words — claims 150, writes 90.
  Prompt instructions alone cannot fix this. Fix is entirely in code.

  constants.ts:
    SCRIPT_DURATIONS updated with minWords/maxWords/description fields.
    DURATION_WORD_TARGETS added — single source of truth for word targets.
    Targets: 30s=68–82, 60s=140–162, 90s=210–240, 120s=280–320, 180s=420–480.

  script-generator.ts — full rewrite:
    Imports DURATION_WORD_TARGETS from constants.
    buildStoryBriefing → renamed buildUserPrompt: simpler, word-count focused.
      Uses JSON.stringify(masterPrompt.storyData) for story data.
      States wordTarget.min–max and wordTarget.target explicitly in prompt.
      "Write the full N words" stated as broadcast failure consequence.
    WORD COUNT section in system prompt completely rewritten:
      Direct word counts per duration (140–160 for 60s, etc.).
      4-step self-check process. Explicit expansion instructions.
      "A 60-second script with 90 words is a CRITICAL FAILURE" warning.
    countWords() replaces countSpokenWords() — authoritative word measurement.
    recalculateMetadata() — overwrites ALL model self-reported timing data
      with values derived from actual countWords() output. Called after
      every generation and after retry.
    retryWithGroq() — on short script: builds expansion prompt citing exact
      deficit, asks model to add (deficit + 20) words, picks longer result.
    runScriptGenerator() restructured:
      1. callGroq → measure actualWordCount
      2. if below min → build retryPrompt → retryWithGroq → pick best
      3. recalculateMetadata → buildGeneratedScript
      OpenRouter fallback: same flow without retry.
    Metadata in GeneratedScript now always reflects reality, not model claims.

  VERIFIED (60s bilingual breaking news, audienceScope="national"):
    spokenWordCount=149 ✅ (target range 140–162)
    effectiveDurationSeconds=59.6 ✅
    withinTolerance=true ✅
    accuracyPercentage=99.3% ✅
    Bilingual Hindi phrases present in output ✅
    npm run build zero errors ✅
    npx tsc --noEmit zero errors ✅

- Prompt 10: Production hardening (FINAL PROMPT — all 10 complete).
  ERROR BOUNDARY — src/components/newsforge/error-boundary.tsx (new):
    React class component (required — function components cannot be error boundaries).
    getDerivedStateFromError captures any unhandled render error.
    componentDidCatch logs to console with [NewsForge] prefix.
    Recovery UI: red icon, error message, "Try again" button calls handleReset.
    Exported from barrel (index.ts). Wraps {children} in layout.tsx <main>.
  TIMEOUT + DOUBLE-SUBMIT PREVENTION — src/app/page.tsx:
    Both handleGenerateScript and handleRegenerate:
      if (isGenerating) return; guard at top — prevents double-submit.
      AbortController + setTimeout(55000) wraps each fetch call.
      signal: controller.signal passed to fetch.
      finally { clearTimeout(timeoutId) } cleans up every path.
      AbortError caught by name: "This is taking longer than expected."
      All other errors: "Connection lost." message.
  STAGE-AWARE LOADER — src/components/newsforge/generating-loader.tsx:
    STAGE_TIMING map: extracting/assembling → "5–10 seconds",
    generating → "15–45 seconds". Replaces hardcoded "8–15 seconds".
  WORD COUNT DISPLAY — src/components/newsforge/input-step.tsx:
    wordCount derived from rawText.trim().split(/\s+/).length.
    Shown inline before char count: "N words · M / 10,000".
    Hidden when textarea is empty.
    Submit button disabled condition tightened to rawText.trim().length < 10
    (was charCount === 0 — now correctly blocks <10-char submissions).
  RESPONSIVE SCRIPT PADDING — src/components/newsforge/script-step.tsx:
    Script container: inline padding: "32px" replaced with
    className="rounded-lg overflow-x-auto p-4 sm:p-8".
    overflow-x-auto prevents horizontal scroll bleed on narrow screens.
  HEALTH ENDPOINT — src/app/api/health/route.ts:
    Added pipeline object: layer1Model, layer2Model,
    wordEnforcement, targetAccuracy fields.
  BUILD VERIFIED: npm run build zero errors ✅
  TypeScript: Compiled successfully ✅
  All 10 prompts complete. NewsForge is production-ready.

## Design System
- CSS variables defined in globals.css under :root
- Tailwind extended with nf-* tokens via @theme inline (Tailwind v4)
- All custom components in src/components/newsforge/
- Import from @/components/newsforge barrel only
- Dark first: bg is #0a0a0a (--nf-bg), accent is #dc2626 (--nf-accent)
- Script content uses font-mono (Geist Mono)
- @keyframes: nf-pulse-dot (Breaking News dot), nf-bar-slide (loader bar)
- Interactive components ("use client"): GeneratingLoader, QAQuestionCard,
  ExportBar, ErrorDisplay, InputStep
- Server components (no "use client"): NewsForgeHeader, StepIndicator,
  NewsForgeCard, CategoryBadge, ScriptSegmentCard, ScriptMetaBar,
  QAProgressBar, NewsForgeFooter

## Known Issues / Watch Out For
- Folder path contains spaces: "My Work" — always quote
  the path in shell commands.
- Windows execution policy required:
  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
- Next.js version is 16.2.2 (newer than expected —
  Turbopack is default, works fine, do not disable).
- Zod version is 4.x — z.enum() accepts plain arrays directly.
  Spread readonly const arrays before passing to z.enum().
- Use `next start` (not `next dev`) on this machine.
  `next dev` crashes with heap out-of-memory (JavaScript heap
  exceeded). Always run `npm run build` first, then `npx next
  start --port 3000`.
- ScriptPreferences has NO language field. Language lives on
  RawUserInput subtypes (TextInput, IdeaInput, etc.). When
  reading language inside script-generator.ts use
  submission.input.language, not submission.preferences.language.
- QAStep uses direct sibling imports (./newsforge-card, etc.)
  instead of the @/components/newsforge barrel to avoid circular
  dependency errors at build time.
- em dash (U+2014) appears as ?? in Windows PowerShell console
  (CP850 encoding artifact). The character is correctly present
  in script output — model-reported emDashCount confirms this.
  Do not treat the display artifact as a bug.

## Script Quality Standard
Every generated script must be approvable by a senior editor
at BBC World Service without revision. This is non-negotiable.
