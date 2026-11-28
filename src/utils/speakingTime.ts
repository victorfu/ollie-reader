import type { MessageKey, MessageParams } from "../i18n/translate";

/** Student speaking time: whole minutes (min 1) from a minute up, raw seconds below. */
export function speakingTimeParts(sec: number): { value: number; unit: "min" | "sec" } {
  if (sec < 60) return { value: Math.max(0, Math.round(sec)), unit: "sec" };
  return { value: Math.max(1, Math.round(sec / 60)), unit: "min" };
}

export function formatSpeakingTime(
  sec: number,
  t: (key: MessageKey, params?: MessageParams) => string,
): string {
  const { value, unit } = speakingTimeParts(sec);
  return t(unit === "min" ? "speaking.time.min" : "speaking.time.sec", { value });
}
