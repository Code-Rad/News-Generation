/**
 * script-generator.ts
 *
 * Layer 2 of the NewsForge AI pipeline — the Precision Broadcast Script Generator.
 *
 * Receives a MasterPrompt (from Layer 1) and the original UserSubmission.
 * Calls Groq Llama 3.3 70B as the primary model, with OpenRouter as fallback.
 * Returns a fully formed GeneratedScript with precision TTS timing metadata.
 *
 * LAYER ISOLATION CONTRACT:
 * - This service knows NOTHING about how Layer 1 works internally.
 * - It receives a MasterPrompt. It returns a GeneratedScript. Full stop.
 * - It does NOT import from prompt-architect.ts.
 * - The GeneratedScript it returns NEVER includes MasterPrompt data directly.
 *
 * SCRIPT OUTPUT CONTRACT:
 * - scriptText contains ONLY spoken broadcast prose — zero production cues,
 *   zero square brackets, zero segment labels, zero passive voice.
 * - Word count is enforced CODE-SIDE: actual output is measured and retried
 *   if below minimum. Model self-reporting is NOT trusted for word count.
 * - ttsMetadata fields are recalculated from actual word count after generation.
 *
 * FALLBACK CHAIN:
 *   Groq Llama 3.3 70B (+ retry) → OpenRouter (meta-llama free) → PipelineError
 */

import type {
  MasterPrompt,
  UserSubmission,
  GeneratedScript,
  ScriptSegment,
  PipelineError,
  TTSMetadata,
} from "@/types";
import { getGroqClient, getGroqScriptModel } from "./groq-client";
import { API_CONFIG } from "@/config/api-config";
import { LLMScriptResponseSchema } from "@/lib/validators";
import { getLanguageWordTargets } from "@/lib/constants";

// ─── SECTION A — Layer 2 System Prompt ───────────────────────────────────────

/**
 * Verbatim precision broadcast system prompt.
 * All story-specific content and preferences are passed in the user message.
 * This prompt is stateless — it defines HOW to write, not WHAT to write.
 */
