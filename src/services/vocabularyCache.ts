import type { VocabularyWord } from "../types/vocabulary";
import { normalizeUniqueText } from "../utils/firestoreIdentity";

const entries = new Map<string, { word: VocabularyWord; expires: number }>();
const ttl = 30 * 60_000;
let session = new AbortController();
let revision = 0;

export const lookupSession = () => session.signal;
export const cacheRevision = () => revision;
export const vocabularyKey = (uid: string, word: string) =>
  JSON.stringify([uid, normalizeUniqueText(word)]);

export function resetVocabularyCache() {
  session.abort();
  session = new AbortController();
  entries.clear();
  revision++;
}

export function cachedWord(key: string) {
  const entry = entries.get(key);
  if (!entry) return;
  entries.delete(key);
  if (entry.expires <= Date.now()) return;
  entries.set(key, entry);
  return entry.word;
}

export function rememberWord(word: VocabularyWord, version: number) {
  if (version !== revision || !word.id) return;
  const key = vocabularyKey(word.userId, word.word);
  entries.delete(key);
  entries.set(key, { word, expires: Date.now() + ttl });
  if (entries.size > 500) entries.delete(entries.keys().next().value!);
}

// A committed lookup can update the recent list without re-reading 20 records.
// Edits/deletions carry only an id, so refresh the list on those rarer events.
type ChangeListener = (added?: VocabularyWord) => void;
const listeners = new Set<ChangeListener>();

export function onVocabularyChange(listener: ChangeListener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifyAdded(word: VocabularyWord) {
  for (const listener of listeners) listener(word);
}

function invalidate(id: string) {
  revision++;
  for (const [key, entry] of entries) {
    if (entry.word.id === id) entries.delete(key);
  }
  for (const listener of listeners) listener();
}

const channel = typeof window !== "undefined" && window.BroadcastChannel
  ? new window.BroadcastChannel("ollie-vocabulary-edits") : undefined;
if (channel) channel.onmessage = ({ data }) => invalidate(data);

export function invalidateWord(id: string) {
  invalidate(id);
  channel?.postMessage(id);
}
