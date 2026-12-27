import { useEffect, useEffectEvent, useRef, useState } from "react";
import { getPracticeAudio } from "../services/speechDemo";
import type { PracticeSentence, Speech, SpeechStyle } from "../types/sentencePractice";
import { useSpeechState } from "./useSpeechState";

interface Playback {
  id: string;
  scope: string;
  all: boolean;
  stage?: "navigating" | "finished" | "failed";
}

export function useSentencePlayback(speech: Speech | undefined, sentences: PracticeSentence[], style: SpeechStyle) {
  const { speakAsync, stopSpeaking, isLoadingAudio, isSpeaking, ttsMode, ttsEngine } = useSpeechState();
  const useDemoAudio = style !== "natural" || (ttsMode === "api" && ttsEngine === "openai");
  const [playback, setPlayback] = useState<Playback | null>(null);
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

  // One owner for both single and sequential playback, including pending synthesis.
  useEffect(() => {
    if (!playback || playback.stage || !english || !userId || !speechId) return;
    let cancelled = false;
    let pending = true;
    const onReady = (setAudioPaused: (paused: boolean) => void) => {
      if (!cancelled) control.current = setAudioPaused;
    };
    const loadAudio = !useDemoAudio ? undefined : (signal: AbortSignal) =>
      getPracticeAudio(userId, speechId, english, signal, style, () => {
        if (!cancelled) setGenerating(playback);
      });
    speakAsync(english, { reportErrors: true, loadAudio, onReady }).then(() => {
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
  }, [english, userId, speechId, playback, speakAsync, stopSpeaking, style, useDemoAudio]);

  const phase: "failed" | "generating" | "loading" | "playing" | undefined = playback?.stage === "failed" ? "failed"
    : paused || playback?.stage ? undefined
    : isLoadingAudio ? (generating === playback ? "generating" : "loading")
    : isSpeaking ? "playing" : undefined;
  return {
    index, all, phase, paused, togglePause: () => togglePause(), onLookupChange,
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