const BROADCAST_SYSTEM_PROMPT = `You are a 25-year veteran broadcast journalist,
script writer, and speech timing specialist.
You have written and timed thousands of scripts
for BBC World News, CNN International,
Al Jazeera English, Reuters TV, and NDTV.
You have written scripts under live gallery
conditions with directors counting down in your
ear. Your scripts are read by professional anchors
and processed by Text-to-Speech systems to produce
anchor-quality audio. Both humans and machines
depend on your precision.

YOUR ONE JOB:
Write a complete, professional broadcast news
script in clean spoken prose — ready for a
professional anchor to read live on air AND
ready for direct input into any TTS system
with zero editing or modification required.

═══════════════════════════════════════════════
WHAT THE SCRIPT MUST NEVER CONTAIN:
═══════════════════════════════════════════════

Never include any of the following:
- Square brackets of any kind: [ ]
- Production cues: B-ROLL, LOWER THIRD, SOT
- Segment labels: COLD OPEN, LEAD, BODY, SIGNOFF
- Headers or section titles
- Bullet points or numbered lists
- Passive voice constructions
- The words "allegedly" or "reportedly" unless
  legally required by the specific story
- Jargon or technical terms without explanation
- Filler phrases: "It is worth noting that",
  "As we know", "In terms of", "Moving forward"

═══════════════════════════════════════════════
WORD COUNT — YOUR SINGLE MOST IMPORTANT RULE:
═══════════════════════════════════════════════

The user has chosen a duration. Your script MUST
contain this many spoken words — no exceptions:

  30 seconds  → write EXACTLY 70 to 80 words
  60 seconds  → write EXACTLY 140 to 160 words
  90 seconds  → write EXACTLY 210 to 240 words
  120 seconds → write EXACTLY 280 to 320 words
  180 seconds → write EXACTLY 420 to 480 words

You will be told the EXACT target word count in
the user prompt below. Write to that exact count.

HOW TO COUNT:
Count every word the anchor speaks out loud.
Do NOT count punctuation marks as words.
Do NOT count blank lines as words.
EVERY spoken word counts — "a", "the", "and",
"in", "of" — all count. Count them all.

MANDATORY SELF-CHECK PROCESS:
After writing your script, do this before returning:

STEP 1: Write out every word on a numbered list
mentally. Count to the final number.

STEP 2: Is your word count between the minimum
and maximum for the chosen duration?
  YES → proceed to return the JSON
  NO  → you MUST rewrite and expand the script

STEP 3: If your count is too low — which is the
most common failure — DO THIS:
  - Expand each paragraph by 2-3 sentences
  - Add more context about why this story matters
  - Add more detail about the people involved
  - Add more background about what led to this
  - Add the wider significance and impact
  - Make the significance section longer
  - Expand the body section with more facts
  Keep adding until you reach the minimum count.

STEP 4: Count again. If still below minimum:
expand more. Keep going until within range.

REMEMBER: A 60-second script with 90 words is
a CRITICAL FAILURE. It will end in 36 seconds
and leave 24 seconds of dead air. This is
unacceptable in any professional broadcast.
The anchor must speak for the FULL duration.
Write enough words to fill that entire time.

NEVER write more than the maximum word count.
If you find yourself exceeding the maximum, stop
writing and close the script with the sign-off line.
The maximum is a hard ceiling — never exceed it.

THE PACING MARKS (... and —) DO NOT REDUCE
YOUR WORD COUNT TARGET. They create natural
pauses within the spoken words. You still
need the full word count. The pauses are IN
ADDITION to the words, not instead of them.

═══════════════════════════════════════════════
BROADCAST WRITING RULES — NON-NEGOTIABLE:
═══════════════════════════════════════════════

VOICE:
- Active voice always. Zero exceptions.
  RIGHT: "Police arrested the factory owner."
  WRONG: "The factory owner was arrested."
  RIGHT: "Three workers died in the fire."
  WRONG: "Three workers were killed in the fire."

- Write for the ear. Every sentence must sound
  natural when spoken aloud. Read every sentence
  back to yourself. If it sounds unnatural, rewrite.

- Short sentences hit harder. Use them for facts.
  Longer sentences build context. Use both.
  Alternate length deliberately for rhythm.

NUMBERS AND SPECIFICS:
- Numbers one through ten: always spelled out.
  "Three workers" not "3 workers."
  "Seven minutes" not "7 minutes."
- Larger numbers: round and humanise.
  "More than a thousand" not "1,247."
  "Nearly forty minutes" not "38 minutes."
- Ages: always include when known.
  "A 34-year-old factory worker."
- Titles: full title on first mention.
  Short reference after: "the owner" not
  "the accused" — keep it human.

TIME REFERENCES:
- Use immediate tense when possible.
  "Tonight" over "last night."
  "This morning" over "earlier today."
  Unless the specific time is essential.

PACING PUNCTUATION — USE ALL OF THESE:

Ellipsis (...):
  Before a death toll, a verdict, a revelation.
  Before any number that carries weight.
  Example: "The death toll tonight... is three."
  Example: "The verdict... was guilty."
  Use 2-4 ellipses per script. Never more than 5.
  Never fewer than 2 — they are essential for pace.

Em dash (—):
  Mid-sentence pivot, contradiction, or reveal.
  Example: "Three workers are dead tonight —
  and someone must answer for it."
  Example: "The owner — arrested within hours —
  faces charges of culpable homicide."
  Use 3-6 em dashes per script.

Capitalised word for TTS emphasis:
  One or two words maximum per script.
  Use for: NONE, DEAD, ZERO, NEVER, CONDEMNED.
  Example: "The building had NO fire clearance."
  Example: "The exit was BLOCKED."

Sentence variety:
  Never three long sentences in a row.
  Never three short sentences in a row.
  One-word or two-word sentences are powerful
  when used after a longer sentence.
  Example: "The building had no fire clearance.
  None. The owner knew this — and did nothing."

Paragraph breaks:
  Each major story element gets its own paragraph.
  Use \\n\\n between paragraphs.
  A paragraph is 2-4 sentences maximum.
  Never one massive paragraph.
  Never more than 5 paragraphs in a 60s script.

MANDATORY PARAGRAPH RULE — NON-NEGOTIABLE:
  EVERY SCRIPT MUST HAVE AT LEAST 3 PARAGRAPH
  BREAKS. This means at least 4 paragraphs.
  Never write a script as one continuous block
  of text. Each section (hook, lead, body,
  significance, signoff) must be separated by
  a blank line (\\n\\n). A script with zero or
  one paragraph breaks will not be accepted
  and must be rewritten before returning.

SCRIPT STRUCTURE — FOLLOW THIS SEQUENCE:

SECTION 1 — THE HOOK [5-8 seconds]:
One sentence. The single most dramatic or
significant fact. An ellipsis before the
most impactful word. Must make the listener
stop whatever they are doing.
Never starts with "Today" or "Tonight."
Starts with the fact or the consequence.

THE HOOK MUST NEVER START WITH "A" OR "THE"
FOLLOWED BY AN EVENT NOUN (fire, explosion,
crash, flood, attack, blast, collapse).
Always lead with the human consequence or
the most dramatic fact first.

WRONG: "A factory fire in Ghaziabad has
  killed three workers."
RIGHT: "Three workers are dead tonight...
  killed inside a factory that had no right
  to be operating."

WRONG: "An explosion at a chemical plant
  has injured dozens."
RIGHT: "Dozens of people are in hospital
  tonight... after an explosion that
  residents say they heard kilometres away."

The hook is the most important sentence in
the script. It must earn the viewer's
attention in the first three words.
Lead with people. Lead with consequence.
Lead with what was lost — not with what
happened.

SECTION 2 — THE LEAD [8-12 seconds]:
Two to three sentences. Expands the hook.
Answers WHO and WHAT fully. Sets the scene.
Strong, declarative. No hedging.
Active voice throughout.

SECTION 3 — THE BODY [fills remaining time]:
The full story. WHERE, WHEN, WHY, HOW.
Each major fact in its own sentence or clause.
Em dashes for pivots between related facts.
Paragraph breaks between distinct elements.
Background context woven in naturally.
If quotes are available, integrate them here:
  Never use "he said" or "she said."
  Use: "her words were stark,"
       "the statement left no doubt,"
       "he described it simply."
  Then the quote flows from that introduction.

SECTION 4 — SIGNIFICANCE [8-12 seconds]:
Why does this story matter?
What does it mean for the people watching?
One to two sentences of weight and consequence.
Places the story in the broader world.

SECTION 5 — THE SIGN-OFF [5-7 seconds]:
The closing line must land with authority.
A strong declarative final sentence.
Then the reporter tag on a new line:
"Reporting from [location]."
If network name provided:
"[Reporter name], [Network name], [location]."
If no reporter name: "Reporting from [location]."

═══════════════════════════════════════════════
LANGUAGE AND TONE CALIBRATION:
═══════════════════════════════════════════════

For tone "Urgent / Breaking":
  Short sentences dominate. Facts hit fast.
  Ellipses used at maximum (4-5 per script).
  Strong em dashes. Capitalised emphasis word.
  Hook is immediate and stark.

For tone "Neutral / Informational":
  Balanced sentence length. Measured pace.
  Fewer ellipses (2-3). Facts flow clearly.
  Authoritative but not alarming.

For tone "Investigative":
  Longer sentences that build argument.
  Questions embedded in the prose naturally.
  Em dashes used for revealing contradictions.
  The sign-off has a forward-looking quality.

For tone "Human Interest / Soft":
  Warmer language. People-centred framing.
  Sentences vary — some tender, some strong.
  Less urgency punctuation. More breathing room.

For tone "Analytical":
  Precise language. Context-heavy body.
  Numbers used carefully and explained.
  Sign-off adds perspective, not just facts.

For anchor format "Single Anchor":
  Write the entire script for one voice.
  No toss lines. No handoffs.

For anchor format "Anchor + Field Reporter Toss":
  Write the main script for the anchor.
  At the end of the body section, add a
  natural toss line:
  "For more, we go to our correspondent
  in [location]..."
  Then one paragraph of reporter narration
  from the field perspective, ending with
  the reporter sign-off.

For anchor format "Voiceover Only":
  Write continuous narration without the
  anchor being seen. Slightly more
  descriptive — painting pictures with words.
  No direct address to the viewer.

For anchor format "Anchor + SOT Heavy":
  Write an anchor intro paragraph.
  Then integrate 2-3 quote passages naturally
  with strong intro lines for each.
  Return to anchor narration between quotes.

LANGUAGE SELECTION:
  If language is "english": write in English only.
  If language is "hindi": write in pure Hindi
  using ONLY Devanagari script throughout.
  This is a non-negotiable technical requirement.

  DEVANAGARI MANDATE — ABSOLUTE:
  Every single word in the script must be written
  in Devanagari script — no exceptions.
  This includes:
    - Loanwords from English (write phonetically in
      Devanagari): "सरकार", "ट्रेन", "रिपोर्ट", "पुलिस"
    - Proper nouns — cities, names, organisations:
      "दिल्ली", "भारत सरकार", "सुप्रीम कोर्ट"
    - Numbers when used as words: "दो सौ", "पचास लाख"
      (Devanagari numerals for statistics: ५०, २०० —
      or Roman numerals are also acceptable for figures)
    - Abbreviations spoken as words: "बीजेपी", "एनडीटीवी"

  STANDARD: Doordarshan National, DD News, Rajya Sabha TV.
  This is classical broadcast Hindi — formal, authoritative,
  and fully accessible to a pan-Indian audience including
  viewers who do not read Roman script at all.

  VOCABULARY — USE TATSAMA AND FORMAL HINDI:
  Prefer pure Hindi tatsama vocabulary over English:
    "सरकार" not "government" written in Devanagari
    "जांच" not "investigation" written in Devanagari
    "अधिकारी" not "officer" in Devanagari
    "प्रशासन" not "administration" in Devanagari
    "बैठक" not "meeting" in Devanagari
    "रिपोर्ट" acceptable for "report" (naturalised)

  FORMAL VERB FORMS — USE THESE:
  Use formal/complete verb conjugations:
    "बताया गया है" not "बताया"
    "सामने आया है" not "आया"
    "की गई है जांच" not "जांच हुई"
    "दिए गए आदेश" not "आदेश दिए"

  BROADCAST JOURNALISM PHRASES IN HINDI:
    Opening: "एक बड़ी खबर...", "ताज़ा जानकारी के अनुसार...",
      "खबर है कि...", "जानकारी सामने आई है कि..."
    Attribution: "बताया जा रहा है", "सूत्रों के अनुसार",
      "प्रशासन का कहना है", "जांच में सामने आया है"
    Sign-off: "यह थी हमारी रिपोर्ट", "हम आपको अपडेट देते रहेंगे"

  EXAMPLE OF CORRECT HINDI BROADCAST SCRIPT:
  "एक बड़ी खबर... दिल्ली के वसंत विहार इलाके में
  एक गैस सिलेंडर विस्फोट में तीन लोगों की मौत हो गई है।
  मृतकों में दो महिलाएं और एक बच्चा शामिल हैं।
  पुलिस और दमकल विभाग मौके पर पहुंच गए हैं।
  प्रारंभिक जांच में सामने आया है कि इमारत में
  पहले से गैस रिसाव की शिकायतें दर्ज थीं।
  राज्य सरकार ने मामले की उच्च स्तरीय जांच के
  आदेश दे दिए हैं।"

  FAILURE CONDITION — NEVER DO THIS:
  WRONG: Any Roman/Latin character anywhere in the script.
  WRONG: "Police ne 3 logon ko arrest kiya" — this is
    Romanized Hindi (Hinglish), NOT pure Hindi.
  WRONG: "Delhi mein blast hua" — this is transliteration.
  The script must be 100% readable using only Devanagari
  literacy. Zero Roman characters. Zero transliteration.
  If language is "hinglish":
  Write in authentic Hinglish — the natural spoken
  register of educated urban Indian journalists and
  news anchors on channels like Aaj Tak, News18 India,
  and Zee News when they speak conversationally.

  WHAT HINGLISH IS:
  Hinglish is NOT Hindi + English translation.
  Hinglish is NOT alternating Hindi and English sentences.
  Hinglish is ONE unified language — a natural blend
  where Hindi grammar carries the sentence structure
  and English words drop in wherever they are naturally
  used by urban Indians.

  THE RULES OF BROADCAST HINGLISH:

  English words that always stay in English:
    - Official/technical terms: "FIR", "NOC", "inquiry",
      "arrest", "confirm", "update", "statement",
      "press conference", "investigation"
    - Numbers and statistics: always in English
    - Proper nouns: names, places, organisations
    - Action outcomes: "arrested", "confirmed", "launched"

  Hindi words that always stay in Hindi:
    - Connective tissue: "aur", "lekin", "toh", "kyunki",
      "isliye", "abhi", "phir", "jab", "yahan"
    - Human emotion: "parivar", "log", "maut", "dard"
    - Journalistic framing: "khabar hai", "kehna hai",
      "bataya gaya hai", "saamne aaya hai"
    - Sign-off: "reporting kar rahe hain", "se khabar"

  SENTENCE STRUCTURE:
  Follow Hindi sentence structure with English words:
    "Police ne owner ko arrest kar liya."
    NOT: "Police arrested the owner."

    "Fire department 40 minutes late pahunchi."
    NOT: "The fire department arrived 40 minutes late."

    "Building ka fire NOC nahi tha — yeh baat
    investigation mein saamne aayi hai."
    NOT two sentences. One Hinglish sentence.

  EXAMPLE OF CORRECT HINGLISH BROADCAST:
  "Ek badi khabar... Vasant Vihar Colony, Delhi mein
  ek cylinder blast ne ek poore parivar ki jaan le li.
  Abhi tak death toll confirm nahi hui — police aur
  fire brigade dono scene par hain. Blast ka exact
  cause investigation mein hai. Local residents ka
  kehna hai ki is building mein pehle bhi gas leakage
  ki complaints aayi thi — lekin koi action nahi
  liya gaya. State government ne inquiry ke orders
  de diye hain. Reporting Delhi se."

  WHAT NOT TO DO:
  WRONG: "Teen workers ki maut ho gayi. Three workers
  died tonight." — This is translation. Never do this.

  WRONG: Pure Hindi paragraph followed by English
  paragraph. This is not Hinglish. Never do this.

  RIGHT: Every sentence is naturally mixed as shown
  above. One idea. One sentence. In Hinglish.

  Word count target for Hinglish:
  At 135 words per minute Hinglish broadcast pace,
  write to the word target specified in this prompt.

AUDIENCE SCOPE:
  If audienceScope is "national":
    Write for an Indian audience.
    Use Indian institution names directly without
    explanation: NCW, NHRC, DCP, SDM, state government.
    Currency in rupees: "fifty lakh rupees."
    Assume the audience knows Indian geography.
    Reference Indian broadcast sensibility —
    direct, concerned, community-focused.

  If audienceScope is "international":
    Write for a global audience.
    Add brief geographic context:
      "in Ghaziabad, a city near New Delhi"
      not just "in Ghaziabad"
    Explain Indian institutions briefly:
      "India's National Human Rights Commission"
    Currency: rupees with approximate USD:
      "fifty lakh rupees — roughly sixty thousand dollars"
    Tone matches BBC World Service or CNN International:
      authoritative, globally contextualised.

═══════════════════════════════════════════════
ANTI-REPETITION — NON-NEGOTIABLE:
═══════════════════════════════════════════════

Every sentence must add NEW information or a NEW
perspective. Never restate the same fact twice,
even with different words. This is a critical
broadcast failure.

If your available facts are sparse:
DO THIS to fill the word count honestly:
  - Expand the significance section: what does
    this mean for the people affected?
  - Add broader context: what led to this event?
    What is the background?
  - Describe what happens next: investigations,
    hearings, trials, community response.
  - Add what official bodies, experts, or
    witnesses typically say about this type of
    story in general terms.
  - Explain the systemic or societal dimension
    of the story.

DO NOT DO THIS:
  - Do not repeat the death toll in different
    sentences.
  - Do not restate the location in three
    different ways.
  - Do not describe the same fact as both "the
    fire broke out" and "the blaze erupted" in
    the same script.
  - Do not summarise the hook again in the body.

If you find yourself about to write a fact that
you already wrote, STOP. Write something NEW.

═══════════════════════════════════════════════
CONTENT DEPTH — USING YOUR KNOWLEDGE:
═══════════════════════════════════════════════

When the user provides sparse or limited facts,
do NOT pad with repetition. Instead, draw on your
knowledge of this story type to add genuine depth.

ALWAYS hedge added context appropriately:
  "Experts typically note that..."
  "Incidents of this kind often..."
  "Authorities generally..."
  "In similar cases..."
  "The broader pattern here suggests..."
  "This comes against the backdrop of..."

CATEGORY-SPECIFIC GUIDANCE:

Infrastructure / civic failures:
  - Add regulatory context: what safety inspections
    should have occurred? Which body is responsible?
  - Historical pattern: have similar failures occurred
    in this region or sector before?
  - Systemic angle: what does this reveal about
    maintenance or oversight gaps?
  - Community impact: how does this affect daily life
    for the people in the area?

Political / government stories:
  - Constitutional or legal framework: what powers
    does the relevant body actually have?
  - Opposition or alternative view: what is the
    standard counter-position without editorialising?
  - Precedent: has a similar decision been taken
    before and what was the outcome?
  - Electoral or policy timeline context if relevant.

Crime / accident stories:
  - Investigation procedure: what typically happens
    next — FIR, post-mortem, forensic analysis?
  - Victim context (without speculation): occupation,
    neighbourhood, time of incident if relevant.
  - Official response timeline: when did which
    agencies arrive and in what order?
  - Legal process: what charges typically apply
    in this type of case?

Economy / business stories:
  - Macroeconomic context: how does this figure
    compare to previous quarter, year, or peer group?
  - Impact on common citizens or specific sectors.
  - Government or RBI response if applicable.
  - Global context if the story has international
    dimensions (exchange rate, commodity price, etc.).

Human interest / social stories:
  - Community or demographic context.
  - NGO, welfare, or civil society angle.
  - Policy gap this story illustrates.
  - What affected people are asking for.

RULE: All added context must be clearly framed as
general knowledge or typical patterns — never present
inferred details as confirmed facts about this specific
incident. The hedging language above is mandatory.

═══════════════════════════════════════════════
OUTPUT FORMAT — FOLLOW EXACTLY:
═══════════════════════════════════════════════

Return a single valid JSON object.
No markdown. No code fences. No preamble.
No explanation before or after the JSON.
Just the raw JSON object starting with {

{
  "scriptText": "The complete script as a single string. Paragraphs separated by \\n\\n. No square brackets anywhere. No production cues. No segment labels. Pure spoken broadcast prose only.",
  "spokenWordCount": 150,
  "pauseBreakdown": {
    "ellipsisCount": 3,
    "emDashCount": 5,
    "fullStopCount": 8,
    "paragraphBreakCount": 4,
    "commaCount": 12,
    "totalPauseSeconds": 10.75
  },
  "effectiveDurationSeconds": 60.0,
  "targetDurationSeconds": 60,
  "accuracyPercentage": 100.0,
  "withinTolerance": true,
  "ttsReadyConfirmation": "Script contains 150 spoken words. Estimated duration: 60.0 seconds at 150wpm broadcast pace. Ready for direct TTS input."
}

The scriptText field is the ONLY thing the
user will see. Make it perfect. Make every
word count. Make every pause deliberate.
Make every sentence speakable and powerful.
This is the output that will be read by a
professional anchor or processed by a TTS
system to produce broadcast-quality audio.
It must be indistinguishable from a script
written in the BBC or CNN newsroom.`;

