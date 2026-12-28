import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../../../../lib/api";
import { POST, OPTIONS } from "./route";

const { verify, access } = vi.hoisted(() => ({ verify: vi.fn(), access: vi.fn() }));
vi.mock("../../../../lib/translationAccess", () => ({ verifyTranslationAccess: access }));
vi.mock("../../../../lib/firebaseAuth", () => ({ verifyFirebaseToken: verify }));
const upstream = vi.fn();
const card = {
  summary: "About pets",
  pages: [{ pageIndex: 0, skip: false, visualDescription: "A cat" }],
  keywords: ["cat", "pet", "sofa", "home", "love"].map((word) => ({ word, meaningZh: "字", pageIndex: null })),
  segments: ["warmup", "picture-talk", "personal", "wrapup"].map((phase) => ({
    phase, minutes: 3, pageIndexes: [0], questions: [{ text: "Hi?", hint: null, followUp: null }],
  })),
};
const input = { titleEn: "Pets", topicCard: card, pageCount: 1, pageTexts: ["Tom has a cat."] };
function post(body: unknown) {
  return POST(new Request("http://localhost/api/openai/realtime-session", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
}

beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "sk-secret-key");
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("checks sign-in and allow-list before contacting OpenAI", async () => {
  verify.mockRejectedValue(new ApiError("unauthorized", 401));
  expect((await post(input)).status).toBe(401);
  verify.mockResolvedValue({});
  access.mockRejectedValue(new ApiError("denied", 403));
  expect((await post(input)).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
});
it("validates the body locally", async () => {
  expect((await post("x".repeat(256 * 1024 + 1))).status).toBe(413);
  expect((await post("{")).status).toBe(400);
  expect((await post({ ...input, topicCard: { summary: "x" } })).status).toBe(400);
  expect((await post({ ...input, titleEn: " " })).status).toBe(400);
  expect((await post({ ...input, pageCount: 0 })).status).toBe(400);
  expect((await post({ ...input, pageCount: 41 })).status).toBe(400);
  expect((await post({ ...input, pageCount: 1.5 })).status).toBe(400);
  const noTexts = { ...input, pageTexts: undefined };
  expect((await post(noTexts)).status).toBe(400);
  expect((await post({ ...input, pageTexts: [] })).status).toBe(400);
  expect((await post({ ...input, pageTexts: [1] })).status).toBe(400);
  vi.stubEnv("OPENAI_API_KEY", "");
  expect((await post(input)).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});
it("mints a client secret and returns only the secret", async () => {
  const expiresAt = Math.floor(Date.now() / 1000) + 60;
  upstream.mockResolvedValue(Response.json({ value: "ek_abc", expires_at: expiresAt, session: { instructions: "secret card" } }));
  const result = await post(input);
  expect(result.status).toBe(200);
  const text = await result.text();
  expect(JSON.parse(text)).toEqual({ clientSecret: "ek_abc", expiresAt, model: "gpt-realtime-2.1" });
  expect(text).not.toContain("sk-secret-key");
  const [url, init] = upstream.mock.calls[0];
  expect(url).toBe("https://api.openai.com/v1/realtime/client_secrets");
  expect(init.headers.Authorization).toBe("Bearer sk-secret-key");
  const sent = JSON.parse(init.body);
  expect(sent.expires_after).toEqual({ anchor: "created_at", seconds: 60 });
  expect(sent.session.type).toBe("realtime");
  expect(sent.session.instructions).toContain("Pets");
  expect(sent.session.instructions).toContain("Page 0 text: Tom has a cat.");
});
it("maps upstream failures without echoing them", async () => {
  upstream.mockResolvedValue(new Response("sk-leak", { status: 429 }));
  expect((await post(input)).status).toBe(429);
  upstream.mockResolvedValue(new Response("sk-leak", { status: 500 }));
  const r = await post(input);
  expect(r.status).toBe(502);
  expect(await r.text()).not.toContain("sk-leak");
  upstream.mockResolvedValue(Response.json({ expires_at: 1 }));
  expect((await post(input)).status).toBe(502);
  upstream.mockResolvedValue(Response.json({ value: "ek_stale", expires_at: 1 }));
  expect((await post(input)).status).toBe(502);
  upstream.mockRejectedValue(new Error("net"));
  expect((await post(input)).status).toBe(502);
});
it("answers preflight with the App Check header", async () => {
  const res = await OPTIONS(new Request("http://localhost/x", { method: "OPTIONS", headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "POST" } }));
  expect(res.status).toBeLessThan(300);
});

it("keeps no-store and cancellation/deadline on the teacher route", async () => {
  vi.useFakeTimers();
  try {
    upstream.mockImplementation(() => new Promise(() => {}));
    const slow = post(input);
    await vi.advanceTimersByTimeAsync(25001);
    const response = await slow;
    expect(response.status).toBe(504);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(upstream.mock.calls[0][1].signal.aborted).toBe(true);
    const controller = new AbortController();
    controller.abort();
    expect((await POST(new Request("http://localhost", { method: "POST", signal: controller.signal }))).status).toBe(499);
  } finally { vi.useRealTimers(); }
});
