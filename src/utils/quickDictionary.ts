import { baseCandidatesOf } from "./wordForms";

type Dictionary = Record<string, string>;
const dictionaries = new Map<boolean, Dictionary>();
const pending = new Map<boolean, Promise<void>>();

// Split by language. These static assets contain no user text or account data.
export function loadDictionary(chinese: boolean) {
  const existing = pending.get(chinese);
  if (existing) return existing;
  const request = chinese
    ? import("../data/dictionary/quickZh.json?raw")
    : import("../data/dictionary/quickEn.json?raw");
  const loading = request.then(module => {
    dictionaries.set(chinese, JSON.parse(module.default));
  }).catch(() => {
    // A missing offline chunk must not prevent normal lookup or later retries.
    pending.delete(chinese);
  });
  pending.set(chinese, loading);
  return loading;
}

export function quickMeaning(text: string, chinese: boolean) {
  const dictionary = dictionaries.get(chinese);
  if (!dictionary) return;
  const word = text.trim().toLowerCase().replaceAll("’", "'");
  const candidates = [word, ...baseCandidatesOf(word)];
  if (word === "better" || word === "best") candidates.push("good");
  for (const base of candidates) {
    if (Object.hasOwn(dictionary, base)) return { base, meaning: dictionary[base] };
  }
}
