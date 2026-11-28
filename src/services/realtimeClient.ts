// WebRTC glue for the OpenAI Realtime teacher. No React here; the hook owns lesson state.
import type { TranscriptEntry } from "../types/speakingLesson";
import { logger } from "../utils/logger";

const CALLS_URL = "https://api.openai.com/v1/realtime/calls";

export type ToolName = "show_page" | "mark_recast";

export interface RealtimeHandlers {
  onTeacherAudioTrack(stream: MediaStream): void;
  onStudentTranscript(entry: TranscriptEntry): void;
  onTeacherTranscript(entry: TranscriptEntry): void;
  onToolCall(name: ToolName, args: Record<string, unknown>, callId: string): void;
  onStudentSpeaking(active: boolean): void;
  /** A teacher response finished generating; `spoke` is false for tool-call-only responses. */
  onResponseDone(info: { spoke: boolean }): void;
  /** Fired at most once, and never after close(). */
  onDisconnected(reason: "closed" | "failed"): void;
}
// Teacher speaking/level come from an AnalyserNode on the teacher stream (see createLevelMeter),
// not from server events, so there is no onTeacherSpeaking here.

export interface RealtimeConnection {
  send(event: object): void;
  sendSystemNote(text: string): void;
  respondToTool(callId: string, output: object): void;
  close(): void;
}

type ServerEvent = Record<string, unknown> & { type?: string };

function parseArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return {};
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Turns server events into handler calls. Exported for tests; pure apart from the clock.
 * Student turns are keyed by item_id because transcription results can arrive out of order.
 */
export function createEventRouter(
  handlers: RealtimeHandlers,
  startedAt: number,
  respondToTool: (callId: string, output: object) => void,
): (event: ServerEvent) => void {
  const speechStart = new Map<string, number>();
  const speechEnd = new Map<string, number>();
  const handledCalls = new Set<string>();
  const now = () => Date.now() - startedAt;

  const toolCall = (name: unknown, callId: unknown, args: unknown) => {
    if (typeof callId !== "string" || handledCalls.has(callId)) return;
    handledCalls.add(callId);
    if (name !== "show_page" && name !== "mark_recast") {
      respondToTool(callId, { ok: false, error: "unknown tool" });
      return;
    }
    handlers.onToolCall(name, parseArgs(args), callId);
  };

  return (event) => {
    switch (event.type) {
      case "input_audio_buffer.speech_started":
        if (typeof event.item_id === "string") speechStart.set(event.item_id, now());
        handlers.onStudentSpeaking(true);
        break;
      case "input_audio_buffer.speech_stopped":
        if (typeof event.item_id === "string") speechEnd.set(event.item_id, now());
        handlers.onStudentSpeaking(false);
        break;
      case "conversation.item.input_audio_transcription.completed": {
        const itemId = String(event.item_id ?? "");
        const text = typeof event.transcript === "string" ? event.transcript.trim() : "";
        const at = now();
        const startMs = speechStart.get(itemId) ?? at;
        const endMs = speechEnd.get(itemId) ?? at;
        speechStart.delete(itemId);
        speechEnd.delete(itemId);
        if (text) handlers.onStudentTranscript({ speaker: "student", text, startMs, endMs: Math.max(startMs, endMs) });
        break;
      }
      case "response.output_audio_transcript.done": {
        const text = typeof event.transcript === "string" ? event.transcript.trim() : "";
        const at = now();
        if (text) handlers.onTeacherTranscript({ speaker: "teacher", text, startMs: at, endMs: at });
        break;
      }
      case "response.function_call_arguments.done":
        toolCall(event.name, event.call_id, event.arguments);
        break;
      case "response.done": {
        const response = event.response as { output?: unknown } | undefined;
        const output = Array.isArray(response?.output) ? (response.output as Record<string, unknown>[]) : [];
        for (const item of output) {
          if (item?.type === "function_call") toolCall(item.name, item.call_id, item.arguments);
        }
        handlers.onResponseDone({ spoke: output.some((item) => item?.type === "message") });
        break;
      }
      case "error": {
        const err = (event.error ?? {}) as { type?: unknown; code?: unknown };
        logger.warn("Realtime server error", { type: err.type, code: err.code });
        break;
      }
    }
  };
}

export async function connectRealtime(opts: {
  clientSecret: string;
  mic: MediaStream;
  handlers: RealtimeHandlers;
  startedAt: number;
}): Promise<RealtimeConnection> {
  const { clientSecret, mic, handlers, startedAt } = opts;
  const pc = new RTCPeerConnection();
  const audio = document.createElement("audio");
  audio.autoplay = true;
  let closed = false;
  let reported = false;
  const pending: string[] = [];

  const report = (reason: "closed" | "failed") => {
    if (closed || reported) return;
    reported = true;
    handlers.onDisconnected(reason);
  };

  pc.ontrack = (e) => {
    const stream = e.streams[0] ?? new MediaStream([e.track]);
    audio.srcObject = stream;
    void audio.play().catch(() => undefined);
    handlers.onTeacherAudioTrack(stream);
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") report("failed");
    else if (pc.connectionState === "closed") report("closed");
  };
  for (const track of mic.getAudioTracks()) pc.addTrack(track, mic);

  const dc = pc.createDataChannel("oai-events");
  const send = (event: object) => {
    if (closed) return;
    const data = JSON.stringify(event);
    if (dc.readyState === "open") dc.send(data);
    else pending.push(data);
  };
  const respondToTool = (callId: string, output: object) => {
    send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify(output) } });
    send({ type: "response.create" });
  };
  const route = createEventRouter(handlers, startedAt, respondToTool);
  dc.onopen = () => {
    for (const data of pending.splice(0)) dc.send(data);
  };
  dc.onclose = () => report("closed");
  dc.onmessage = (e) => {
    try {
      route(JSON.parse(String(e.data)) as ServerEvent);
    } catch (err) {
      logger.warn("Realtime event handling failed", err instanceof Error ? err.name : "unknown");
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    pending.length = 0;
    try {
      dc.close();
    } catch {
      // already closed
    }
    // Mic tracks belong to the caller (a reconnect reuses them); only the transport closes here.
    pc.close();
    audio.pause();
    audio.srcObject = null;
  };

  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const response = await fetch(CALLS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${clientSecret}`, "Content-Type": "application/sdp" },
      body: offer.sdp,
    });
    if (!response.ok) throw new Error(`Realtime call failed (${response.status})`);
    await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
  } catch (err) {
    close();
    throw err;
  }

  return {
    send,
    sendSystemNote(text: string) {
      send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text }] } });
      send({ type: "response.create" });
    },
    respondToTool,
    close,
  };
}