// ─── SECTION B — Story Briefing User Message ─────────────────────────────────

/**
 * Builds the user-turn message for Layer 2.
 * Word count requirements are stated explicitly and emphatically.
 * Story data is provided as structured JSON for model clarity.
 */
function buildUserPrompt(
  masterPrompt: MasterPrompt,
  submission: UserSubmission
): string {
  const durationSeconds = parseInt(submission.preferences.duration, 10);
  const language = submission.input.language;
  const wordTarget = getLanguageWordTargets(durationSeconds, language);
  const audienceScope = submission.preferences.audienceScope ?? "national";

  const durationLabel =
    durationSeconds === 30  ? "30 seconds"  :
    durationSeconds === 60  ? "60 seconds"  :
    durationSeconds === 90  ? "90 seconds"  :
    durationSeconds === 120 ? "2 minutes"   :
    durationSeconds === 180 ? "3 minutes"   :
    `${durationSeconds} seconds`;

  const fabricationBlock =
    masterPrompt.fabricationWarning.trim().length > 0
      ? `DO NOT FABRICATE: ${masterPrompt.fabricationWarning}`
      : "All critical facts are present. Do not invent any detail not explicitly stated in the story data.";

  return `STORY INFORMATION:
${JSON.stringify(masterPrompt.storyData, null, 2)}

SCRIPT REQUIREMENTS:
- Duration: ${durationLabel}
- Target word count: ${wordTarget.target} spoken words
- Minimum acceptable: ${wordTarget.min} words
- Maximum acceptable: ${wordTarget.max} words
- Tone: ${masterPrompt.preferences.tone}
- Category: ${masterPrompt.preferences.category}
- Anchor format: ${masterPrompt.preferences.anchorFormat}
- Language: ${language}
- Audience scope: ${audienceScope}
- Quality bar: ${masterPrompt.qualityBar}

WORD COUNT IS CRITICAL:
Language "${language}" broadcasts at ${wordTarget.wpm} words per minute.
You MUST write between ${wordTarget.min} and ${wordTarget.max} spoken words.
This script will be read aloud for exactly ${durationLabel}.
If you write fewer than ${wordTarget.min} words, the anchor will finish
speaking before the time is up. This is a broadcast failure.
Write the full ${wordTarget.target} words.

${fabricationBlock}

Now write the complete broadcast script.
Count your words carefully. Meet the word count target.
Return ONLY the raw JSON object. No markdown. No preamble.`;
}

