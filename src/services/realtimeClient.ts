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
  /**
   * A teacher response finished generating; `spoke` is false for tool-call-only responses.
   * `noteSeq` is the id of the latest system note sent before that response was created (0 if none).
   */
  onResponseDone(info: { spoke: boolean; noteSeq: number }): void;
  /** Fired at most once, and never after close(). */
  onDisconnected(reason: "closed" | "failed"): void;
}
// Teacher speaking/level come from an AnalyserNode on the teacher stream (see createLevelMeter),
// not from server events, so there is no onTeacherSpeaking here.

export interface RealtimeConnection {
  send(event: object): void;
  /** Returns the note id that later `onResponseDone({ noteSeq })` values compare against. */
  sendSystemNote(text: string): number;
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

/** Monotonic across connections so a note id from a replaced connection never looks newer. */
let noteCounter = 0;

export interface RealtimeProtocol {
  /** Feed one server event. */
  handle(event: ServerEvent): void;
  /** Queue a tool result; it is sent once the response that made the call is done. */
  respondToTool(callId: string, output: object): void;
  /** Adds a system message now and asks for a reply as soon as no response is active. Returns the note id. */
  sendSystemNote(text: string): number;
}

/**
 * Turns server events into handler calls and owns response ordering. Exported for tests; pure apart
 * from the clock. Student turns are keyed by item_id because transcription results can arrive out of order.
 *
 * Rules: never send `response.create` while a response is active (tracked from `response.created` /
 * `response.done`, since server VAD also creates responses); tool outputs wait for the `response.done`
 * of the response that called them, and get ONE follow-up `response.create` if that response did not
 * speak or turned the page; a system note's reply is satisfied by any response created after the note.
 */
export function createRealtimeProtocol(
  handlers: RealtimeHandlers,
  startedAt: number,
  send: (event: object) => void,
): RealtimeProtocol {
  const speechStart = new Map<string, number>();
  const speechEnd = new Map<string, number>();
  const handledCalls = new Set<string>();
  const now = () => Date.now() - startedAt;

  /** A response is generating (between response.created and response.done). */
  let active = false;
  let studentSpeaking = false;
  let playing = false;
  // Older sessions let VAD create the reply. Only take over when the server opts in.
  let manualReplies = false;
  /** We sent response.create and have not yet seen response.created (or an error). */
  let requested = false;
  /** A response.create is owed once nothing is active. */
  let wantResponse = false;
  /** Inside response.done handling; tool results are flushed at its end. */
  let finishing = false;
  /** Latest note sent on this connection, and the latest one the current response was created after. */
  let lastNote = 0;
  let responseNote = 0;
  const queuedOutputs: { callId: string; output: object }[] = [];

  const maybeCreate = () => {
    if (!wantResponse || active || requested || studentSpeaking || (manualReplies && playing)) return;
    wantResponse = false;
    requested = true;
    send({ type: "response.create" });
  };

  /** Sends queued tool outputs; returns how many were sent. */
  const flushOutputs = (): number => {
    const items = queuedOutputs.splice(0);
    for (const { callId, output } of items) {
      send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify(output) } });
    }
    return items.length;
  };

  const respondToTool = (callId: string, output: object) => {
    queuedOutputs.push({ callId, output });
    // Normally a call arrives inside a response; a stray one outside any response is answered right away.
    if (!active && !requested && !finishing) {
      if (flushOutputs() > 0) wantResponse = true;
      maybeCreate();
    }
  };

  const toolCall = (name: unknown, callId: unknown, args: unknown) => {
    if (typeof callId !== "string" || handledCalls.has(callId)) return;
    handledCalls.add(callId);
    if (name !== "show_page" && name !== "mark_recast") {
      respondToTool(callId, { ok: false, error: "unknown tool" });
      return;
    }
    handlers.onToolCall(name, parseArgs(args), callId);
  };

  const handle = (event: ServerEvent) => {
    switch (event.type) {
      case "session.created":
      case "session.updated": {
        const session = event.session as { audio?: { input?: { turn_detection?: { create_response?: boolean } } } } | undefined;
        manualReplies = session?.audio?.input?.turn_detection?.create_response === false;
        break;
      }
      case "output_audio_buffer.started":
        playing = true;
        break;
      case "output_audio_buffer.stopped":
      case "output_audio_buffer.cleared":
        playing = false;
        maybeCreate();
        break;
      case "input_audio_buffer.committed":
        if (manualReplies) {
          wantResponse = true;
          maybeCreate();
        }
        break;
      case "input_audio_buffer.speech_started":
        if (typeof event.item_id === "string") speechStart.set(event.item_id, now());
        studentSpeaking = true;
        handlers.onStudentSpeaking(true);
        break;
      case "input_audio_buffer.speech_stopped":
        if (typeof event.item_id === "string") speechEnd.set(event.item_id, now());
        // Wait for committed so the next reply includes the complete utterance.
        studentSpeaking = false;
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
      case "response.created":
        active = true;
        requested = false;
        // Items sent before this point are in its context, so any owed note reply is covered.
        if (!manualReplies) wantResponse = false;
        responseNote = lastNote;
        break;
      case "response.function_call_arguments.done":
        toolCall(event.name, event.call_id, event.arguments);
        break;
      case "response.done": {
        active = false;
        requested = false;
        const response = event.response as { output?: unknown } | undefined;
        const output = Array.isArray(response?.output) ? (response.output as Record<string, unknown>[]) : [];
        const spoke = output.some((item) => item?.type === "message");
        finishing = true;
        try {
          for (const item of output) {
            if (item?.type === "function_call") toolCall(item.name, item.call_id, item.arguments);
          }
        } finally {
          finishing = false;
        }
        // A spoken reply plus mark_recast is a complete turn; another response would repeat her. A page
        // turn always ends her response, so she needs one more to talk about the page she just showed.
        const turnedPage = output.some((item) => item?.type === "function_call" && item.name === "show_page");
        if (flushOutputs() > 0 && (!spoke || turnedPage)) wantResponse = true;
        handlers.onResponseDone({ spoke, noteSeq: responseNote });
        maybeCreate();
        break;
      }
      case "error": {
        const err = (event.error ?? {}) as { type?: unknown; code?: unknown };
        // A rejected response.create (typically conversation_already_has_active_response, after losing a
        // race with a server-created response that already carries the context) must not block later replies.
        requested = false;
        logger.warn("Realtime server error", { type: err.type, code: err.code });
        break;
      }
    }
  };

  return {
    handle,
    respondToTool,
    sendSystemNote(text: string) {
      lastNote = ++noteCounter;
      send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text }] } });
      wantResponse = true;
      maybeCreate();
      return lastNote;
    },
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
  const protocol = createRealtimeProtocol(handlers, startedAt, send);
  dc.onopen = () => {
    for (const data of pending.splice(0)) dc.send(data);
  };
  dc.onclose = () => report("closed");
  dc.onmessage = (e) => {
    try {
      protocol.handle(JSON.parse(String(e.data)) as ServerEvent);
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
    sendSystemNote: protocol.sendSystemNote,
    respondToTool: protocol.respondToTool,
    close,
  };
}
