let cached: { uid: string; model: string | null; expires: number } | undefined;
let pending: { uid: string; promise: Promise<string | null> } | undefined;
let version = 0;
export const modelVersion = () => version;

export function clearTranslationModel() {
  version++;
  cached = undefined;
  pending = undefined;
}

export function rememberModel(uid: string, model: string | null, expected: number) {
  if (version !== expected) return;
  cached = { uid, model, expires: Date.now() + 300_000 };
}

export function changedModel(uid: string, model: string | null) {
  clearTranslationModel();
  rememberModel(uid, model, version);
}

export async function cachedModel(uid: string, load: () => Promise<string | null>) {
  if (cached?.uid === uid && cached.expires > Date.now()) return cached.model;
  if (pending?.uid === uid) return pending.promise;
  const expected = version;
  const promise = load().then((model) => {
    if (expected !== version) {
      if (cached?.uid === uid) return cached.model;
      throw new Error("Translation settings changed");
    }
    rememberModel(uid, model, expected);
    return model;
  }).finally(() => {
    if (pending?.promise === promise) pending = undefined;
  });
  pending = { uid, promise };
  return promise;
}
