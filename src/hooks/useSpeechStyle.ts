import { useState } from "react";
import type { Speech, SpeechStyle } from "../types/sentencePractice";

export const speechStyles = ["natural", "competition", "dramatic"] as const;

function readStyle(key: string, legacyKey: string): SpeechStyle {
  try {
    const stored = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
    return speechStyles.find(style => style === stored) ?? "natural";
  } catch {
    return "natural";
  }
}

export function useSpeechStyle(speech: Speech | undefined) {
  // Keep the reading selection and recover a demo-only preference from older versions.
  const scope = ["speechStyle", speech?.userId, speech?.id];
  const key = JSON.stringify([...scope, "sentence"]);
  const legacyKey = JSON.stringify([...scope, "demo"]);
  const [selection, setSelection] = useState(() => ({ key, style: readStyle(key, legacyKey) }));
  if (selection.key !== key) setSelection({ key, style: readStyle(key, legacyKey) });

  function select(style: SpeechStyle) {
    setSelection({ key, style });
    try {
      localStorage.setItem(key, style);
    } catch {
      // Keep the current selection usable when browser storage is disabled.
    }
  }

  return [selection.style, select] as const;
}
