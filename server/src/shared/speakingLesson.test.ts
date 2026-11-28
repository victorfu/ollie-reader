import { expect, it } from "vitest";
import { LESSON_PHASES, parseTopicCard, topicCardJsonSchema, type TopicCard } from "./speakingLesson";

function validCard(): TopicCard {
  return {
    summary: "A bear finds a honey tree.",
    pages: [
      { pageIndex: 0, skip: true, visualDescription: "Cover with a bear" },
      { pageIndex: 1, skip: false, visualDescription: "Bear under a tree" },
      { pageIndex: 2, skip: false, visualDescription: "Bees around honey" },
    ],
    keywords: ["bear", "honey", "tree", "bee", "hungry"].map((word, i) => ({
      word, meaningZh: `zh-${word}`, ...(i % 2 ? { pageIndex: 1 } : {}),
    })),
    segments: LESSON_PHASES.map((phase, i) => ({
      phase, minutes: 3, pageIndexes: [i % 3],
      questions: [{ text: "What do you see?", hint: "Look at the bear", followUp: "Why?" }, { text: "Do you like honey?" }],
    })),
  };
}

it("parseTopicCard accepts a valid card", () => {
  const card = validCard();
  expect(parseTopicCard(JSON.parse(JSON.stringify(card)), 3)).toEqual(card);
});

it("normalizes null optional fields to omitted", () => {
  const raw = JSON.parse(JSON.stringify(validCard()));
  raw.keywords[0].pageIndex = null;
  raw.segments[0].questions[1] = { text: "Do you like honey?", hint: null, followUp: null };
  const card = parseTopicCard(raw, 3);
  expect("pageIndex" in card.keywords[0]).toBe(false);
  expect("hint" in card.segments[0].questions[1]).toBe(false);
  expect("followUp" in card.segments[0].questions[1]).toBe(false);
});

it("treats blank hint and followUp as omitted", () => {
  const raw = JSON.parse(JSON.stringify(validCard()));
  raw.segments[0].questions[1] = { text: "Do you like honey?", hint: "", followUp: "  " };
  const q = parseTopicCard(raw, 3).segments[0].questions[1];
  expect(q).toEqual({ text: "Do you like honey?" });
});

it("rejects segments not exactly the 4 phases in order", () => {
  const swapped = validCard();
  swapped.segments.reverse();
  expect(() => parseTopicCard(swapped, 3)).toThrow(/segments/);
  const short = validCard();
  short.segments.pop();
  expect(() => parseTopicCard(short, 3)).toThrow(/segments/);
});

it("rejects keywords count outside 5-8", () => {
  const few = validCard();
  few.keywords = few.keywords.slice(0, 4);
  expect(() => parseTopicCard(few, 3)).toThrow(/keywords/);
  const many = validCard();
  many.keywords = Array.from({ length: 9 }, (_, i) => ({ word: `w${i}`, meaningZh: "z" }));
  expect(() => parseTopicCard(many, 3)).toThrow(/keywords/);
  const edge = validCard();
  edge.keywords = Array.from({ length: 8 }, (_, i) => ({ word: `w${i}`, meaningZh: "z" }));
  expect(parseTopicCard(edge, 3).keywords).toHaveLength(8);
});

it("rejects pageIndex >= pageCount in pages, segments, keywords", () => {
  const pages = validCard();
  pages.pages[2].pageIndex = 3;
  expect(() => parseTopicCard(pages, 3)).toThrow(/pages/);
  const segs = validCard();
  segs.segments[1].pageIndexes = [3];
  expect(() => parseTopicCard(segs, 3)).toThrow(/pageIndexes/);
  const kws = validCard();
  kws.keywords[1].pageIndex = 3;
  expect(() => parseTopicCard(kws, 3)).toThrow(/keywords/);
  const neg = validCard();
  neg.keywords[1].pageIndex = -1;
  expect(() => parseTopicCard(neg, 3)).toThrow(/keywords/);
});

it("rejects a segment with zero questions", () => {
  const card = validCard();
  card.segments[2].questions = [];
  expect(() => parseTopicCard(card, 3)).toThrow(/questions/);
});

it("rejects non-positive minutes, blank strings and non-objects", () => {
  const mins = validCard();
  mins.segments[0].minutes = 0;
  expect(() => parseTopicCard(mins, 3)).toThrow(/minutes/);
  const blank = validCard();
  blank.summary = "   ";
  expect(() => parseTopicCard(blank, 3)).toThrow(/summary/);
  expect(() => parseTopicCard(null, 3)).toThrow(/topic card/);
});

it("topicCardJsonSchema requires summary, pages, keywords, segments and sets additionalProperties false", () => {
  const schema = topicCardJsonSchema as { required: string[]; additionalProperties: boolean };
  expect(schema.required).toEqual(["summary", "pages", "keywords", "segments"]);
  expect(schema.additionalProperties).toBe(false);
});

it("topicCardJsonSchema is strict-mode compatible at every object level", () => {
  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "object") {
      const props = Object.keys(n.properties as object);
      expect(n.additionalProperties).toBe(false);
      expect([...(n.required as string[])].sort()).toEqual([...props].sort());
    }
    Object.values(n).forEach(visit);
  };
  visit(topicCardJsonSchema);
});
