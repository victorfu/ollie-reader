import { expect, it } from "vitest";
import { matchSpeechWords, speechLine, speechTimeline } from "./speechCaptions";

it("keeps the original spelling and punctuation despite recognition gaps and insertions", () => {
  const script = ["Hello,", "Ollie!", "I’m", "ready."];
  const heard = ["hello", "oh", "im", "really", "ready"].map((word, start) => ({
    word, start, end: start + 0.4,
  }));
  const anchors = matchSpeechWords(script, 0, heard);
  expect(anchors).toEqual([{ index: 0, start: 0 }, { index: 2, start: 2 }, { index: 3, start: 4 }]);
  const times = speechTimeline(script.length, 6, anchors);
  expect(times).toEqual([0, 1, 2, 4]);
  expect(speechLine(script, times, 1.2)).toEqual({ words: ["Hello,", "Ollie!"], active: 1 });
  expect(speechLine(script, times, 2)).toEqual({ words: ["I’m", "ready."], active: 0 });
});

it("keeps long sentences readable and supports seeking back and looping without a model", () => {
  const script = Array.from({ length: 20 }, (_, i) => String(i));
  const times = speechTimeline(script.length, 20, []);
  expect(speechLine(script, times, 20)).toEqual({ words: ["18", "19"], active: 1 });
  expect(speechLine(script, times, 9).words[0]).toBe("9");
  expect(speechLine(script, times, 0).words).toEqual(script.slice(0, 9));
});

it("matches repeated words only after the previous audio segment", () => {
  const matches = matchSpeechWords(["We", "can.", "We", "can!"], 2, [
    { word: "we", start: 3, end: 3.3 }, { word: "can", start: 3.4, end: 4 },
  ]);
  expect(matches.map(item => item.index)).toEqual([2, 3]);
});
