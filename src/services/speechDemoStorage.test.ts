import { beforeEach, expect, it, vi } from "vitest";
import { deleteSpeechDemos, demoPath, readDemo, saveDemo } from "./speechDemoStorage";

const storage = vi.hoisted(() => ({
  list: vi.fn(), download: vi.fn(), upload: vi.fn(), remove: vi.fn(),
}));
vi.mock("../utils/supabaseClient", () => ({
  STORAGE_BUCKET: "ollie-reader",
  supabase: { storage: { from: () => storage } },
}));

beforeEach(() => vi.resetAllMocks());

it("isolates versions and users and fingerprints the complete ordered script", async () => {
  const path = await demoPath("u", "s", "One.\nTwo.");
  expect(path).toMatch(/^speech-practice\/u\/demos\/s\/[a-f0-9]{64}\.mp3$/);
  expect(await demoPath("u", "s", "One.\nTwo.")).toBe(path);
  expect(await demoPath("u", "s", "Two.\nOne.")).not.toBe(path);
  expect(await demoPath("u", "s2", "One.\nTwo.")).not.toBe(path);
  expect(await demoPath("u2", "s", "One.\nTwo.")).not.toBe(path);
});

it("downloads only an exact match and propagates storage errors", async () => {
  const signal = new AbortController().signal;
  const audio = new Blob(["mp3"], { type: "audio/mpeg" });
  storage.list.mockResolvedValueOnce({ data: [{ name: "other.mp3" }] })
    .mockResolvedValueOnce({ data: [{ name: "x.mp3" }] })
    .mockResolvedValueOnce({ error: new Error("denied") });
  storage.download.mockResolvedValue({ data: audio });
  expect(await readDemo("folder/x.mp3", signal)).toBeNull();
  expect(await readDemo("folder/x.mp3", signal)).toBe(audio);
  expect(storage.download).toHaveBeenCalledExactlyOnceWith("folder/x.mp3", expect.anything(), { signal, cache: "no-store" });
  await expect(readDemo("folder/x.mp3", signal)).rejects.toThrow("denied");
});

it("reserves overwrite for explicit regeneration and cleans only this version's demos", async () => {
  const path = await demoPath("u", "s", "Hello");
  const audio = new Blob(["mp3"], { type: "audio/mpeg" });
  storage.upload.mockResolvedValue({ error: null });
  for (const force of [false, true]) {
    await saveDemo(path, audio, force);
    expect(storage.upload).toHaveBeenLastCalledWith(path, audio, expect.objectContaining({ upsert: force }));
  }
  storage.list.mockResolvedValue({ data: [{ name: path.split("/").pop() }, { name: "other.mp3" }] });
  storage.remove.mockResolvedValue({ error: null, data: [{}] });
  await deleteSpeechDemos("u", "s");
  expect(storage.remove).toHaveBeenCalledExactlyOnceWith([path]);
});

it("preserves the original competition path and keeps all three styles separate", async () => {
  const path = await demoPath("u", "s", "Hello");
  const bytes = new TextEncoder().encode(JSON.stringify(["competition:marin:v2", "Hello"]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  expect(path).toContain(Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join(""));
  expect(await demoPath("u", "s", "Hello", "competition")).toBe(path);
  expect(new Set([path, await demoPath("u", "s", "Hello", "dramatic"),
    await demoPath("u", "s", "Hello", "natural")]).size).toBe(3);
});
