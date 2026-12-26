import type { Definition, VocabularyWord } from "../types/vocabulary";
import { generateWordDetails } from "./aiService";
import { addVocabularyWord, checkWordExists } from "./vocabularyService";
import {
  cachedWord, cacheRevision, lookupSession, notifyAdded, rememberWord, vocabularyKey,
} from "./vocabularyCache";

type Source = Pick<VocabularyWord, "sourceContext" | "sourcePdfName" | "sourcePage">;
type Saved = { existingWord: VocabularyWord; isNew: boolean };
export type SaveWord = () => Promise<Saved>;
export interface LookupProgress {
  preview: (definitions: Definition[]) => void;
  ready: (word: VocabularyWord, save: SaveWord) => void;
}

interface Job {
  controller: AbortController;
  observers: Set<LookupProgress>;
  preview?: Definition[];
  draft?: [VocabularyWord, SaveWord];
  result: Promise<Saved>;
}

const jobs = new Map<string, Job>();

interface Prefetch {
  key: string;
  version: number;
  expires: number;
  result: Promise<VocabularyWord | null | undefined>;
}

// Only the current PDF selection is speculative. A miss is useful briefly,
// but must never become a long-lived negative entry in the vocabulary cache.
let selection: Prefetch | undefined;

export function prefetchWord(uid: string, text: string, onMatch?: (word: VocabularyWord) => void) {
  const key = vocabularyKey(uid, text);
  const hit = cachedWord(key);
  if (hit) {
    onMatch?.(hit);
    return;
  }
  if (jobs.has(key)) return;
  const controller = new AbortController();
  const session = lookupSession();
  const cancel = () => controller.abort();
  session.addEventListener("abort", cancel, { once: true });
  const pending: Prefetch = {
    key,
    version: cacheRevision(),
    expires: Date.now() + 5000,
    result: checkWordExists(uid, text.trim().toLowerCase(), {
      readOnly: true,
      signal: controller.signal,
    }).catch(() => undefined).finally(() => session.removeEventListener("abort", cancel)),
  };
  selection = pending;
  void pending.result.then(word => {
    if (word && selection === pending && !controller.signal.aborted && pending.version === cacheRevision()) {
      rememberWord(word, pending.version);
      onMatch?.(word);
    }
  });
  return () => {
    // A click claims the read synchronously, before clearing the selection.
    if (selection === pending) {
      selection = undefined;
      cancel();
    }
  };
}

function takePrefetch(key: string) {
  if (selection?.key !== key) return;
  const pending = selection;
  selection = undefined;
  if (pending.version === cacheRevision() && pending.expires > Date.now()) return pending;
}

async function run(
  job: Job, uid: string, text: string, source: Source, session: AbortSignal, prefetch?: Prefetch,
): Promise<Saved> {
  const signal = job.controller.signal;
  signal.throwIfAborted();
  const version = cacheRevision();
  const word = text.toLowerCase();
  let existing = prefetch && await prefetch.result;
  signal.throwIfAborted();
  if (existing === undefined || prefetch?.version !== cacheRevision()) {
    existing = await checkWordExists(uid, word);
  }
  signal.throwIfAborted();
  if (existing) {
    rememberWord(existing, version);
    return { existingWord: existing, isNew: false };
  }

  const details = await generateWordDetails(text, signal, (definitions) => {
    job.preview = definitions;
    for (const observer of job.observers) observer.preview(definitions);
  });
  signal.throwIfAborted();
  if (!details?.definitions.length) throw new Error("無法取得 AI 生成的內容");

  const data = {
    word, userId: uid,
    ...(details.emoji && { emoji: details.emoji }),
    definitions: details.definitions,
    examples: details.examples,
    synonyms: details.synonyms ?? [],
    antonyms: details.antonyms ?? [],
    ...(source.sourceContext && { sourceContext: source.sourceContext.trim() }),
    ...(source.sourcePdfName && { sourcePdfName: source.sourcePdfName.trim() }),
    ...(source.sourcePage && { sourcePage: source.sourcePage }),
    tags: [],
  };
  const draft = { ...data, createdAt: new Date(), updatedAt: new Date(), reviewCount: 0 };
  let saving: Promise<Saved> | undefined;
  const persist = async () => {
    session.throwIfAborted();
    const added = await addVocabularyWord(data);
    session.throwIfAborted();
    const existingWord = added.word ?? { ...draft, id: added.id };
    rememberWord(existingWord, version);
    if (added.created) notifyAdded(existingWord);
    return { existingWord, isNew: added.created };
  };
  const save = () => {
    saving ??= persist().catch((error) => {
      saving = undefined;
      throw error;
    });
    return saving;
  };
  // Once validation finishes, dismissing a card must not cancel persistence.
  job.draft = [draft, save];
  for (const observer of job.observers) observer.ready(draft, save);
  return save();
}

export async function lookupWord(
  uid: string, text: string, source: Source = {}, signal: AbortSignal, progress?: LookupProgress,
): Promise<Saved> {
  signal.throwIfAborted();
  const key = vocabularyKey(uid, text);
  const hit = cachedWord(key);
  if (hit) return { existingWord: hit, isNew: false };

  const session = lookupSession();
  let job = jobs.get(key);
  if (!job || job.controller.signal.aborted) {
    const prefetch = takePrefetch(key);
    const current: Job = {
      controller: new AbortController(),
      observers: new Set(),
      result: Promise.resolve().then(() => run(current, uid, text, source, session, prefetch)).finally(() => {
        session.removeEventListener("abort", cancel);
        if (jobs.get(key) === current) jobs.delete(key);
      }),
    };
    const cancel = () => current.controller.abort();
    session.addEventListener("abort", cancel, { once: true });
    jobs.set(key, current);
    job = current;
  }
  // Each caller owns a subscription, even callers without a preview UI.
  const observer: LookupProgress = {
    preview: definitions => progress?.preview(definitions),
    ready: (draft, save) => progress?.ready(draft, save),
  };
  job.observers.add(observer);
  if (job.draft) observer.ready(...job.draft);
  else if (job.preview) observer.preview(job.preview);
  const detach = () => {
    job.observers.delete(observer);
    if (!job.observers.size && !job.draft) job.controller.abort();
  };
  signal.addEventListener("abort", detach, { once: true });
  try {
    const result = await job.result;
    signal.throwIfAborted();
    session.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", detach);
    detach();
  }
}
