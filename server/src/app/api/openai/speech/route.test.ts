import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../../../../lib/api";
import { OPTIONS, POST } from "./route";

const { verify, access, speech } = vi.hoisted(() => ({
  verify: vi.fn(), access: vi.fn(), speech: vi.fn(),
}));
vi.mock("../../../../lib/firebaseAuth", () => ({ verifyFirebaseToken: verify }));
vi.mock("../../../../lib/translationAccess", () => ({ verifyTranslationAccess: access }));
vi.mock("../../../../lib/openaiSpeech", () => ({ openaiSpeech: speech }));

const url = "http://localhost/api/openai/speech";
function post(text: string, style?: string) {
  return POST(new Request(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, style }),
  }));
}

afterEach(() => vi.resetAllMocks());

it("checks identity and account access before paid synthesis", async () => {
  verify.mockRejectedValueOnce(new ApiError("unauthorized", 401));
  expect((await post("Hello")).status).toBe(401);
  access.mockRejectedValueOnce(new ApiError("denied", 403));
  expect((await post("Hello")).status).toBe(403);
  expect(speech).not.toHaveBeenCalled();
});

it("rejects empty and oversized text before synthesis", async () => {
  expect((await post("  ")).status).toBe(400);
  expect((await post("a".repeat(1001))).status).toBe(413);
  expect(speech).not.toHaveBeenCalled();
});

it("allows the authenticated web client to receive a WAV", async () => {
  const preflight = await OPTIONS(new Request(url, {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type,x-firebase-appcheck",
    },
  }));
  expect(preflight.status).toBe(204);
  speech.mockResolvedValueOnce(new Uint8Array([1, 2]));
  const response = await post(" Hello ");
  expect(speech).toHaveBeenCalledWith("Hello", expect.any(AbortSignal));
  expect(response.headers.get("Content-Type")).toBe("audio/wav");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.bytes()).toEqual(new Uint8Array([1, 2]));
});

it("only permits the fixed competition style for authorized users", async () => {
  expect((await post("Hello", "custom instructions")).status).toBe(400);
  access.mockRejectedValueOnce(new ApiError("denied", 403));
  expect((await post("Hello", "competition")).status).toBe(403);
  expect(speech).not.toHaveBeenCalled();
  speech.mockResolvedValueOnce(new Uint8Array([1, 2]));
  expect((await post("Hello", "competition")).status).toBe(200);
  expect(speech).toHaveBeenCalledWith("Hello", expect.any(AbortSignal), "competition");
});

it("checks access before allowing dramatic speech", async () => {
  access.mockRejectedValueOnce(new ApiError("denied", 403));
  expect((await post("Warning!", "dramatic")).status).toBe(403);
  expect(speech).not.toHaveBeenCalled();
  speech.mockResolvedValueOnce(new Uint8Array([1, 2]));
  expect((await post("Warning!", "dramatic")).status).toBe(200);
  expect(speech).toHaveBeenCalledWith("Warning!", expect.any(AbortSignal), "dramatic");
});
