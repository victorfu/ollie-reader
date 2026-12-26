import { expect, it, vi } from "vitest";
import { generateWordDetails } from "./aiService";
import { apiFetch } from "../utils/apiUtil";

vi.mock("./translationPreferences", () => ({ readTranslationModel: async () => "test" }));
vi.mock("./geminiClient", () => ({ generateGeminiContent: vi.fn() }));
vi.mock("../utils/apiUtil", () => ({ apiFetch: vi.fn() }));

const definition = { definitionChinese: '說「"好"」', partOfSpeech: "verb", definition: "say yes" };
const word = { definitions: [definition], examples: [{ sentence: "Say yes." }] };

function stream(text: string, done = true) {
  const lines = Array.from(text, delta => JSON.stringify({ delta }) + "\n").join("");
  const bytes = new TextEncoder().encode(lines + (done ? '{"done":true}\n' : ""));
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    },
  }), { headers: { "Content-Type": "application/x-ndjson" } });
}

it("shows escaped Chinese text first, then the English definition, in one request", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(stream(JSON.stringify(word)));
  const preview = vi.fn();
  expect(await generateWordDetails("yes", undefined, preview)).toEqual(word);
  expect(preview.mock.calls[0][0][0]).toMatchObject({ definitionChinese: definition.definitionChinese, definition: "" });
  expect(preview).toHaveBeenLastCalledWith(word.definitions);
  expect(apiFetch).toHaveBeenCalledOnce();
  expect(apiFetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    includeAuthToken: true, includeAppCheckToken: true, body: expect.stringContaining('"stream":true'),
  }));
});

it("never accepts truncated streams, malformed entries or missing examples", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(stream(JSON.stringify(word), false));
  await expect(generateWordDetails("yes", undefined, vi.fn())).rejects.toThrow();
  for (const value of [{ definitions: [{}] }, { ...word, examples: [] }]) {
    vi.mocked(apiFetch).mockResolvedValueOnce(stream(JSON.stringify(value)));
    expect(await generateWordDetails("yes", undefined, vi.fn())).toBeNull();
  }
});

it("accepts the non-streaming server response during rollout", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ text: JSON.stringify(word) }));
  expect(await generateWordDetails("yes", undefined, vi.fn())).toEqual(word);
});
