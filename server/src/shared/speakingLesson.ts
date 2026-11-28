// Shared by the server (OpenAI structured output) and the web app. Keep dependency-free.

export type LessonCategory = "regular" | "story" | "conversation" | "phonics" | "other";
export type LessonPhase = "warmup" | "picture-talk" | "personal" | "wrapup";

export interface TopicQuestion { text: string; hint?: string; followUp?: string }
export interface TopicSegment { phase: LessonPhase; minutes: number; pageIndexes: number[]; questions: TopicQuestion[] }
export interface TopicPage { pageIndex: number; skip: boolean; visualDescription: string }
export interface TopicKeyword { word: string; meaningZh: string; pageIndex?: number }
export interface TopicCard { summary: string; pages: TopicPage[]; keywords: TopicKeyword[]; segments: TopicSegment[] }

export const LESSON_PHASES: readonly LessonPhase[] = ["warmup", "picture-talk", "personal", "wrapup"];

const nullableString = { type: ["string", "null"] };
const nullableInteger = { type: ["integer", "null"] };

export const topicCardJsonSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "pages", "keywords", "segments"],
  properties: {
    summary: { type: "string" },
    pages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["pageIndex", "skip", "visualDescription"],
        properties: {
          pageIndex: { type: "integer" },
          skip: { type: "boolean" },
          visualDescription: { type: "string" },
        },
      },
    },
    keywords: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["word", "meaningZh", "pageIndex"],
        properties: {
          word: { type: "string" },
          meaningZh: { type: "string" },
          pageIndex: nullableInteger,
        },
      },
    },
    segments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["phase", "minutes", "pageIndexes", "questions"],
        properties: {
          phase: { type: "string", enum: [...LESSON_PHASES] },
          minutes: { type: "number" },
          pageIndexes: { type: "array", items: { type: "integer" } },
          questions: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "hint", "followUp"],
              properties: {
                text: { type: "string" },
                hint: nullableString,
                followUp: nullableString,
              },
            },
          },
        },
      },
    },
  },
};

type Obj = Record<string, unknown>;

function fail(field: string, why: string): never {
  throw new Error(`Invalid topic card: ${field} ${why}`);
}

function asObject(value: unknown, field: string): Obj {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(field, "must be an object");
  return value as Obj;
}

function asArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) fail(field, "must be an array");
  return value;
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) fail(field, "must be a non-empty string");
  return value;
}

function optionalText(value: unknown, field: string): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "string") fail(field, "must be a string or null");
  return value.trim() ? value : undefined;
}

function pageIndex(value: unknown, field: string, pageCount: number): number {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= pageCount) {
    fail(field, `must be an integer in [0, ${pageCount})`);
  }
  return value as number;
}

export function parseTopicCard(value: unknown, pageCount: number): TopicCard {
  const root = asObject(value, "topic card");
  const summary = text(root.summary, "summary");

  const pages = asArray(root.pages, "pages").map((raw, i): TopicPage => {
    const p = asObject(raw, `pages[${i}]`);
    if (typeof p.skip !== "boolean") fail(`pages[${i}].skip`, "must be a boolean");
    return {
      pageIndex: pageIndex(p.pageIndex, `pages[${i}].pageIndex`, pageCount),
      skip: p.skip,
      visualDescription: text(p.visualDescription, `pages[${i}].visualDescription`),
    };
  });

  const rawKeywords = asArray(root.keywords, "keywords");
  if (rawKeywords.length < 5 || rawKeywords.length > 8) fail("keywords", "must contain 5 to 8 items");
  const keywords = rawKeywords.map((raw, i): TopicKeyword => {
    const k = asObject(raw, `keywords[${i}]`);
    const keyword: TopicKeyword = {
      word: text(k.word, `keywords[${i}].word`),
      meaningZh: text(k.meaningZh, `keywords[${i}].meaningZh`),
    };
    if (k.pageIndex !== null && k.pageIndex !== undefined) {
      keyword.pageIndex = pageIndex(k.pageIndex, `keywords[${i}].pageIndex`, pageCount);
    }
    return keyword;
  });

  const rawSegments = asArray(root.segments, "segments");
  if (rawSegments.length !== LESSON_PHASES.length) fail("segments", `must contain exactly ${LESSON_PHASES.length} items`);
  const segments = rawSegments.map((raw, i): TopicSegment => {
    const s = asObject(raw, `segments[${i}]`);
    if (s.phase !== LESSON_PHASES[i]) fail(`segments[${i}].phase`, `must be "${LESSON_PHASES[i]}"`);
    if (typeof s.minutes !== "number" || !Number.isFinite(s.minutes) || s.minutes <= 0) {
      fail(`segments[${i}].minutes`, "must be a positive number");
    }
    const pageIndexes = asArray(s.pageIndexes, `segments[${i}].pageIndexes`)
      .map((p, j) => pageIndex(p, `segments[${i}].pageIndexes[${j}]`, pageCount));
    const rawQuestions = asArray(s.questions, `segments[${i}].questions`);
    if (rawQuestions.length < 1) fail(`segments[${i}].questions`, "must contain at least 1 item");
    const questions = rawQuestions.map((rq, j): TopicQuestion => {
      const q = asObject(rq, `segments[${i}].questions[${j}]`);
      const question: TopicQuestion = { text: text(q.text, `segments[${i}].questions[${j}].text`) };
      const hint = optionalText(q.hint, `segments[${i}].questions[${j}].hint`);
      const followUp = optionalText(q.followUp, `segments[${i}].questions[${j}].followUp`);
      if (hint !== undefined) question.hint = hint;
      if (followUp !== undefined) question.followUp = followUp;
      return question;
    });
    return { phase: LESSON_PHASES[i], minutes: s.minutes, pageIndexes, questions };
  });

  return { summary, pages, keywords, segments };
}

/** Per-page cap for page text sent to the realtime teacher. */
export const TEACHER_PAGE_TEXT_MAX_CHARS = 1500;
/** Total cap so the realtime-session request stays far below its 256 KB body limit. */
export const TEACHER_PAGE_TEXTS_MAX_TOTAL = 30_000;

/**
 * Page texts for the realtime teacher, aligned to pageIndex (length === pageCount): whitespace collapsed,
 * skipped pages blanked, each page and the total truncated.
 */
export function teacherPageTexts(pageTexts: readonly unknown[], card: TopicCard, pageCount: number): string[] {
  const skipped = new Set(card.pages.filter((p) => p.skip).map((p) => p.pageIndex));
  let budget = TEACHER_PAGE_TEXTS_MAX_TOTAL;
  return Array.from({ length: pageCount }, (_, i) => {
    const raw = pageTexts[i];
    if (skipped.has(i) || typeof raw !== "string") return "";
    const text = raw.replace(/\s+/g, " ").trim().slice(0, Math.min(TEACHER_PAGE_TEXT_MAX_CHARS, budget));
    budget -= text.length;
    return text;
  });
}
