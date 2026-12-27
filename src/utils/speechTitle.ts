import type { Speech } from "../types/sentencePractice";

/** The speech's own title, or its version name until a title is set. */
export function speechDisplayTitle(speech: Pick<Speech, "name" | "title">): string {
  return speech.title?.trim() || speech.name;
}
