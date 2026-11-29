import type { TopicSegment } from "../../server/src/shared/speakingLesson";
import type { TranscriptEntry } from "../types/speakingLesson";

/** The app tells the teacher to wrap up at 25:00. */
export const WRAP_UP_AT_MS = 25 * 60_000;
/** After the wrap-up note, end at the latest at 27:00 even if the goodbye never finishes. */
export const AUTO_END_AT_MS = 27 * 60_000;
/** Backstop: the connection is force-closed at 30:00, whatever else happens. */
export const HARD_CAP_MS = 30 * 60_000;
/** How many recent transcript lines a reconnect note replays to the new session. */
export const RECONNECT_CONTEXT_LINES = 6;

const MINUTE_MS = 60_000;

/** Index of the segment running at `elapsedMs`; clamps to the last segment. */
export function segmentAt(elapsedMs: number, segments: TopicSegment[]): number {
  let end = 0;
  for (let i = 0; i < segments.length; i++) {
    end += segments[i].minutes * MINUTE_MS;
    if (elapsedMs < end) return i;
  }
  return Math.max(0, segments.length - 1);
}

export function segmentStartMs(index: number, segments: TopicSegment[]): number {
  return segments.slice(0, index).reduce((sum, s) => sum + s.minutes * MINUTE_MS, 0);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Matches a keyword and its simple inflections (-s/-es/-ed/-ing, silent-e drop, doubled consonant). */
function keywordPattern(keyword: string): RegExp {
  const word = keyword.trim().toLowerCase();
  const stems = [escapeRegExp(word)];
  if (word.length > 2 && word.endsWith("e")) stems.push(escapeRegExp(word.slice(0, -1)));
  if (/[^aeiou][aeiou][bdgklmnprt]$/.test(word)) stems.push(escapeRegExp(word + word.slice(-1)));
  if (word.endsWith("y")) stems.push(`${escapeRegExp(word.slice(0, -1))}i`);
  return new RegExp(`\\b(?:${stems.join("|")})(?:s|es|d|ed|ing)?\\b`, "i");
}

export function computeStats(
  transcript: TranscriptEntry[],
  keywords: string[],
): { studentSpeakingSec: number; studentUtteranceCount: number; keywordsUsed: string[] } {
  const student = transcript.filter((e) => e.speaker === "student");
  const speakingMs = student.reduce((sum, e) => sum + Math.max(0, e.endMs - e.startMs), 0);
  const text = student.map((e) => e.text).join("\n");
  const keywordsUsed = keywords.filter((k) => k.trim() && keywordPattern(k).test(text));
  return {
    studentSpeakingSec: Math.round(speakingMs / 100) / 10,
    studentUtteranceCount: student.length,
    keywordsUsed,
  };
}

function describeSegment(index: number, segment: TopicSegment | undefined): string {
  if (!segment) return `segment ${index + 1}`;
  const pages = segment.pageIndexes.length ? `pages ${segment.pageIndexes.join(", ")}` : "no pages";
  return `segment ${index + 1} (${segment.phase}, about ${segment.minutes} minutes, ${pages})`;
}

/** System note sent when a segment begins; segment 0 opens the lesson. */
export function buildSegmentNote(index: number, segments: TopicSegment[]): string {
  const segment = segments[index];
  const first = segment?.questions[0]?.text;
  if (index === 0) {
    return [
      `The lesson starts now with ${describeSegment(0, segment)}.`,
      "Greet the child warmly and ask the first warmup question.",
      first ? `First question: "${first}"` : "",
    ].filter(Boolean).join(" ");
  }
  return [
    `Time check: the next part is ${describeSegment(index, segment)}.`,
    "Let the child finish and respond to what she said. Introduce the next part at a natural break.",
    first ? `One possible question: "${first}"` : "",
  ].filter(Boolean).join(" ");
}

export const WRAP_UP_NOTE =
  "Time is almost up. Wrap up now: praise one specific thing the child said today, " +
  "then say goodbye in one or two short sentences. Do not ask a new question.";

/** Context for a fresh session after a dropped connection. */
export function buildReconnectNote(
  segmentIndex: number,
  segments: TopicSegment[],
  transcript: TranscriptEntry[],
): string {
  const lines = transcript
    .slice(-RECONNECT_CONTEXT_LINES)
    .map((e) => `${e.speaker === "teacher" ? "Teacher" : "Child"}: ${e.text}`);
  return [
    "The connection dropped for a moment and is now back. This is the same lesson, continued.",
    `We are in ${describeSegment(segmentIndex, segments[segmentIndex])}.`,
    lines.length ? `The last lines were:\n${lines.join("\n")}` : "",
    "Briefly welcome the child back and continue naturally from where you stopped. Do not restart the lesson.",
  ].filter(Boolean).join("\n");
}
