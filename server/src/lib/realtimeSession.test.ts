import { afterEach, expect, it, vi } from "vitest";
import { TEACHER_PAGE_TEXTS_MAX_TOTAL, TEACHER_PAGE_TEXT_MAX_CHARS, teacherPageTexts, type TopicCard } from "../shared/speakingLesson";
import { buildRealtimeSessionConfig, buildTeacherInstructions } from "./realtimeSession";

const card: TopicCard = {
  summary: "About pets at home",
  pages: [
    { pageIndex: 0, skip: true, visualDescription: "SKIPPED-TITLE-PAGE" },
    { pageIndex: 1, skip: false, visualDescription: "A cat on a sofa" },
  ],
  keywords: [{ word: "cat", meaningZh: "貓", pageIndex: 1 }],
  segments: [{
    phase: "warmup", minutes: 3, pageIndexes: [1],
    questions: [{ text: "What pet do you like?", hint: "I like...", followUp: "Why?" }],
  }],
};

afterEach(() => vi.unstubAllEnvs());

it("instructions include every rule from spec 3", () => {
  const text = buildTeacherInstructions("Pets", card);
  for (const part of [
    "Pets", "About pets at home", "cat", "貓", "warmup", "3 minutes", "I like...", "Why?", "What pet do you like?",
    "A2", "slowly", "short", "open question", "I don't know", "sentence starter", "Answer her questions directly",
    "recast", "mark_recast", "Chinese", "on your next turn", "show_page", "system note", "warm greeting",
    "Page 1: A cat on a sofa",
  ]) expect(text).toContain(part);
  expect(text).not.toContain("SKIPPED-TITLE-PAGE");
});

it("includes page text for non-skipped pages only", () => {
  const text = buildTeacherInstructions("Pets", card, ["SKIPPED-PAGE-TEXT", "Tom has a cat."]);
  expect(text).toContain("Page 1 text: Tom has a cat.");
  expect(text).not.toContain("SKIPPED-PAGE-TEXT");
  expect(buildRealtimeSessionConfig("Pets", card, ["", "Tom has a cat."]).instructions).toContain("Page 1 text: Tom has a cat.");
});

it("teacherPageTexts aligns to pageIndex, blanks skipped pages and truncates", () => {
  const long = "word ".repeat(1000);
  const texts = teacherPageTexts(["title", `  ${long}  `, 3], card, 3);
  expect(texts).toHaveLength(3);
  expect(texts[0]).toBe("");
  expect(texts[1].length).toBe(TEACHER_PAGE_TEXT_MAX_CHARS);
  expect(texts[2]).toBe("");
  const many = teacherPageTexts(Array.from({ length: 40 }, () => long), { ...card, pages: [] }, 40);
  expect(many.join("").length).toBe(TEACHER_PAGE_TEXTS_MAX_TOTAL);
});

it("session config uses env with defaults", () => {
  const config = buildRealtimeSessionConfig("Pets", card, [], true) as any;
  expect(config.type).toBe("realtime");
  expect(config.model).toBe("gpt-realtime-2.1");
  expect(config.audio.input.turn_detection).toEqual({ type: "semantic_vad", eagerness: "low", create_response: false, interrupt_response: false });
  expect(config.audio.input.transcription.model).toBe("gpt-4o-transcribe");
  expect(config.audio.input.transcription.prompt).toContain("Traditional Chinese");
  expect(config.audio.input.transcription.prompt).toContain("cat");
  expect(config.audio.input.noise_reduction).toEqual({ type: "near_field" });
  expect(config.audio.output.voice).toBe("marin");
  expect(config.tool_choice).toBe("auto");
  expect(config.tools.map((t: any) => t.name)).toEqual(["show_page", "mark_recast"]);
  vi.stubEnv("OPENAI_REALTIME_MODEL", "m");
  vi.stubEnv("OPENAI_REALTIME_TRANSCRIBE_MODEL", "t");
  vi.stubEnv("OPENAI_REALTIME_VOICE", "v");
  const c2 = buildRealtimeSessionConfig("Pets", card) as any;
  expect(c2.audio.input.transcription).toEqual({ model: "t" });
  expect([c2.model, c2.audio.input.transcription.model, c2.audio.output.voice]).toEqual(["m", "t", "v"]);
});
