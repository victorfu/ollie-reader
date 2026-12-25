import { beforeEach, expect, it, vi } from "vitest";
import { API_BASE_URL } from "../constants/api";
import { requestShadowingFeedback } from "./shadowingFeedback";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("../utils/apiUtil", () => mocks);

const feedback = {
  status: "ok", heard: "Would you try it?", praise: "語調很自然。",
  tips: [{ focus: "try", advice: "試試看把尾音唸清楚。" }], model: "gpt-audio-1.5",
};
const demo = new Blob(["demo"], { type: "audio/wav" });
const recording = new Blob(["recording!"], { type: "audio/wav" });
const request = (signal = new AbortController().signal) =>
  requestShadowingFeedback("Would you try it?", demo, recording, signal);

beforeEach(() => vi.resetAllMocks());

it("posts the sentence and both recordings with auth and returns the feedback", async () => {
  mocks.apiFetch.mockResolvedValue(Response.json(feedback));
  const { signal } = new AbortController();
  await expect(request(signal)).resolves.toEqual(feedback);
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
  const [url, options] = mocks.apiFetch.mock.calls[0];
  expect(url).toBe(`${API_BASE_URL}/api/openai/shadowing`);
  expect(options).toMatchObject({ method: "POST", includeAuthToken: true, includeAppCheckToken: true, signal });
  // The browser must set the multipart boundary itself.
  expect(options.headers).toBeUndefined();
  expect(options.body).toBeInstanceOf(FormData);
  expect(options.body.get("text")).toBe("Would you try it?");
  expect(options.body.get("demo").size).toBe(demo.size);
  expect(options.body.get("recording").size).toBe(recording.size);
});

it("accepts an unclear result without praise or tips", async () => {
  const unclear = { ...feedback, status: "unclear", heard: "", praise: "", tips: [] };
  mocks.apiFetch.mockResolvedValue(Response.json(unclear));
  await expect(request()).resolves.toEqual(unclear);
});

it("rejects with the server's detail", async () => {
  mocks.apiFetch.mockResolvedValue(Response.json({ detail: "錄音太短，請再試一次" }, { status: 400 }));
  await expect(request()).rejects.toThrow("錄音太短，請再試一次");
});

it("reports the status when an error has no JSON body", async () => {
  mocks.apiFetch.mockResolvedValue(new Response("gateway", { status: 502 }));
  await expect(request()).rejects.toThrow("502");
});

it.each([
  ["not JSON", "oops"],
  ["null", null],
  ["missing status", { ...feedback, status: undefined }],
  ["unknown status", { ...feedback, status: "great" }],
  ["missing heard", { ...feedback, heard: undefined }],
  ["missing praise", { ...feedback, praise: undefined }],
  ["missing tips", { ...feedback, tips: undefined }],
  ["malformed tip", { ...feedback, tips: [{ focus: "try" }] }],
  ["null tip", { ...feedback, tips: [null] }],
  ["missing model", { ...feedback, model: undefined }],
])("rejects an untrusted payload: %s", async (_, payload) => {
  mocks.apiFetch.mockResolvedValue(
    payload === "oops" ? new Response("oops") : Response.json(payload));
  await expect(request()).rejects.toThrow("Invalid shadowing feedback");
});
