import { removeLocalDemos } from "./speechDemoCache";
import type { SpeechStyle } from "../types/sentencePractice";
import { supabase, STORAGE_BUCKET } from "../utils/supabaseClient";

// Bump the version when the server's delivery instructions change, so demos
// made with the old ones are not served from the cache or storage.
export const DEMO_PROFILE: Record<SpeechStyle, string> = {
  competition: "competition:marin:v2",
  dramatic: "dramatic:marin:v1",
  natural: "natural:marin:v1",
};

function demoFolder(userId: string, speechId: string) {
  if (![userId, speechId].every(id => id && !/[\\/]/.test(id) && id !== "." && id !== "..")) {
    throw new Error("Invalid speech owner or version");
  }
  return `speech-practice/${userId}/demos/${speechId}`;
}

// The title and download date do not affect what the listener hears.
export async function demoPath(userId: string, speechId: string, text: string, style: SpeechStyle = "competition") {
  const bytes = new TextEncoder().encode(JSON.stringify([DEMO_PROFILE[style], text]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return `${demoFolder(userId, speechId)}/${hash}.mp3`;
}

export async function hasDemo(path: string, signal: AbortSignal) {
  const storage = supabase.storage.from(STORAGE_BUCKET);
  const split = path.lastIndexOf("/");
  const name = path.slice(split + 1);
  // Only a successful lookup with no matching object is a cache miss.
  // Connectivity or permission errors should never trigger paid synthesis.
  const listing = await storage.list(path.slice(0, split), { search: name }, { signal });
  signal.throwIfAborted();
  if (listing.error) throw listing.error;
  return listing.data.some(file => file.name === name);
}

export async function readDemo(path: string, signal: AbortSignal, onDownload?: () => void) {
  if (!await hasDemo(path, signal)) return null;
  signal.throwIfAborted();
  onDownload?.();
  const storage = supabase.storage.from(STORAGE_BUCKET);

  const { data, error } = await storage.download(
    path, { cacheNonce: crypto.randomUUID() }, { signal, cache: "no-store" },
  );
  signal.throwIfAborted();
  if (error) throw error;
  if (!data.size || data.type.split(";")[0] !== "audio/mpeg") throw new Error("Invalid stored MP3");
  return data;
}

export async function saveDemo(path: string, audio: Blob, force: boolean) {
  // Replace in one upload only after synthesis and encoding have succeeded.
  const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, audio, {
    contentType: "audio/mpeg", cacheControl: "0", upsert: force,
  });
  if (error) throw error;
}

export async function deleteSpeechDemos(userId: string, speechId: string) {
  const storage = supabase.storage.from(STORAGE_BUCKET);
  const folder = demoFolder(userId, speechId);
  await removeLocalDemos(folder);
  for (;;) {
    const { data, error } = await storage.list(folder, { limit: 100 });
    if (error) throw error;
    const paths = data.filter(file => /^[a-f0-9]{64}\.mp3$/.test(file.name))
      .map(file => `${folder}/${file.name}`);
    if (!paths.length) return;
    const removed = await storage.remove(paths);
    if (removed.error) throw removed.error;
    if (data.length < 100 || !removed.data.length) return;
  }
}
