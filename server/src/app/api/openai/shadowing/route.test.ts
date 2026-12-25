import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../../../../lib/api";
import { OPTIONS, POST } from "./route";

const { verify, access, feedback } = vi.hoisted(() => ({
  verify: vi.fn(), access: vi.fn(), feedback: vi.fn(),
}));
vi.mock("../../../../lib/firebaseAuth", () => ({ verifyFirebaseToken: verify }));
vi.mock("../../../../lib/translationAccess", () => ({ verifyTranslationAccess: access }));
vi.mock("../../../../lib/openaiShadowing", async () => ({
  ...await vi.importActual<typeof import("../../../../lib/openaiShadowing")>("../../../../lib/openaiShadowing"),
  shadowingFeedback: feedback,
}));

const url = "http://localhost/api/openai/shadowing";

function wav(seconds: number): Uint8Array<ArrayBuffer> {
  const data = Math.round(seconds * 16_000) * 2;
  const bytes = Buffer.alloc(44 + data);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(36 + data, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16_000, 24);
  bytes.writeUInt32LE(32_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(data, 40);
  return new Uint8Array(bytes);
}

type Fields = { text?: string; demo?: Uint8Array<ArrayBuffer> | string; recording?: Uint8Array<ArrayBuffer> | string };

function post(overrides: Fields = {}, origin?: string) {
  const fields: Fields = { text: "Good morning!", demo: wav(1), recording: wav(1), ...overrides };
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (typeof value === "string") body.set(name, value);
    else body.set(name, new Blob([value], { type: "audio/wav" }), `${name}.wav`);
  }
  return POST(new Request(url, { method: "POST", headers: origin ? { Origin: origin } : {}, body }));
}

async function expectRejected(response: Promise<Response>, status: number) {
  expect((await response).status).toBe(status);
  expect(feedback).not.toHaveBeenCalled();
}

afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

it("checks identity and account access before the paid request", async () => {
  verify.mockRejectedValueOnce(new ApiError("unauthorized", 401));
  await expectRejected(post(), 401);
  expect(access).not.toHaveBeenCalled();
  access.mockRejectedValueOnce(new ApiError("denied", 403));
  await expectRejected(post(), 403);
});

it("requires multipart form data", async () => {
  await expectRejected(POST(new Request(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  })), 415);
});

it("rejects a malformed multipart body", async () => {
  await expectRejected(POST(new Request(url, {
    method: "POST", headers: { "Content-Type": "multipart/form-data; boundary=x" }, body: "garbage",
  })), 400);
});

it.each<[string, Fields, number]>([
  ["missing text", { text: undefined }, 400],
  ["blank text", { text: "  " }, 400],
  ["text over 300 characters", { text: "a".repeat(301) }, 413],
  ["missing demo", { demo: undefined }, 400],
  ["missing recording", { recording: undefined }, 400],
  ["a string instead of a recording file", { recording: "audio" }, 400],
  ["a non-WAV file", { recording: new Uint8Array(100) }, 400],
  ["a 0.4 s recording", { recording: wav(0.4) }, 400],
  ["an empty demo", { demo: wav(0) }, 400],
  ["a 0.4 s demo", { demo: wav(0.4) }, 400],
  ["a 32 s recording", { recording: wav(32) }, 413],
  ["a 46 s demo", { demo: wav(46) }, 413],
  ["a body over 3,500,000 bytes", { recording: new Uint8Array(3_500_000) }, 413],
])("rejects %s before checking access", async (_name, fields, status) => {
  await expectRejected(post(fields), status);
  expect(access).not.toHaveBeenCalled();
});

it("returns the library's advice with CORS headers", async () => {
  const advice = {
    status: "ok", heard: "Good morning", praise: "很棒",
    tips: [{ focus: "morning", advice: "試試看" }], model: "gpt-audio-1.5",
  };
  feedback.mockResolvedValueOnce(advice);
  const response = await post(
    { text: " Good morning! ", demo: wav(45), recording: wav(0.5) }, "http://localhost:5173",
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(advice);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(feedback).toHaveBeenCalledWith(
    { text: "Good morning!", demo: wav(45), recording: wav(0.5) }, expect.any(AbortSignal),
  );
});

it("gives up after 25 seconds", async () => {
  vi.useFakeTimers();
  verify.mockReturnValueOnce(new Promise(() => {}));
  const pending = post();
  await vi.advanceTimersByTimeAsync(25_000);
  const response = await pending;
  expect(response.status).toBe(504);
  expect(await response.json()).toEqual({ detail: "教練聆聽逾時，請稍後再試" });
});

it("allows the App Check header in preflight", async () => {
  const response = await OPTIONS(new Request(url, {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type,x-firebase-appcheck",
    },
  }));
  expect(response.status).toBe(204);
  expect(response.headers.get("Access-Control-Allow-Headers")).toContain("X-Firebase-AppCheck");
});