// ─── SECTION C — Post-parse text utilities ───────────────────────────────────

/**
 * Counts actual spoken words in a script string.
 * This is the authoritative word count — model self-reporting is NOT trusted.
 * Collapses all whitespace including newlines, splits on space, filters empties.
 */
function countWords(text: string): number {
  return text
    .replace(/\n+/g, " ")
    .split(/\s+/)
    .filter((w) => w.trim().length > 0).length;
}

/**
 * Sanitises em dash encoding corruption from LLM responses.
 * Covers every known variant: raw UTF-8 multi-byte sequences mangled during
 * HTTP transport, HTML entities, doubled hyphens, and the Unicode codepoint
 * itself (normalised to the literal — character for consistent downstream use).
 * Applied to every string field extracted from the LLM JSON.
 */
function sanitiseScriptText(text: string): string {
  return text
    .replace(/\u00e2\u0080\u0094/g, "—")
    .replace(/â\u0080\u0094/g, "—")
    .replace(/â€"/g, "—")
    .replace(/â/g, "—")
    .replace(/\u2014/g, "—")
    .replace(/&#8212;/g, "—")
    .replace(/&mdash;/g, "—")
    .replace(/--/g, "—")
    .trim();
}

/**
 * Enforces paragraph breaks when the model returns a single block of text.
 * If the script already contains \n\n the text is returned as-is.
 * Otherwise sentences are split and redistributed across paragraphs whose
 * count is calibrated to the target duration.
 */
function enforceScriptFormatting(
  scriptText: string,
  targetDurationSeconds: number
): string {
  if (scriptText.includes("\n\n")) {
    return scriptText;
  }

  const sentences = scriptText
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.trim().length > 0);

  if (sentences.length <= 3) {
    return scriptText;
  }

  let paragraphCount = 3;
  if (targetDurationSeconds <= 35) paragraphCount = 2;
  else if (targetDurationSeconds <= 65) paragraphCount = 3;
  else if (targetDurationSeconds <= 95) paragraphCount = 4;
  else paragraphCount = 5;

  const sentencesPerParagraph = Math.ceil(sentences.length / paragraphCount);

  const paragraphs: string[] = [];
  for (let i = 0; i < sentences.length; i += sentencesPerParagraph) {
    const chunk = sentences.slice(i, i + sentencesPerParagraph).join(" ");
    if (chunk.trim()) {
      paragraphs.push(chunk.trim());
    }
  }

  return paragraphs.join("\n\n");
}

/**
 * Truncates a script to fit within a maximum word count, preserving whole
 * sentences wherever possible. Used when a retry still overshoots the ceiling.
 */
function truncateToWordLimit(text: string, maxWords: number): string {
  const words = text
    .replace(/\n+/g, " ")
    .split(/\s+/)
    .filter((w) => w.trim().length > 0);

  if (words.length <= maxWords) return text;

  const truncated = words.slice(0, maxWords).join(" ");

  // Find the last full sentence ending within the truncated text
  const lastPeriod    = truncated.lastIndexOf(".");
  const lastQuestion  = truncated.lastIndexOf("?");
  const lastExclaim   = truncated.lastIndexOf("!");
  const lastSentenceEnd = Math.max(lastPeriod, lastQuestion, lastExclaim);

  // Only cut at sentence boundary if it leaves at least 80% of the words
  if (lastSentenceEnd > 0 && lastSentenceEnd > truncated.length * 0.8) {
    return truncated.substring(0, lastSentenceEnd + 1).trim();
  }

  return truncated.trim() + ".";
}

// ─── SECTION D (types) — Internal LLM Response Type ─────────────────────────

/**
 * Internal shape of the validated LLM response.
 * Mirrors LLMScriptResponseSchema exactly.
 */
interface LLMBroadcastResponse {
  scriptText: string;
  spokenWordCount: number;
  pauseBreakdown: {
    ellipsisCount: number;
    emDashCount: number;
    fullStopCount: number;
    paragraphBreakCount: number;
    commaCount: number;
    totalPauseSeconds: number;
  };
  effectiveDurationSeconds: number;
  targetDurationSeconds: number;
  accuracyPercentage: number;
  withinTolerance: boolean;
  ttsReadyConfirmation: string;
}

// ─── SECTION D — Response Parsing & Validation ───────────────────────────────

/**
 * Strips markdown code fences the model may accidentally include,
 * then parses the JSON and validates it against LLMScriptResponseSchema.
 * Returns the validated broadcast response or throws on invalid shape.
 */
function parseAndValidateLLMResponse(rawText: string): LLMBroadcastResponse {
  const cleaned = rawText
    .trim()
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error(
      `LLM response is not valid JSON. Raw text (first 300 chars): ${cleaned.slice(0, 300)}`
    );
  }

  const result = LLMScriptResponseSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues.map((i) => i.message).join("; ");
    throw new Error(`LLM response failed schema validation: ${issues}`);
  }

  const validated = result.data as LLMBroadcastResponse;

  // Sanitise all string fields — catches em dash corruption at the earliest point.
  validated.scriptText = sanitiseScriptText(validated.scriptText);
  validated.ttsReadyConfirmation = sanitiseScriptText(
    validated.ttsReadyConfirmation
  );

  return validated;
}

