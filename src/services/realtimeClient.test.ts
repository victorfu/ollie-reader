import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEventRouter, type RealtimeHandlers } from "./realtimeClient";

const T0 = 1_000_000;

function setup() {
  const handlers = {
    onTeacherAudioTrack: vi.fn(),
    onStudentTranscript: vi.fn(),
    onTeacherTranscript: vi.fn(),
    onToolCall: vi.fn(),
    onStudentSpeaking: vi.fn(),
    onResponseDone: vi.fn(),
    onDisconnected: vi.fn(),
  } satisfies RealtimeHandlers;
  const respond = vi.fn();
  return { handlers, respond, route: createEventRouter(handlers, T0, respond) };
}

describe("createEventRouter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it("times student transcripts by their own speech window even when results arrive out of order", () => {
    const { handlers, route } = setup();
    vi.setSystemTime(T0 + 1000);
    route({ type: "input_audio_buffer.speech_started", item_id: "a" });
    vi.setSystemTime(T0 + 2000);
    route({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
    vi.setSystemTime(T0 + 3000);
    route({ type: "input_audio_buffer.speech_started", item_id: "b" });
    vi.setSystemTime(T0 + 4000);
    route({ type: "input_audio_buffer.speech_stopped", item_id: "b" });
    vi.setSystemTime(T0 + 5000);
    route({ type: "conversation.item.input_audio_transcription.completed", item_id: "b", transcript: " second " });
    route({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "first" });
    route({ type: "conversation.item.input_audio_transcription.completed", item_id: "c", transcript: "  " });

    expect(handlers.onStudentTranscript.mock.calls.map((c) => c[0])).toEqual([
      { speaker: "student", text: "second", startMs: 3000, endMs: 4000 },
      { speaker: "student", text: "first", startMs: 1000, endMs: 2000 },
    ]);
    expect(handlers.onStudentSpeaking.mock.calls.map((c) => c[0])).toEqual([true, false, true, false]);
  });

  it("handles a tool call once whether it arrives as arguments.done, response.done, or both", () => {
    const { handlers, respond, route } = setup();
    route({ type: "response.function_call_arguments.done", name: "show_page", call_id: "c1", arguments: '{"pageIndex":2}' });
    route({
      type: "response.done",
      response: {
        output: [
          { type: "function_call", name: "show_page", call_id: "c1", arguments: '{"pageIndex":2}' },
          { type: "function_call", name: "mark_recast", call_id: "c2", arguments: '{"said":"a","better":"b"}' },
          { type: "function_call", name: "delete_all", call_id: "c3", arguments: "{}" },
        ],
      },
    });
    expect(handlers.onToolCall.mock.calls).toEqual([
      ["show_page", { pageIndex: 2 }, "c1"],
      ["mark_recast", { said: "a", better: "b" }, "c2"],
    ]);
    expect(respond).toHaveBeenCalledWith("c3", { ok: false, error: "unknown tool" });
    expect(handlers.onResponseDone).toHaveBeenCalledWith({ spoke: false });
  });

  it("reports teacher transcripts and whether a response spoke", () => {
    const { handlers, route } = setup();
    vi.setSystemTime(T0 + 7000);
    route({ type: "response.output_audio_transcript.done", transcript: "Hello!" });
    route({ type: "response.done", response: { output: [{ type: "message" }] } });
    route({ type: "conversation.item.input_audio_transcription.completed", item_id: "x", transcript: "bad args" });
    route({ type: "response.function_call_arguments.done", name: "show_page", call_id: "c9", arguments: "not json" });
    expect(handlers.onTeacherTranscript).toHaveBeenCalledWith({ speaker: "teacher", text: "Hello!", startMs: 7000, endMs: 7000 });
    expect(handlers.onResponseDone).toHaveBeenCalledWith({ spoke: true });
    expect(handlers.onToolCall).toHaveBeenCalledWith("show_page", {}, "c9");
  });
});
