import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildBuddyConfig } from "../../../../lib/englishBuddy";
import { OPTIONS as teacherOptions, POST as teacherPost } from "../realtime-session/route";
import { POST, OPTIONS } from "./route";

const verify = vi.hoisted(() => vi.fn());
vi.mock("firebase-admin/app", () => ({ getApps: () => [], initializeApp: () => ({}) }));
vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken: verify }) }));
const fetcher = vi.fn();
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const id = "abcdefghijklmnop".repeat(2);
const origin = "chrome-extension://" + id;
const request = (body = '{"version":1}', source = origin, extra: Record<string, string> = {}, signal?: AbortSignal) =>
  new Request("http://localhost/api/openai/english-buddy-session", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer firebase",
      ...(source ? { Origin: source } : {}), ...extra }, body, signal,
  });
const send = () => POST(request());

beforeEach(() => {
  vi.stubEnv("FIREBASE_PROJECT_ID", "demo");
  vi.stubEnv("ENGLISH_BUDDY_ENABLED", "true");
  vi.stubEnv("ENGLISH_BUDDY_EXTENSION_IDS", id);
  vi.stubEnv("OPENAI_API_KEY", "test-server-only");
  verify.mockResolvedValue({ uid: crypto.randomUUID(), email_verified: true, email: "user@example.org", aud: "demo" });
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockImplementation(async (url: string) => url.startsWith("https://firestore.")
    ? new Response(null) : Response.json({ value: "ek_temp", expires_at: expiresAt, session: { private: true } }));
});
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each(["", "null", "https://ollie-reader.web.app", origin + "/", origin + ".evil", origin.toUpperCase(),
  origin.slice(0, -1), "chrome-extension://" + "p".repeat(32)])("rejects non-exact origin %s", async source => {
  for (const fn of [OPTIONS, POST]) {
    const r = await fn(request(undefined, source));
    expect(r.status).toBe(403);
    expect(r.headers.has("access-control-allow-origin")).toBe(false);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("vary")).toBe("Origin");
  }
  expect(verify).not.toHaveBeenCalled();
});
it("scopes preflight to Buddy, methods and headers", async () => {
  const preflight = (method: string, headers: string) => OPTIONS(new Request("http://localhost", {
    method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": method, "Access-Control-Request-Headers": headers },
  }));
  expect((await preflight("POST", "authorization,Content-Type,X-Firebase-AppCheck")).status).toBe(204);
  expect((await preflight("GET", "authorization")).status).toBe(403);
  expect((await preflight("POST", "cookie")).status).toBe(403);
  expect((await teacherOptions(request())).status).toBe(403);
  expect((await teacherPost(request())).status).toBe(403);
});
it("forwards App Check, pins a text-only mini session and returns the shared contract", async () => {
  vi.stubEnv("OPENAI_REALTIME_MODEL", "unrelated");
  const r = await POST(request(undefined, origin, { "X-Firebase-AppCheck": "proof" }));
  expect(r.headers.get("access-control-allow-origin")).toBe(origin);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(await r.json()).toEqual({ clientSecret: "ek_temp", expiresAt, model: "gpt-realtime-2.1-mini" });
  expect(fetcher.mock.calls[0][1].headers.get("X-Firebase-AppCheck")).toBe("proof");
  const body = JSON.parse(fetcher.mock.calls[1][1].body);
  expect(body).toEqual({ expires_after: { anchor: "created_at", seconds: 60 }, session: buildBuddyConfig() });
  expect(body.session.output_modalities).toEqual(["text"]);
  expect(body.session.audio.input.turn_detection).toMatchObject({ type: "server_vad", silence_duration_ms: 400, create_response: true });
  expect(body.session.audio.input.transcription).toBeUndefined();
  expect(body.session.tools).toBeUndefined();
  expect(body.session.audio.output).toBeUndefined();
  expect(body.session.instructions).toContain("R1|");
  vi.stubEnv("OPENAI_ENGLISH_BUDDY_MODEL", "custom");
  expect(buildBuddyConfig().model).toBe("custom");
});
it.each(["{}", "{", "null", "[]", '{"version":2}', ...["voice","model","prompt","tools"].map(k =>
  JSON.stringify({ version: 1, [k]: "other" }))])("rejects overrides and malformed JSON %s", async body => {
  expect((await POST(request(body))).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
it("returns 401 on Firebase token rejection only for Buddy and keeps SDK details private", async () => {
  verify.mockRejectedValue(new Error("private diagnostic"));
  const result = await send();
  expect(result.status).toBe(401);
  expect(await result.text()).not.toContain("private diagnostic");
  expect((await teacherPost(request(undefined, "http://localhost:5173"))).status).toBe(403);
  expect(verify).toHaveBeenCalledTimes(2);
  expect(fetcher).not.toHaveBeenCalled();
});
it("requires enabled, sign-in and verified email before access", async () => {
  expect((await POST(request("x".repeat(129)))).status).toBe(413);
  expect((await POST(request("", origin, { "Content-Type": "text/plain" }))).status).toBe(415);
  expect((await POST(request(undefined, origin, { Authorization: "" }))).status).toBe(401);
  verify.mockResolvedValueOnce({ email_verified: false });
  expect((await send()).status).toBe(403);
  vi.stubEnv("ENGLISH_BUDDY_ENABLED", "");
  expect((await send()).status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([403, 404])("preserves App Check / allow-list refusal %s", async status => {
  fetcher.mockResolvedValueOnce(new Response(null, { status }));
  expect((await send()).status).toBe(403);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("does not issue without a key, sanitizes upstream errors", async () => {
  vi.stubEnv("OPENAI_API_KEY", "");
  expect((await send()).status).toBe(503);
  vi.stubEnv("OPENAI_API_KEY", "server");
  for (const status of [429, 500, 200]) {
    fetcher.mockResolvedValueOnce(new Response(null)).mockResolvedValueOnce(new Response("private", { status }));
    const r = await send();
    expect(r.status).toBe(status === 429 ? 429 : 502);
    expect(await r.text()).not.toContain("private");
  }
});
it("limits per uid and resets after a minute", async () => {
  vi.useFakeTimers();
  for (let i = 0; i < 5; i++) expect((await send()).status).toBe(200);
  expect((await send()).status).toBe(429);
  verify.mockResolvedValueOnce({ uid: "other", email_verified: true, email: "other@example.org", aud: "demo" });
  expect((await send()).status).toBe(200);
  vi.advanceTimersByTime(60001);
  expect((await send()).status).toBe(200);
});
it("aborts hanging upstream work on cancellation and deadline", async () => {
  vi.useFakeTimers();
  for (const abort of [true, false]) {
    const started = Promise.withResolvers<AbortSignal>();
    fetcher.mockResolvedValueOnce(new Response(null)).mockImplementationOnce((_, init) => {
      started.resolve(init.signal);
      return new Promise(() => {});
    });
    const ac = new AbortController();
    const response = POST(request(undefined, origin, {}, ac.signal));
    const upstream = await started.promise;
    if (abort) ac.abort();
    else vi.advanceTimersByTime(25001);
    expect((await response).status).toBe(abort ? 499 : 504);
    expect(upstream.aborted).toBe(true);
  }
});