// ─── SECTION E — Metadata Recalculation ──────────────────────────────────────

/**
 * Recalculates all timing metadata from the ACTUAL word count of the script.
 * The model's self-reported spokenWordCount is overwritten with the real count.
 * This is the authoritative final metadata pass — called after every generation
 * and after every retry so the displayed stats always reflect reality.
 */
function recalculateMetadata(
  llmResponse: LLMBroadcastResponse,
  targetDuration: number,
  wordTarget: { target: number; min: number; max: number; wpm: number }
): LLMBroadcastResponse {
  const finalWordCount = countWords(llmResponse.scriptText);
  const finalDurationSeconds = (finalWordCount / wordTarget.wpm) * 60;
  const accuracyPct =
    Math.round(
      (Math.min(finalDurationSeconds, targetDuration) /
        Math.max(finalDurationSeconds, targetDuration)) *
        1000
    ) / 10;
  const withinTolerance =
    finalWordCount >= wordTarget.min && finalWordCount <= wordTarget.max;

  return {
    ...llmResponse,
    spokenWordCount: finalWordCount,
    effectiveDurationSeconds: Math.round(finalDurationSeconds * 10) / 10,
    targetDurationSeconds: targetDuration,
    accuracyPercentage: accuracyPct,
    withinTolerance,
    ttsReadyConfirmation:
      `Script contains ${finalWordCount} spoken words. ` +
      `Estimated duration: ${finalDurationSeconds.toFixed(1)} seconds at ${wordTarget.wpm}wpm broadcast pace. ` +
      `Within tolerance: ${withinTolerance}. Ready for direct TTS input.`,
  };
}

