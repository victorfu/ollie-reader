import { beforeAll, expect, it } from "vitest";
import { loadDictionary, quickMeaning } from "./quickDictionary";

beforeAll(async () => {
  await Promise.all([loadDictionary(true), loadDictionary(false)]);
});

it.each([
  ["Smiles", "smile", "微笑"], ["running", "run", "跑"], ["went", "go", "去"],
  ["children", "child", "兒童"], ["better", "good", "好"], ["schoolbag", "schoolbag", "書包"],
])("finds %s in both offline dictionaries", (text, base, meaning) => {
  expect(quickMeaning(text, true)).toMatchObject({ base, meaning: expect.stringContaining(meaning) });
  expect(quickMeaning(text, false)?.base).toBe(base);
  expect(quickMeaning(text, false)?.meaning).not.toMatch(/\p{Script=Han}/u);
});

it("does not invent definitions or read prototype properties", () => {
  expect(quickMeaning("zxyxzzzz", true)).toBeUndefined();
  expect(quickMeaning("__proto__", false)).toBeUndefined();
});
