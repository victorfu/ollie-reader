import { describe, expect, it } from "vitest";
import { buildQuizQuestions, isQuestionCorrect } from "./quizQuestions";
import type { GameWord } from "../../services/gameService";
import type { QuizKind, QuizQuestion, Stage } from "../../types/game";

// 選項是洗牌出來的，多建幾輪才抓得到偶發的重複正解
const ROUNDS = 60;

function makeStage(kinds: QuizKind[], questionCount: number): Stage {
  return {
    id: "t",
    name: "測試關",
    stageNumber: 1,
    isBoss: false,
    requiredLevel: 1,
    rewardExp: 0,
    questionCount,
    questionKinds: kinds,
  };
}

function questionsFor(
  pool: GameWord[],
  kind: QuizKind,
  word: string,
): Extract<QuizQuestion, { options: string[] }>[] {
  const found: Extract<QuizQuestion, { options: string[] }>[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    for (const q of buildQuizQuestions(pool, makeStage([kind], pool.length))) {
      if (q.word === word && q.kind === kind && "options" in q) {
        found.push(q as Extract<QuizQuestion, { options: string[] }>);
      }
    }
  }
  expect(found.length).toBeGreaterThan(0);
  return found;
}

// big／large 同釋義；huge 的釋義不同，但被 big 列為同義字
const SAME_DEF_POOL: GameWord[] = [
  {
    word: "big",
    def: "大的",
    emoji: "🐘",
    example: "The big dog ran home.",
    synonyms: ["huge"],
  },
  { word: "large", def: " 大的。", emoji: "🐘" },
  { word: "huge", def: "巨大的", emoji: "🐘" },
  { word: "cat", def: "貓", emoji: "🐱" },
  { word: "dog", def: "狗", emoji: "🐶" },
  { word: "run", def: "跑", emoji: "🏃" },
  { word: "book", def: "書", emoji: "📖" },
];

describe("distractors never duplicate the correct answer", () => {
  it("reverse: skips words with the same definition and listed synonyms", () => {
    for (const q of questionsFor(SAME_DEF_POOL, "reverse", "big")) {
      expect(q.options).not.toContain("large");
      expect(q.options).not.toContain("huge");
      expect(q.options).toHaveLength(4);
      expect(q.options[q.correctIndex]).toBe("big");
    }
  });

  it("reverse: skips a word that lists the correct word as its synonym", () => {
    // 同義資料常只記單向：huge 沒列 big，但 big 列了 huge
    for (const q of questionsFor(SAME_DEF_POOL, "reverse", "huge")) {
      expect(q.options).not.toContain("big");
    }
  });

  it("cloze: skips same-definition words and synonyms", () => {
    for (const q of questionsFor(SAME_DEF_POOL, "cloze", "big")) {
      expect(q.options).not.toContain("large");
      expect(q.options).not.toContain("huge");
      expect(q.options[q.correctIndex]).toBe("big");
    }
  });

  it.each<QuizKind>(["meaning", "listen", "emoji"])(
    "%s: never shows the same definition twice or a synonym's definition",
    (kind) => {
      for (const q of questionsFor(SAME_DEF_POOL, kind, "big")) {
        const normalised = q.options.map((o) => o.replace(/[\s。]/g, ""));
        expect(normalised.filter((o) => o === "大的")).toHaveLength(1);
        expect(q.options).not.toContain("巨大的");
        expect(q.options[q.correctIndex]).toBe("大的");
      }
    },
  );

  it("meaning: two distractors never share one definition", () => {
    const pool: GameWord[] = [
      { word: "cat", def: "貓", emoji: "🐱" },
      { word: "begin", def: "開始", emoji: "✨" },
      { word: "start", def: "開始！", emoji: "✨" },
      { word: "dog", def: "狗", emoji: "🐶" },
      { word: "run", def: "跑", emoji: "🏃" },
    ];
    for (const q of questionsFor(pool, "meaning", "cat")) {
      const normalised = q.options.map((o) => o.replace(/[\s！]/g, ""));
      expect(new Set(normalised).size).toBe(4);
    }
  });

  it("falls back to filler options when too few valid distractors remain", () => {
    const pool: GameWord[] = [
      { word: "big", def: "大的", emoji: "🐘" },
      { word: "large", def: "大的", emoji: "🐘" },
      { word: "great", def: "大的", emoji: "🐘" },
      { word: "giant", def: "大的", emoji: "🐘" },
    ];
    for (const q of questionsFor(pool, "reverse", "big")) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options).not.toContain("large");
      expect(q.options[q.correctIndex]).toBe("big");
    }
    for (const q of questionsFor(pool, "meaning", "big")) {
      expect(new Set(q.options).size).toBe(4);
      expect(q.options.filter((o) => o === "大的")).toHaveLength(1);
    }
  });
});

describe("spelling answers", () => {
  const typing = (word: string): QuizQuestion => ({
    kind: "typing",
    word,
    hint: "",
  });

  it("accepts a curly apostrophe for a straight one", () => {
    expect(isQuestionCorrect(typing("don't"), "don’t")).toBe(true);
    expect(isQuestionCorrect(typing("don’t"), "don't")).toBe(true);
    expect(isQuestionCorrect(typing("don't"), "dont")).toBe(false);
  });

  it("ignores doubled spaces and letter case", () => {
    expect(isQuestionCorrect(typing("ice cream"), "  Ice   Cream ")).toBe(true);
    expect(isQuestionCorrect(typing("ice cream"), "icecream")).toBe(false);
  });
});

describe("letter-tile spelling", () => {
  const pool: GameWord[] = [
    { word: "ice cream", def: "冰淇淋", emoji: "🍦" },
    { word: "don't", def: "不要", emoji: "🚫" },
    { word: "Monday", def: "星期一", emoji: "📅" },
    { word: "cat", def: "貓", emoji: "🐱" },
    { word: "dog", def: "狗", emoji: "🐶" },
  ];
  const build = (kind: QuizKind) =>
    buildQuizQuestions(pool, makeStage([kind], pool.length));
  const kindOf = (kind: QuizKind, word: string) =>
    build(kind).find((q) => q.word === word)?.kind;

  it("does not build letter tiles for multi-word or apostrophe words", () => {
    expect(kindOf("spell", "ice cream")).toBe("reverse");
    expect(kindOf("spell", "don't")).toBe("reverse");
    expect(kindOf("dictation", "ice cream")).toBe("listen");
    expect(kindOf("spell", "cat")).toBe("spell");
    expect(kindOf("dictation", "cat")).toBe("dictation");
  });

  it("also covers the order kind's fallback to spelling", () => {
    // 沒有例句 → order 退回 spell → 這個字拼不了 → 再退回 reverse
    expect(kindOf("order", "ice cream")).toBe("reverse");
    expect(kindOf("order", "cat")).toBe("spell");
  });

  it("lowercases tiles so a capital does not give away the first letter", () => {
    const q = build("spell").find((x) => x.word === "Monday");
    if (!q || q.kind !== "spell") throw new Error("expected a spell question");
    expect([...q.letters].sort().join("")).toBe("admnoy");
    expect(isQuestionCorrect(q, "monday")).toBe(true);
  });
});
