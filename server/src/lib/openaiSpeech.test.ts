import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openaiSpeech } from "./openaiSpeech";

const socket = Object.assign(new EventEmitter(), { send: vi.fn(), terminate: vi.fn() });
vi.mock("ws", () => ({
  default: class {
    constructor(url: string) {
      expect(url).toBe("wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini");
      return socket;
    }
  },
}));

beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "test");
  vi.clearAllMocks();
});
afterEach(() => {
  socket.removeAllListeners();
  vi.unstubAllEnvs();
});

function emit(type: string, fields: object) {
  socket.emit("message", Buffer.from(JSON.stringify({ type, ...fields })));
}

it("requests verbatim speech and packages completed PCM as mono WAV", async () => {
  const audio = openaiSpeech("Hello!", new AbortController().signal);
  socket.emit("open");
  expect(JSON.parse(socket.send.mock.calls[0][0]).response).toMatchObject({
    instructions: expect.stringMatching(/verbatim.*Never answer questions/),
    audio: { output: { voice: "marin" } },
    input: [{ role: "user", content: [{ text: "Hello!" }] }],
  });
  emit("response.output_audio.delta", { delta: "AQI=" });
  emit("response.output_audio.delta", { delta: "AwQ=" });
  emit("response.done", { response: { status: "completed" } });
  const result = Buffer.from(await audio);
  expect(result.toString("ascii", 0, 4)).toBe("RIFF");
  expect(result.readUInt32LE(24)).toBe(24000);
  expect(result.readUInt32LE(40)).toBe(4);
  expect([...result.subarray(44)]).toEqual([1, 2, 3, 4]);
  expect(socket.terminate).toHaveBeenCalledOnce();
});

it.each(["failed", "incomplete", "cancelled"])("discards partial audio on %s", async (status) => {
  const audio = openaiSpeech("Hello!", new AbortController().signal);
  emit("response.output_audio.delta", { delta: "AQI=" });
  emit("response.done", { response: { status } });
  await expect(audio).rejects.toMatchObject({ status: 502 });
  expect(socket.terminate).toHaveBeenCalledOnce();
});

it("closes the upstream connection on cancellation", async () => {
  const controller = new AbortController();
  const audio = openaiSpeech("Hello!", controller.signal);
  controller.abort();
  await expect(audio).rejects.toMatchObject({ name: "AbortError" });
  expect(socket.terminate).toHaveBeenCalledOnce();
});
