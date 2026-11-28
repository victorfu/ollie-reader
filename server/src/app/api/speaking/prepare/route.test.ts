import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../../../../lib/api";
import { topicCardJsonSchema } from "../../../../shared/speakingLesson";
import { POST, OPTIONS } from "./route";

const { verify, access } = vi.hoisted(() => ({ verify: vi.fn(), access: vi.fn() }));
vi.mock("../../../../lib/translationAccess", () => ({ verifyTranslationAccess: access }));
vi.mock("../../../../lib/firebaseAuth", () => ({ verifyFirebaseToken: verify }));
const upstream = vi.fn();
const img = "data:image/webp;base64,AAAA";
const input = {
  titleEn: "Pets", titleZh: "寵物", category: "regular",
  pages: [{ pageIndex: 0, text: "Hello", imageDataUrl: img }, { pageIndex: 1, text: "A cat" }],
};
const card = {
  summary: "About pets",
  pages: [
    { pageIndex: 0, skip: true, visualDescription: "Title page" },
    { pageIndex: 1, skip: false, visualDescription: "A cat on a sofa" },
  ],
  keywords: [
    { word: "cat", meaningZh: "貓", pageIndex: 1 }, { word: "pet", meaningZh: "寵物", pageIndex: null },
    { word: "sofa", meaningZh: "沙發", pageIndex: 1 }, { word: "home", meaningZh: "家", pageIndex: null },
    { word: "love", meaningZh: "愛", pageIndex: null },
  ],
  segments: [
    ["warmup", 3], ["picture-talk", 10], ["personal", 9], ["wrapup", 3],
  ].map(([phase, minutes]) => ({
    phase, minutes, pageIndexes: [1],
    questions: [{ text: "What do you see?", hint: "I see...", followUp: null }],
  })),
};
const reply = (payload: unknown) => Response.json({ status: "completed", output: [
  { type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] },
] });
function post(body: unknown) {
  return POST(new Request("http://localhost/api/speaking/prepare", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
}

beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "dummy");
  vi.stubEnv("OPENAI_SPEAKING_PREP_MODEL", "prep-model");
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("checks sign-in before contacting OpenAI", async () => {
  verify.mockRejectedValue(new ApiError("unauthorized", 401));
  expect((await post(input)).status).toBe(401);
  expect(upstream).not.toHaveBeenCalled();
});
it("rejects users outside the allow-list", async () => {
  access.mockRejectedValue(new ApiError("denied", 403));
  expect((await post(input)).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
});
it("validates the body locally", async () => {
  expect((await post("x".repeat(4_000_001))).status).toBe(413);
  expect((await post({ ...input, pages: [] })).status).toBe(400);
  const many = Array.from({ length: 41 }, (_, pageIndex) => ({ pageIndex, text: "t" }));
  expect((await post({ ...input, pages: many })).status).toBe(400);
  expect((await post({ ...input, pages: [{ pageIndex: 0, text: "a", imageDataUrl: "https://x/y.png" }] })).status).toBe(400);
  expect((await post({ ...input, pages: [{ pageIndex: 0, text: "a", imageDataUrl: "data:image/png;base64,AA" }] })).status).toBe(400);
  expect((await post({ ...input, category: "bogus" })).status).toBe(400);
  expect((await post({ ...input, titleEn: " " })).status).toBe(400);
  expect((await post({ ...input, pages: [{ pageIndex: 0, text: "a" }, { pageIndex: 0, text: "b" }] })).status).toBe(400);
  expect((await post({ ...input, pages: [{ pageIndex: 1, text: "a" }] })).status).toBe(400);
  vi.stubEnv("OPENAI_API_KEY", "");
  expect((await post(input)).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});
it("sends text + images to the Responses API with the strict schema and returns the parsed card", async () => {
  upstream.mockResolvedValue(reply(card));
  const result = await post(input);
  expect(result.status).toBe(200);
  const json = await result.json();
  expect(json.model).toBe("prep-model");
  expect(json.topicCard.summary).toBe("About pets");
  expect(json.topicCard.segments).toHaveLength(4);
  expect(upstream.mock.calls[0][0]).toBe("https://api.openai.com/v1/responses");
  const sent = JSON.parse(upstream.mock.calls[0][1].body);
  expect(sent).toMatchObject({
    model: "prep-model", store: false,
    text: { format: { type: "json_schema", name: "topic_card", strict: true, schema: topicCardJsonSchema } },
  });
  const parts = sent.input.flatMap((m: { content: unknown[] }) => m.content);
  expect(parts).toContainEqual({ type: "input_image", image_url: img });
  expect(parts.some((p: { type: string }) => p.type === "input_text")).toBe(true);
});
it("defaults the model when the env var is blank", async () => {
  vi.stubEnv("OPENAI_SPEAKING_PREP_MODEL", " ");
  upstream.mockResolvedValue(reply(card));
  expect((await (await post(input)).json()).model).toBe("gpt-6-luna");
});
it("returns 502 when the output fails validation, is incomplete, or refused", async () => {
  upstream.mockResolvedValueOnce(reply({ ...card, segments: [] }));
  expect((await post(input)).status).toBe(502);
  upstream.mockResolvedValueOnce(Response.json({ status: "incomplete", output: [] }));
  expect((await post(input)).status).toBe(502);
  upstream.mockResolvedValueOnce(Response.json({ status: "completed", output: [
    { type: "message", content: [{ type: "refusal", refusal: "no" }] },
  ] }));
  expect((await post(input)).status).toBe(502);
  upstream.mockResolvedValueOnce(new Response("{not json", { status: 200 }));
  expect((await post(input)).status).toBe(502);
});
it("maps OpenAI 429 to 429 without leaking details", async () => {
  upstream.mockResolvedValue(new Response("private details", { status: 429 }));
  const result = await post(input);
  expect(result.status).toBe(429);
  expect(await result.text()).not.toContain("private details");
});
it("allows preflights with App Check", async () => {
  const result = await OPTIONS(new Request("http://localhost", { method: "OPTIONS", headers: {
    Origin: "http://localhost:5173", "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "Authorization,Content-Type,X-Firebase-AppCheck",
  } }));
  expect(result.status).toBe(204);
  expect(result.headers.get("Access-Control-Allow-Headers")).toContain("X-Firebase-AppCheck");
});
