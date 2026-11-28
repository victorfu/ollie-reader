import { describe, expect, it } from "vitest";
import type { TopicSegment } from "../../server/src/shared/speakingLesson";
import type { TranscriptEntry } from "../types/speakingLesson";
import {
  HARD_CAP_MS,
  WRAP_UP_AT_MS,
  buildReconnectNote,
  computeStats,
  segmentAt,
  segmentStartMs,
} from "./lessonPacing";

const seg = (phase: TopicSegment["phase"], minutes: number): TopicSegment => ({
  phase,
  minutes,
  pageIndexes: [1],
  questions: [{ text: `${phase} question?` }],
});
const segments = [seg("warmup", 3), seg("picture-talk", 10), seg("personal", 9), seg("wrapup", 3)];
const min = (m: number) => m * 60_000;

describe("lessonPacing", () => {
  it("exposes the wrap-up and hard-cap times", () => {
    expect(WRAP_UP_AT_MS).toBe(min(25));
    expect(HARD_CAP_MS).toBe(min(30));
  });

  it("segmentAt maps elapsed time to a segment index and clamps to the last", () => {
    expect(segmentAt(0, segments)).toBe(0);
    expect(segmentAt(min(3) - 1, segments)).toBe(0);
    expect(segmentAt(min(3), segments)).toBe(1);
    expect(segmentAt(min(13), segments)).toBe(2);
    expect(segmentAt(min(22), segments)).toBe(3);
    expect(segmentAt(min(40), segments)).toBe(3);
    expect(segmentAt(min(5), [])).toBe(0);
  });

  it("segmentStartMs sums the minutes of earlier segments", () => {
    expect(segmentStartMs(0, segments)).toBe(0);
    expect(segmentStartMs(1, segments)).toBe(min(3));
    expect(segmentStartMs(3, segments)).toBe(min(22));
  });

  it("computeStats counts only student speech and finds keyword forms", () => {
    const transcript: TranscriptEntry[] = [
      { speaker: "teacher", text: "Do you want to adopt a dog?", startMs: 0, endMs: 4000 },
      { speaker: "student", text: "We adopted a cat.", startMs: 5000, endMs: 7500 },
      { speaker: "teacher", text: "Puppies are cute.", startMs: 8000, endMs: 9000 },
      { speaker: "student", text: "Yes, I like it", startMs: 10_000, endMs: 11_000 },
    ];
    expect(computeStats(transcript, ["adopt", "puppy", "Cat", "like"])).toEqual({
      studentSpeakingSec: 3.5,
      studentUtteranceCount: 2,
      keywordsUsed: ["adopt", "Cat", "like"],
    });
  });

  it("keyword matching uses word boundaries and simple -s/-ed/-ing forms", () => {
    const t = (text: string): TranscriptEntry[] => [{ speaker: "student", text, startMs: 0, endMs: 1 }];
    expect(computeStats(t("I was baking and she bakes"), ["bake"]).keywordsUsed).toEqual(["bake"]);
    expect(computeStats(t("The dogs were running"), ["dog", "run"]).keywordsUsed).toEqual(["dog", "run"]);
    expect(computeStats(t("a category of things"), ["cat"]).keywordsUsed).toEqual([]);
    expect(computeStats(t("He jumped"), ["jump"]).keywordsUsed).toEqual(["jump"]);
  });

  it("buildReconnectNote names the current segment and includes the last 6 lines", () => {
    const transcript: TranscriptEntry[] = Array.from({ length: 8 }, (_, i) => ({
      speaker: i % 2 ? "student" : "teacher",
      text: `line ${i}`,
      startMs: i,
      endMs: i,
    }));
    const note = buildReconnectNote(2, segments, transcript);
    expect(note).toContain("segment 3");
    expect(note).toContain("personal");
    expect(note).not.toContain("line 1");
    for (let i = 2; i < 8; i++) expect(note).toContain(`line ${i}`);
  });
});