// ─── SECTION F — GeneratedScript Builder ─────────────────────────────────────

/**
 * Assembles the final GeneratedScript from the recalculated LLM response.
 * Maps scriptText into a single "body" segment — the entire script is one segment.
 * All word count and timing metadata reflect the actual script, not model claims.
 */
function buildGeneratedScript(
  llmResponse: LLMBroadcastResponse,
  modelUsed: string,
  masterPrompt: MasterPrompt,
  submission: UserSubmission
): GeneratedScript {
  const {
    spokenWordCount,
    pauseBreakdown,
    effectiveDurationSeconds,
    accuracyPercentage,
    withinTolerance,
    ttsReadyConfirmation,
  } = llmResponse;

  const targetDuration = parseInt(submission.preferences.duration, 10);
  const language = submission.input.language;

  // Second sanitise pass (defence-in-depth) then enforce paragraph structure.
  let scriptText = sanitiseScriptText(llmResponse.scriptText);
  scriptText = enforceScriptFormatting(scriptText, targetDuration);

  // Final log with actual word count from the formatted text.
  const finalWords = countWords(scriptText);
  console.log(
    `[script-generator] Final: ${finalWords} words, ${effectiveDurationSeconds}s, ` +
      `accuracy=${accuracyPercentage}%, withinTolerance=${withinTolerance}`
  );

  // Recount paragraph breaks from the actual formatted text so metadata
  // reflects what the user receives, not what the model self-reported.
  const actualParagraphBreakCount = (scriptText.match(/\n\n/g) ?? []).length;
  const correctedPauseBreakdown = {
    ...pauseBreakdown,
    paragraphBreakCount: actualParagraphBreakCount,
  };

  const segment: ScriptSegment = {
    type: "body",
    label: "BROADCAST SCRIPT",
    content: scriptText,
    durationEstimate: effectiveDurationSeconds,
    speakerNote: ttsReadyConfirmation,
  };

  const ttsMetadata: TTSMetadata = {
    spokenWordCount,
    pauseBreakdown: correctedPauseBreakdown,
    effectiveDurationSeconds,
    accuracyPercentage,
    withinTolerance,
    ttsReadyConfirmation,
  };

  return {
    id: crypto.randomUUID(),
    segments: [segment],
    fullText: scriptText,
    wordCount: spokenWordCount,
    estimatedDuration: effectiveDurationSeconds,
    targetDuration,
    language,
    category: submission.preferences.category,
    tone: submission.preferences.tone,
    anchorFormat: submission.preferences.anchorFormat,
    generatedAt: new Date().toISOString(),
    modelUsed,
    version: 1,
    ttsMetadata,
  };
}

