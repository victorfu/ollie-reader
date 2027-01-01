// The object path already scopes the MP3 to the account, script, style and content.
const CACHE = "ollie-speech-demos-v1";
const LIMITS = { script: 32, clip: 256 };
export type DemoKind = keyof typeof LIMITS;
export interface LocalDemo {
  audio: Blob;
  pending?: "create" | "replace";
}
const fallback = {
  script: new Map<string, LocalDemo>(),
  clip: new Map<string, LocalDemo>(),
};
const url = (path: string) => new URL("/__speech_demos__/" + encodeURIComponent(path), location.origin).href;

export async function localDemo(path: string): Promise<LocalDemo | null> {
  const memory = fallback.script.get(path) ?? fallback.clip.get(path);
  if (memory) return memory;
  try {
    const cache = await caches.open(CACHE);
    const response = await cache.match(url(path)) ?? await cache.match(url(path) + "?clip");
    if (!response) return null;
    const audio = await response.blob();
    if (!audio.size || audio.type.split(";")[0] !== "audio/mpeg") return null;
    const pending = response.headers.get("X-Pending-Upload");
    return { audio, pending: pending === "create" || pending === "replace" ? pending : undefined };
  } catch {
    return null;
  }
}

export async function cacheDemo(path: string, entry: LocalDemo, kind: DemoKind) {
  const clip = kind === "clip";
  const limit = LIMITS[kind];
  fallback.script.delete(path);
  fallback.clip.delete(path);
  try {
    const cache = await caches.open(CACHE);
    const headers = new Headers({ "Content-Type": "audio/mpeg" });
    if (entry.pending) headers.set("X-Pending-Upload", entry.pending);
    // Single-sentence scripts and clips have the same object path. Keep only
    // one copy, while preventing a long script from evicting complete demos.
    const key = url(path);
    await cache.put(clip ? key + "?clip" : key, new Response(entry.audio, { headers }));
    await cache.delete(clip ? key : key + "?clip");
    const keys = (await cache.keys()).filter(request => request.url.endsWith("?clip") === clip);
    for (const old of keys.slice(0, -limit)) await cache.delete(old);
  } catch {
    // Private browsing and quota limits must not turn a playable MP3 into an error.
    const memory = fallback[kind];
    memory.set(path, entry);
    if (memory.size > limit) memory.delete(memory.keys().next().value!);
  }
}

export async function removeLocalDemo(path: string) {
  fallback.script.delete(path);
  fallback.clip.delete(path);
  try {
    const cache = await caches.open(CACHE);
    await cache.delete(url(path));
    await cache.delete(url(path) + "?clip");
  } catch {
    // Storage may be unavailable.
  }
}

export async function removeLocalDemos(folder: string) {
  const prefix = folder + "/";
  for (const memory of Object.values(fallback)) {
    for (const key of memory.keys()) if (key.startsWith(prefix)) memory.delete(key);
  }
  try {
    const cache = await caches.open(CACHE);
    for (const key of await cache.keys()) if (key.url.startsWith(url(prefix))) await cache.delete(key);
  } catch {
    // Storage may be unavailable.
  }
}

// Serialize by MP3 path across tabs where supported. Each waiter rechecks the
// cache and has its own cancellation signal, independent of the previous owner.
const queued = new Map<string, Promise<void>>();
export async function withDemoLock<T>(path: string, signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  if (navigator.locks) return navigator.locks.request(CACHE + path, { signal }, run);
  const previous = queued.get(path);
  let release!: () => void;
  const turn = new Promise<void>(resolve => { release = resolve; });
  queued.set(path, turn);
  try {
    await previous;
    signal.throwIfAborted();
    return await run();
  } finally {
    release();
    if (queued.get(path) === turn) queued.delete(path);
  }
}
