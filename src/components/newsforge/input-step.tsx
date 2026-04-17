"use client";

import { useState } from "react";
import type {
  ScriptDuration,
  NewsCategory,
  ScriptTone,
  AnchorFormat,
  ScriptLanguage,
  AudienceScope,
  TextInput,
  ScriptPreferences,
  UserSubmission,
  QASession,
  QASessionSummary,
  ClipConfig,
} from "@/types";
import {
  SCRIPT_DURATIONS,
  NEWS_CATEGORIES,
  SCRIPT_TONES,
  ANCHOR_FORMATS,
  AUDIENCE_SCOPE,
} from "@/lib/constants";
import { GeneratingLoader } from "@/components/newsforge";
import { ClipConfigurator } from "./clip-configurator";
import type { ApiResponse } from "@/types";

// ─── Props ────────────────────────────────────────────────────────────────────

interface InputStepProps {
  onSubmitSuccess: (
    session: QASession,
    completeness: QASessionSummary,
    submission: UserSubmission
  ) => void;
  isLoading: boolean;
  error: string | null;
}

// ─── Error translation ────────────────────────────────────────────────────────

function translateError(status: number | null): string {
  if (status === null) return "Connection failed. Please check your internet.";
  if (status === 400) return "Invalid input. Please check your story text.";
  if (status === 429) return "Too many requests. Please wait a moment and try again.";
  if (status === 500) return "Server error. Please try again in a few seconds.";
  return "Something went wrong. Please try again.";
}

// ─── Component ────────────────────────────────────────────────────────────────