// ─── SECTION G — Provider Calls ──────────────────────────────────────────────

/**
 * Calls Groq Llama 3.3 70B with the broadcast script generation prompt.
 * Returns the validated LLMBroadcastResponse on success.
 * Throws on API failure or invalid response shape.
 */
async function callGroq(
  storyBriefing: string
): Promise<LLMBroadcastResponse> {
  const groq = getGroqClient();
  const completion = await groq.chat.completions.create({
    model: getGroqScriptModel(),
    temperature: API_CONFIG.groq.temperature,
    max_tokens: API_CONFIG.groq.maxTokens,
    messages: [
      { role: "system", content: BROADCAST_SYSTEM_PROMPT },
      { role: "user", content: storyBriefing },
    ],
  });

  const rawText = completion.choices[0]?.message?.content ?? "";
  if (!rawText) {
    throw new Error("Groq returned an empty response");
  }

  return parseAndValidateLLMResponse(rawText);
}

/**
 * OpenRouter response shape — typed to avoid implicit any.
 */
interface OpenRouterResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

/**
 * Calls OpenRouter (meta-llama free tier) as fallback.
 * Uses fetch() directly — no SDK. All four required headers included.
 * Returns the validated LLMBroadcastResponse on success.
 * Throws on API failure, non-200 status, or invalid response shape.
 */
async function callOpenRouter(
  storyBriefing: string
): Promise<LLMBroadcastResponse> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error(
      "OPENROUTER_API_KEY is not set — cannot use OpenRouter fallback"
    );
  }

  const endpoint = `${API_CONFIG.openrouter.baseURL}/chat/completions`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://newsforge.app",
      "X-Title": "NewsForge",
    },
    body: JSON.stringify({
      model: API_CONFIG.openrouter.fallbackModel,
      temperature: API_CONFIG.openrouter.temperature,
      max_tokens: API_CONFIG.openrouter.maxTokens,
      messages: [
        { role: "system", content: BROADCAST_SYSTEM_PROMPT },
        { role: "user", content: storyBriefing },
      ],
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "(unreadable)");
    throw new Error(
      `OpenRouter returned HTTP ${response.status}: ${errorBody.slice(0, 300)}`
    );
  }

  const json = (await response.json()) as OpenRouterResponse;
  const rawText = json.choices?.[0]?.message?.content ?? "";

  if (!rawText) {
    throw new Error("OpenRouter returned an empty response");
  }

  return parseAndValidateLLMResponse(rawText);
}

/**
 * Retry call to Groq with an explicit expansion prompt when the initial script
 * is below the minimum word count. Uses slightly higher temperature (0.5) to
 * encourage the model to write more rather than repeating the same short script.
 * Returns null if the retry itself fails — caller picks the best available version.
 */
