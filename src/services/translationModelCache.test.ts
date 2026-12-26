import { beforeEach, expect, it, vi } from "vitest";
import { cachedModel, changedModel, clearTranslationModel } from "./translationModelCache";

beforeEach(clearTranslationModel);

it("coalesces reads including a null Gemini preference, expires and switches accounts", async () => {
  const load = vi.fn(async () => null);
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    await Promise.all([cachedModel("a", load), cachedModel("a", load)]);
    await cachedModel("a", load);
    expect(load).toHaveBeenCalledOnce();
    now.mockReturnValue(300_000);
    await cachedModel("a", load);
    await cachedModel("b", load);
    expect(load).toHaveBeenCalledTimes(3);
  } finally {
    now.mockRestore();
  }
});

it("does not keep failures or let a stale read overwrite a model change", async () => {
  await expect(cachedModel("a", async () => { throw new Error("offline"); })).rejects.toThrow("offline");
  const previous = cachedModel("a", async () => "old");
  changedModel("a", "new");
  expect(await previous).toBe("new");
  expect(await cachedModel("a", async () => "old")).toBe("new");
  clearTranslationModel();
  expect(await cachedModel("a", async () => null)).toBeNull();
});
