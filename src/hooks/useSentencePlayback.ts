import { useEffect, useEffectEvent, useRef, useState } from "react";
import { fetchTTSBlob } from "../services/ttsAudio";
import { getPracticeAudio } from "../services/speechDemo";
import type { PracticeSentence, Speech, SpeechStyle } from "../types/sentencePractice";
import { useSpeechState } from "./useSpeechState";

interface Prefetch {
  key: string;
  controller: AbortController;
  audio: Promise<Blob | null>;
}

interface Playback {
  id: string;
  scope: string;
  all: boolean;
  stage?: "navigating" | "finished" | "failed";
}

export function useSentencePlayback(speech: Speech | undefined, sentences: PracticeSentence[], style: SpeechStyle) {
  const { speakAsync, stopSpeaking, isLoadingAudio, isSpeaking, ttsMode, ttsEngine, speechRate } = useSpeechState();
  const useDemoAudio = style !== "natural" || (ttsMode === "api" && ttsEngine === "openai");
  const [playback, setPlayback] = useState<Playback | null>(null);
  const [ready, setReady] = useState<Playback | null>(null);
  const prefetched = useRef<Prefetch | null>(null);
  const [pauseReason, setPauseReason] = useState<"manual" | "lookup" | null>(null);
  const paused = pauseReason !== null;
  const control = useRef<((paused: boolean) => void) | null>(null);
  const [generating, setGenerating] = useState<Playback | null>(null);
  const scope = JSON.stringify([speech?.userId, speech?.id, style]);
  const index = playback?.scope === scope
    ? sentences.findIndex(sentence => sentence.id === playback.id)
    : -1;
  const line = sentences[index];
  const english = line?.english;
  const userId = line?.userId;
  const speechId = line?.speechId;
  const advance = useEffectEvent(() => {
    const id = sentences[index + 1]?.id;
    setPlayback(id && playback ? { id, scope, all: true } : null);
  });
  const all = index >= 0 && !!playback?.all && playback.stage !== "failed";
  if (playback && index < 0) setPlayback(null);
  if (!all && paused) setPauseReason(null);

  function play(position: number, playAll: boolean) {
    const id = sentences[position]?.id;
    if (id) setPlayback({ id, scope, all: playAll });
  }

  // Show each selection immediately, but only synthesize the settled destination.
  useEffect(() => {
    if (paused || !playback) return;
    if (playback.stage === "navigating") {
      const timer = window.setTimeout(() => setPlayback({ ...playback, stage: undefined }), 300);
      return () => window.clearTimeout(timer);
    }
    if (playback.stage === "finished") {
      const timer = window.setTimeout(advance, 500);
      return () => window.clearTimeout(timer);
    }
  }, [playback, paused]);

  function togglePause(reason: "manual" | "lookup" = "manual") {
    if (!all || !playback) return;
    if (control.current) {
      control.current(!paused);
    } else if (!playback.stage || playback.stage === "navigating") {
      // Cancel pending synthesis on pause and start the selected line on resume.
      setPlayback({ ...playback, stage: paused ? undefined : "navigating" });
    }
    setPauseReason(paused ? null : reason);
  }

  function onLookupChange(open: boolean) {
    if (open ? !paused : pauseReason === "lookup") togglePause("lookup");
  }

  // Keep one clip across the sentence gap and manual next-button debounce.
  // Use values rather than array identity so loading more pages doesn't restart it.
  const next = all ? sentences[index + 1] : undefined;
  const nextText = next?.english;
  const source = useDemoAudio ? "demo" : ttsMode === "api" ? `edge:${speechRate}` : null;
  const key = all && source !== null ? JSON.stringify([scope, source, line.id, english]) : null;
  const nextKey = key && next?.id && nextText && next.userId === userId && next.speechId === speechId
    ? JSON.stringify([scope, source, next.id, nextText]) : null;

  useEffect(() => () => prefetched.current?.controller.abort(), []);

  useEffect(() => {
    const slot = prefetched.current;
    if (slot) {
      if (slot.key === key) return; // The foreground request will take ownership.
      if (slot.key === nextKey && playback?.stage !== "navigating") return;
      slot.controller.abort();
      prefetched.current = null;
    }
    if (!nextKey || !nextText || !userId || !speechId || paused || ready !== playback) return;

    const controller = new AbortController();
    const audio = useDemoAudio
      ? getPracticeAudio(userId, speechId, nextText, controller.signal, style)
      : fetchTTSBlob(nextText, speechRate, "edge", controller.signal, userId);
    // A speculative failure must not interrupt this sentence. Retry on demand.
    prefetched.current = { key: nextKey, controller, audio: audio.catch(() => null) };
  }, [key, nextKey, nextText, userId, speechId, paused, playback, ready, useDemoAudio, style, speechRate]);

  // One owner for both single and sequential playback, including pending synthesis.
  useEffect(() => {
    if (!playback || playback.stage || !english || !userId || !speechId) return;
    let cancelled = false;
    let pending = true;
    const onReady = (setAudioPaused: (paused: boolean) => void) => {
      if (cancelled) return;
      control.current = setAudioPaused;
      if (playback.all) setReady(playback);
    };
    const slot = prefetched.current?.key === key ? prefetched.current : null;
    if (slot) prefetched.current = null;
    const loadAudio = !useDemoAudio && !key ? undefined : async (signal: AbortSignal) => {
      if (slot) {
        const abort = () => slot.controller.abort();
        signal.addEventListener("abort", abort, { once: true });
        const audio = await slot.audio;
        signal.removeEventListener("abort", abort);
        signal.throwIfAborted();
        if (audio) return audio;
      }
      if (!useDemoAudio) return fetchTTSBlob(english, speechRate, "edge", signal, userId);
      return getPracticeAudio(userId, speechId, english, signal, style, () => {
        if (!cancelled) setGenerating(playback);
      });
    };
    speakAsync(english, {
      reportErrors: true, loadAudio, onReady, rateAlreadyApplied: !!loadAudio && !useDemoAudio,
    }).then(() => {
      pending = false;
      if (cancelled) return;
      if (playback.all) {
        setPlayback({ ...playback, stage: "finished" });
      } else {
        setPlayback(null);
      }
    }, () => {
      pending = false;
      if (!cancelled) setPlayback({ ...playback, stage: "failed" });
    });
    return () => {
      cancelled = true;
      control.current = null;
      if (pending) stopSpeaking();
    };
  }, [english, userId, speechId, playback, speakAsync, stopSpeaking, style, useDemoAudio, key, speechRate]);

  const phase: "failed" | "generating" | "loading" | "playing" | undefined = playback?.stage === "failed" ? "failed"
    : paused || playback?.stage ? undefined
    : isLoadingAudio ? (generating === playback ? "generating" : "loading")
    : isSpeaking ? "playing" : undefined;
  return {
    index, all, phase, paused, togglePause: () => togglePause(), onLookupChange,
    playFrom: (position: number) => play(position, true),
    toggleAll: () => all ? setPlayback(null) : play(0, true),
    toggleLine: (position: number) => position === index && playback?.stage !== "failed"
      ? setPlayback(null) : play(position, false),
    navigate: (position: number) => {
      const id = sentences[position]?.id;
      if (!id) return;
      if (pauseReason === "lookup") setPauseReason(null);
      setPlayback({ id, scope, all: true, stage: "navigating" });
    },
  };
}