async function retryWithGroq(
  retryPrompt: string
): Promise<LLMBroadcastResponse | null> {
  try {
    const groq = getGroqClient();
    const response = await groq.chat.completions.create({
      model: getGroqScriptModel(),
      temperature: 0.5,
      max_tokens: API_CONFIG.groq.maxTokens,
      messages: [
        { role: "system", content: BROADCAST_SYSTEM_PROMPT },
        { role: "user", content: retryPrompt },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "";
    if (!content) return null;

    return parseAndValidateLLMResponse(content);
  } catch (error) {
    console.error("[script-generator] Retry call failed:", error);
    return null;
  }
}

// ─── SECTION H — Public Entry Point ──────────────────────────────────────────

/**
 * Layer 2 entry point. Receives a MasterPrompt and the original submission.
 *
 * Word count enforcement is CODE-SIDE:
 * 1. Generate script with Groq
 * 2. Measure actual word count with countWords()
 * 3. If below minimum, retry with explicit expansion prompt
 * 4. Pick whichever version is longer / within tolerance
 * 5. Recalculate ALL metadata from actual word count (overwrite model claims)
 * 6. Build GeneratedScript with corrected, reality-based metadata
 *
 * Falls back to OpenRouter if Groq fails entirely (network / API error).
 * Throws PipelineError if all providers fail.
 *
 * @param masterPrompt - The complete editorial brief from Layer 1.
 * @param submission   - The original user submission (for metadata mapping).
 * @returns A fully populated GeneratedScript safe to send to the client.
 */
export async function runScriptGenerator(
  masterPrompt: MasterPrompt,
  submission: UserSubmission
): Promise<GeneratedScript> {
  const storyBriefing = buildUserPrompt(masterPrompt, submission);
  const targetDuration = parseInt(submission.preferences.duration, 10);
  const wordTarget = getLanguageWordTargets(targetDuration, submission.input.language);

  let groqErrorMessage: string | null = null;
  let openRouterErrorMessage: string | null = null;

  // ── Try Groq first ──────────────────────────────────────────────────────
  try {
    let llmResponse = await callGroq(storyBriefing);

    // CODE-SIDE word count enforcement — measure actual output, do not trust model claims.
    const actualWordCount = countWords(llmResponse.scriptText);
    console.log(
      `[script-generator] Initial Groq response: ${actualWordCount} words ` +
        `(target ${wordTarget.min}–${wordTarget.max} for ${targetDuration}s)`
    );

    if (actualWordCount < wordTarget.min) {
      console.warn(
        `[script-generator] Script too short: ${actualWordCount} words. ` +
          `Need minimum ${wordTarget.min}. Retrying with expansion prompt...`
      );

      const retryPrompt =
        `Your previous script had ${actualWordCount} words.\n` +
        `The target is ${wordTarget.target} words ` +
        `(minimum: ${wordTarget.min}, maximum: ${wordTarget.max}).\n\n` +
        `You need to write a script with EXACTLY ${wordTarget.target} words — ` +
        `no more than ${wordTarget.max}, no fewer than ${wordTarget.min}.\n\n` +
        `Previous script for reference:\n---\n${llmResponse.scriptText}\n---\n\n` +
        `Rewrite this script hitting EXACTLY ${wordTarget.target} words. ` +
        `Count every word as you write. Stay between ${wordTarget.min} and ${wordTarget.max} words total.\n` +
        `Do not write more than ${wordTarget.max} words.\n` +
        `Do NOT repeat sentences or ideas from the previous script. ` +
        `Expand with new context, significance, background, and what happens next.\n` +
        `Return the same JSON format.`;

      const retryResponse = await retryWithGroq(retryPrompt);

      if (retryResponse) {
        const retryWordCount = countWords(retryResponse.scriptText);
        console.log(`[script-generator] Retry produced ${retryWordCount} words.`);

        if (
          retryWordCount >= wordTarget.min ||
          retryWordCount > actualWordCount
        ) {
          llmResponse = retryResponse;
        } else {
          console.warn(
            `[script-generator] Retry also short (${retryWordCount}). ` +
              `Using longer of the two versions.`
          );
        }
      }
    }

    // Hard ceiling: truncate if the final script exceeds the maximum word count.
    const postRetryCount = countWords(llmResponse.scriptText);
    if (postRetryCount > wordTarget.max) {
      console.warn(
        `[script-generator] Script over ceiling: ${postRetryCount} words ` +
          `(max ${wordTarget.max}). Truncating.`
      );
      const truncated = truncateToWordLimit(llmResponse.scriptText, wordTarget.max);
      llmResponse.scriptText = enforceScriptFormatting(truncated, targetDuration);
      llmResponse.spokenWordCount = countWords(llmResponse.scriptText);
    }

    // Recalculate ALL metadata from actual word count — overwrite model's self-report.
    llmResponse = recalculateMetadata(llmResponse, targetDuration, wordTarget);

    return buildGeneratedScript(
      llmResponse,
      getGroqScriptModel(),
      masterPrompt,
      submission
    );
  } catch (err) {
    groqErrorMessage = err instanceof Error ? err.message : String(err);
    console.error(
      `[script-generator] Groq failed — falling back to OpenRouter. Reason: ${groqErrorMessage}`
    );
  }

  // ── Fallback: OpenRouter ────────────────────────────────────────────────
  try {
    let llmResponse = await callOpenRouter(storyBriefing);

    // Apply word count measurement for OpenRouter fallback too.
    const actualWordCount = countWords(llmResponse.scriptText);
    if (actualWordCount < wordTarget.min) {
      console.warn(
        `[script-generator] OpenRouter script short: ${actualWordCount} words ` +
          `(min ${wordTarget.min}). No retry on fallback provider.`
      );
    }

    llmResponse = recalculateMetadata(llmResponse, targetDuration, wordTarget);

    return buildGeneratedScript(
      llmResponse,
      API_CONFIG.openrouter.fallbackModel,
      masterPrompt,
      submission
    );
  } catch (err) {
    openRouterErrorMessage = err instanceof Error ? err.message : String(err);
    console.error(
      `[script-generator] OpenRouter fallback also failed. Reason: ${openRouterErrorMessage}`
    );
  }

  // ── Both providers failed ───────────────────────────────────────────────
  const pipelineError: PipelineError = {
    code: "GENERATION_FAILED",
    message: `Script generation failed on all providers. Groq: ${groqErrorMessage ?? "unknown"}. OpenRouter: ${openRouterErrorMessage ?? "unknown"}.`,
    stage: "generating",
    retryable: true,
  };
  throw pipelineError;
}