export function InputStep({ onSubmitSuccess, isLoading, error }: InputStepProps) {
  const [rawText, setRawText] = useState("");
  const [duration, setDuration] = useState<ScriptDuration>("60");
  const [category, setCategory] = useState<NewsCategory>("Breaking News");
  const [tone, setTone] = useState<ScriptTone>("Urgent / Breaking");
  const [anchorFormat, setAnchorFormat] = useState<AnchorFormat>("Single Anchor");
  const [language, setLanguage] = useState<ScriptLanguage>("english");
  const [audienceScope, setAudienceScope] = useState<AudienceScope>("national");
  const [clips, setClips] = useState<ClipConfig[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const charCount = rawText.length;
  const wordCount = rawText.trim() === "" ? 0 : rawText.trim().split(/\s+/).length;
  const MAX_CHARS = 10000;

  // While submitting, show the generating loader instead of the form
  if (isSubmitting) {
    return <GeneratingLoader stage="extracting" />;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setValidationError(null);
    setSubmitError(null);

    // Validate
    if (rawText.trim().length < 10) {
      setValidationError("Please enter at least 10 characters to describe your story.");
      return;
    }

    setIsSubmitting(true);

    try {
      // Build input and preferences (for UserSubmission)
      const textInput: TextInput = {
        method: "text",
        content: rawText.trim(),
        language,
      };

      const preferences: ScriptPreferences = {
        duration,
        tone,
        anchorFormat,
        category,
        audienceScope,
      };

      // Build the full UserSubmission (client-side, used downstream)
      const submission: UserSubmission = {
        id: crypto.randomUUID(),
        input: textInput,
        preferences,
        submittedAt: new Date().toISOString(),
        ...(clips.length > 0 ? { clips } : {}),
      };

      // POST to Q&A question generator (flat body — matches GetQuestionsRequestSchema)
      const requestBody = {
        rawText: rawText.trim(),
        duration,
        category,
        tone,
        anchorFormat,
        language,
        audienceScope,
      };

      let res: Response;
      try {
        res = await fetch("/api/qa/generate-questions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });
      } catch {
        setSubmitError(translateError(null));
        setIsSubmitting(false);
        return;
      }

      const json = (await res.json()) as ApiResponse<{
        session: QASession;
        summary: QASessionSummary;
        completenessScore: number;
      }>;

      if (!res.ok) {
        // Prefer the real error message from the API over the generic translation
        const apiMessage = json.error?.message;
        setSubmitError(apiMessage ?? translateError(res.status));
        setIsSubmitting(false);
        return;
      }

      if (!json.success || !json.data) {
        setSubmitError(json.error?.message ?? translateError(500));
        setIsSubmitting(false);
        return;
      }

      const { session, summary } = json.data;

      onSubmitSuccess(session, summary, submission);
    } catch {
      setSubmitError(translateError(500));
      setIsSubmitting(false);
    }
  }

  const displayError = error ?? submitError;

  return (
    <div className="w-full">
      {/* Hero heading */}
      <div className="mb-6">
        <h1
          className="text-[28px] font-bold tracking-tight leading-tight"
          style={{ color: "var(--nf-text-primary)" }}
        >
          What&apos;s the story?
        </h1>
        <p className="text-[14px] mt-1" style={{ color: "var(--nf-text-secondary)" }}>
          Paste your notes, facts, or wire copy. NewsForge handles the rest.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        {/* Story textarea */}
        <div className="mb-5">
          <label
            htmlFor="story-input"
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            Story notes &amp; raw copy
          </label>
          <textarea
            id="story-input"
            value={rawText}
            onChange={(e) => {
              if (e.target.value.length <= MAX_CHARS) {
                setRawText(e.target.value);
              }
            }}
            placeholder="Paste wire copy, bullet points, quotes, or a rough outline. The more context you give, the better the script."
            className="w-full font-mono text-[14px] resize-y rounded-md border px-3 py-2.5 leading-relaxed outline-none transition-colors"
            style={{
              minHeight: "200px",
              maxHeight: "400px",
              backgroundColor: "var(--nf-surface)",
              borderColor: validationError ? "var(--nf-accent)" : "var(--nf-border)",
              color: "var(--nf-text-primary)",
            }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = validationError
                ? "var(--nf-accent)"
                : "var(--nf-text-secondary)";
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = validationError
                ? "var(--nf-accent)"
                : "var(--nf-border)";
            }}
            aria-describedby={validationError ? "story-error" : "char-count"}
            aria-invalid={validationError ? "true" : "false"}
            disabled={isLoading}
          />

          {/* Char count + validation error */}
          <div className="flex items-start justify-between mt-1.5 gap-2">
            {validationError ? (
              <p
                id="story-error"
                className="text-[12px]"
                style={{ color: "var(--nf-accent)" }}
                role="alert"
              >
                {validationError}
              </p>
            ) : (
              <span />
            )}
            <p
              id="char-count"
              className="text-[12px] tabular-nums shrink-0"
              style={{
                color:
                  charCount > MAX_CHARS * 0.9
                    ? "var(--nf-accent)"
                    : "var(--nf-text-secondary)",
              }}
              aria-live="polite"
              aria-atomic="true"
            >
              {wordCount > 0 && (
                <span className="mr-2" style={{ color: "var(--nf-text-muted)" }}>
                  {wordCount} {wordCount === 1 ? "word" : "words"} ·
                </span>
              )}
              {charCount.toLocaleString()} / {MAX_CHARS.toLocaleString()}
            </p>
          </div>

        </div>

        {/* Preferences grid */}
        <div
          className="rounded-md border p-4 mb-5"
          style={{
            backgroundColor: "var(--nf-surface)",
            borderColor: "var(--nf-border)",
          }}
        >
          <p
            className="text-[12px] font-semibold uppercase tracking-wider mb-3"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            Script preferences
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Duration */}
            <div>
              <label
                htmlFor="pref-duration"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Duration
              </label>
              <select
                id="pref-duration"
                value={duration}
                onChange={(e) => setDuration(e.target.value as ScriptDuration)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {SCRIPT_DURATIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Category */}
            <div>
              <label
                htmlFor="pref-category"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Category
              </label>
              <select
                id="pref-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as NewsCategory)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {NEWS_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Tone */}
            <div>
              <label
                htmlFor="pref-tone"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Tone
              </label>
              <select
                id="pref-tone"
                value={tone}
                onChange={(e) => setTone(e.target.value as ScriptTone)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {SCRIPT_TONES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {/* Anchor format */}
            <div>
              <label
                htmlFor="pref-anchor"
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                Anchor format
              </label>
              <select
                id="pref-anchor"
                value={anchorFormat}
                onChange={(e) => setAnchorFormat(e.target.value as AnchorFormat)}
                className="w-full text-[13px] rounded border px-2.5 py-1.5 outline-none cursor-pointer"
                style={{
                  backgroundColor: "var(--nf-surface-raised)",
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-primary)",
                }}
                disabled={isLoading}
              >
                {ANCHOR_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Language toggles */}
          <div className="mt-3">
            <p
              className="text-[12px] font-medium mb-1.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              Language
            </p>
            <div className="flex gap-2" role="group" aria-label="Script language">
              {(
                [
                  { value: "english", label: "English" },
                  { value: "hindi", label: "Hindi" },
                  { value: "hinglish", label: "Hinglish" },
                ] as { value: ScriptLanguage; label: string }[]
              ).map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLanguage(value)}
                  className="px-3 py-1 text-[12px] font-medium rounded border transition-colors"
                  style={{
                    backgroundColor:
                      language === value ? "var(--nf-accent)" : "var(--nf-surface-raised)",
                    borderColor:
                      language === value ? "var(--nf-accent)" : "var(--nf-border)",
                    color:
                      language === value ? "#fff" : "var(--nf-text-secondary)",
                  }}
                  aria-pressed={language === value}
                  disabled={isLoading}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Audience scope toggles */}
          <div className="mt-3">
            <p
              className="text-[12px] font-medium mb-1.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              Audience scope
            </p>
            <div className="flex gap-2" role="group" aria-label="Audience scope">
              {AUDIENCE_SCOPE.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAudienceScope(value as AudienceScope)}
                  className="px-3 py-1 text-[12px] font-medium rounded border transition-colors"
                  style={{
                    backgroundColor:
                      audienceScope === value
                        ? "var(--nf-accent)"
                        : "var(--nf-surface-raised)",
                    borderColor:
                      audienceScope === value
                        ? "var(--nf-accent)"
                        : "var(--nf-border)",
                    color:
                      audienceScope === value ? "#fff" : "var(--nf-text-secondary)",
                  }}
                  aria-pressed={audienceScope === value}
                  disabled={isLoading}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Clip configuration (Mode A — before generation) */}
        <div className="mb-5">
          <ClipConfigurator
            clips={clips}
            onClipsChange={setClips}
            disabled={isLoading}
          />
        </div>

        {/* Submit error */}
        {displayError && (
          <div
            className="flex items-start gap-2 rounded-md border px-3 py-2.5 mb-4"
            style={{
              backgroundColor: "var(--nf-accent-muted)",
              borderColor: "var(--nf-accent)",
            }}
            role="alert"
          >
            <span
              className="text-[13px] leading-snug"
              style={{ color: "var(--nf-text-primary)" }}
            >
              {displayError}
            </span>
          </div>
        )}

        {/* Submit button */}
        <button
          type="submit"
          disabled={isLoading || rawText.trim().length < 10}
          className="w-full py-3 rounded-md text-[15px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            backgroundColor: "var(--nf-accent)",
            color: "#fff",
          }}
          onMouseEnter={(e) => {
            if (!isLoading && charCount > 0) {
              e.currentTarget.style.backgroundColor = "var(--nf-accent-hover)";
            }
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "var(--nf-accent)";
          }}
        >
          {isLoading ? "Processing…" : "Generate Script →"}
        </button>
      </form>
    </div>
  );
}
