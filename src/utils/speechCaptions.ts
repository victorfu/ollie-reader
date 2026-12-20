import type { PodcastCaptionWord } from "../types/podcast";

export interface SpeechAnchor {
  index: number;
  start: number;
}

const normalize = (word: string) => word.toLowerCase().replace(/[^a-z0-9]/g, "");

// Match short recognition runs against the next stretch of the saved script.
// A bounded longest common subsequence tolerates skipped or extra words and
// keeps the original spelling, punctuation and proper names in the display.
export function matchSpeechWords(script: string[], offset: number, heard: PodcastCaptionWord[]) {
  const words = heard.filter(item => normalize(item.word));
  if (!words.length) return [];
  const target = script.slice(offset, offset + words.length + 16).map(normalize);
  const scores = Array.from({ length: words.length + 1 }, () => new Uint16Array(target.length + 1));
  for (let i = words.length - 1; i >= 0; i--) {
    const word = normalize(words[i].word);
    for (let j = target.length - 1; j >= 0; j--) {
      scores[i][j] = word === target[j] ? 1 + scores[i + 1][j + 1]
        : Math.max(scores[i + 1][j], scores[i][j + 1]);
    }
  }
  const anchors: SpeechAnchor[] = [];
  let i = 0;
  let j = 0;
  while (i < words.length && j < target.length) {
    if (normalize(words[i].word) === target[j]) {
      anchors.push({ index: offset + j, start: words[i].start });
      i++;
      j++;
    } else if (scores[i + 1][j] >= scores[i][j + 1]) i++;
    else j++;
  }
  return anchors;
}

// Interpolate gaps between recognized words. Before recognition completes
// this also provides an immediate, approximate timeline for the remaining text.
export function speechTimeline(length: number, duration: number, anchors: SpeechAnchor[]) {
  const starts: number[] = [];
  let index = 0;
  let start = 0;
  for (const anchor of [...anchors, { index: length, start: duration }]) {
    const span = anchor.index - index;
    if (span < 0 || anchor.start < start || anchor.start > duration) continue;
    for (let k = 0; k < span; k++) starts.push(start + (anchor.start - start) * k / span);
    index = anchor.index;
    start = anchor.start;
  }
  return starts;
}

export function speechLine(words: string[], starts: number[], time: number) {
  const next = starts.findIndex(start => start > time);
  const active = Math.max(0, next < 0 ? words.length - 1 : next - 1);
  let from = 0;
  for (let i = 0; i < active; i++) {
    if (i - from >= 8 || /[.!?][”"']?$/.test(words[i])) from = i + 1;
  }
  let end = from;
  while (end < words.length && end - from < 9) {
    if (/[.!?][”"']?$/.test(words[end++])) break;
  }
  return { words: words.slice(from, end), active: active - from };
}
