import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRealtimeProtocol, type RealtimeHandlers } from "./realtimeClient";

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
  const send = vi.fn();
  const protocol = createRealtimeProtocol(handlers, T0, send);
  const sent = () => send.mock.calls.map((c) => c[0] as { type: string; item?: { type: string; call_id?: string; output?: string } });
  const creates = () => sent().filter((e) => e.type === "response.create").length;
  return { handlers, send, sent, creates, protocol, route: protocol.handle };
}

describe("createRealtimeProtocol", () => {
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
    const { handlers, sent, route } = setup();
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
    expect(sent()).toContainEqual({
      type: "conversation.item.create",
      item: { type: "function_call_output", call_id: "c3", output: JSON.stringify({ ok: false, error: "unknown tool" }) },
    });
    expect(handlers.onResponseDone).toHaveBeenCalledWith({ spoke: false, noteSeq: 0 });
  });

  it("reports teacher transcripts and whether a response spoke", () => {
    const { handlers, route } = setup();
    vi.setSystemTime(T0 + 7000);
    route({ type: "response.output_audio_transcript.done", transcript: "Hello!" });
    route({ type: "response.done", response: { output: [{ type: "message" }] } });
    route({ type: "conversation.item.input_audio_transcription.completed", item_id: "x", transcript: "bad args" });
    route({ type: "response.function_call_arguments.done", name: "show_page", call_id: "c9", arguments: "not json" });
    expect(handlers.onTeacherTranscript).toHaveBeenCalledWith({ speaker: "teacher", text: "Hello!", startMs: 7000, endMs: 7000 });
    expect(handlers.onResponseDone).toHaveBeenCalledWith({ spoke: true, noteSeq: 0 });
    expect(handlers.onToolCall).toHaveBeenCalledWith("show_page", {}, "c9");
  });

  describe("response ordering", () => {
    const showPage = { type: "function_call", name: "show_page", call_id: "t1", arguments: '{"pageIndex":1}' };

    function withToolHandler() {
      const ctx = setup();
      ctx.handlers.onToolCall.mockImplementation((_name: string, _args: unknown, callId: string) => {
        ctx.protocol.respondToTool(callId, { ok: true });
      });
      return ctx;
    }

    it("tool-only response: outputs wait for response.done, then exactly one response.create", () => {
      const { sent, creates, route } = withToolHandler();
      route({ type: "response.created" });
      route({ type: "response.function_call_arguments.done", name: "show_page", call_id: "t1", arguments: '{"pageIndex":1}' });
      expect(sent()).toEqual([]);
      route({ type: "response.done", response: { output: [showPage] } });
      expect(sent().map((e) => e.type)).toEqual(["conversation.item.create", "response.create"]);
      expect(sent()[0].item).toMatchObject({ type: "function_call_output", call_id: "t1" });
      expect(creates()).toBe(1);
    });

    it("spoken response with a tool call: outputs are sent but no response.create (she would speak twice)", () => {
      const { sent, creates, route } = withToolHandler();
      route({ type: "response.created" });
      route({ type: "response.done", response: { output: [{ type: "message" }, { ...showPage, name: "mark_recast", arguments: '{"said":"a","better":"b"}' }] } });
      expect(sent().map((e) => e.type)).toEqual(["conversation.item.create"]);
      expect(creates()).toBe(0);
    });

    it("spoken response that turns the page: one response.create so she talks about the new page", () => {
      const { sent, creates, route } = withToolHandler();
      route({ type: "response.created" });
      route({ type: "response.done", response: { output: [{ type: "message" }, showPage] } });
      expect(sent().map((e) => e.type)).toEqual(["conversation.item.create", "response.create"]);
      expect(creates()).toBe(1);
    });

    it("answers overlapping student speech once after the teacher finishes playing", () => {
      const { creates, route } = setup();
      route({ type: "session.created", session: { audio: { input: { turn_detection: { create_response: false } } } } });
      route({ type: "response.created" });
      route({ type: "output_audio_buffer.started" });
      route({ type: "input_audio_buffer.speech_started", item_id: "a" });
      route({ type: "input_audio_buffer.speech_stopped", item_id: "a" });
      route({ type: "input_audio_buffer.committed", item_id: "a" });
      route({ type: "response.done", response: { output: [{ type: "message" }] } });
      expect(creates()).toBe(0);
      route({ type: "output_audio_buffer.stopped" });
      expect(creates()).toBe(1);
    });

    it("multiple tool calls in one response get one response.create", () => {
      const { creates, route } = withToolHandler();
      route({ type: "response.created" });
      route({ type: "response.done", response: { output: [showPage, { ...showPage, call_id: "t2" }] } });
      expect(creates()).toBe(1);
    });

    it("a system note during an active response defers its response.create until response.done", () => {
      const { sent, creates, protocol, route } = setup();
      route({ type: "response.created" });
      protocol.sendSystemNote("wrap up");
      expect(sent().map((e) => e.type)).toEqual(["conversation.item.create"]);
      route({ type: "response.done", response: { output: [{ type: "message" }] } });
      expect(creates()).toBe(1);
    });

    it("lets the student finish when a segment note arrives mid-sentence", () => {
      const { creates, protocol, route, handlers } = setup();
      route({ type: "input_audio_buffer.speech_started", item_id: "student" });
      const note = protocol.sendSystemNote("time check");
      route({ type: "input_audio_buffer.speech_stopped", item_id: "student" });
      expect(creates()).toBe(0);
      route({ type: "response.created" });
      route({ type: "response.done", response: { output: [{ type: "message" }] } });
      expect(handlers.onResponseDone).toHaveBeenLastCalledWith({ spoke: true, noteSeq: note });
      expect(creates()).toBe(0);
    });

    it("never sends a second response.create before the first is acknowledged", () => {
      const { creates, protocol, route } = setup();
      protocol.sendSystemNote("one");
      protocol.sendSystemNote("two");
      expect(creates()).toBe(1);
      route({ type: "response.created" });
      // Both notes predate the response, so nothing more is owed.
      route({ type: "response.done", response: { output: [{ type: "message" }] } });
      expect(creates()).toBe(1);
    });

    it("a note reply is covered by a server-created (VAD) response that starts after the note", () => {
      const { handlers, creates, protocol, route } = setup();
      route({ type: "response.created" });
      const first = protocol.sendSystemNote("time check");
      route({ type: "response.done", response: { output: [{ type: "message" }] } });
      expect(handlers.onResponseDone).toHaveBeenLastCalledWith({ spoke: true, noteSeq: 0 });
      expect(creates()).toBe(1);
      route({ type: "response.created" });
      route({ type: "response.done", response: { output: [{ type: "message" }] } });
      expect(handlers.onResponseDone).toHaveBeenLastCalledWith({ spoke: true, noteSeq: first });
      expect(creates()).toBe(1);
    });

    it("an active-response error releases the pending request so later notes still get a reply", () => {
      const { creates, protocol, route } = setup();
      protocol.sendSystemNote("one");
      route({ type: "error", error: { type: "invalid_request_error", code: "conversation_already_has_active_response" } });
      protocol.sendSystemNote("two");
      expect(creates()).toBe(2);
    });
  });
});
