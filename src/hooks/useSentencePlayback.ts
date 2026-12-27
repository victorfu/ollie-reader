import { useEffect, useEffectEvent, useState } from "react";
import { getPracticeAudio } from "../services/speechDemo";
import type { PracticeSentence, Speech, SpeechStyle } from "../types/sentencePractice";
import { useSpeechState } from "./useSpeechState";

interface Playback {
  id: string;
  scope: string;
  all: boolean;
  failed?: boolean;
}

export function useSentencePlayback(speech: Speech | undefined, sentences: PracticeSentence[], style: SpeechStyle) {
  const { speakAsync, stopSpeaking, isLoadingAudio, isSpeaking, ttsMode, ttsEngine } = useSpeechState();
  const useDemoAudio = style !== "natural" || (ttsMode === "api" && ttsEngine === "openai");
  const [playback, setPlayback] = useState<Playback | null>(null);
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
    setPlayback(id && playback ? { ...playback, id } : null);
  });
  const all = index >= 0 && !!playback?.all && !playback.failed;
  if (playback && index < 0) setPlayback(null);

  function play(position: number, playAll: boolean) {
    const id = sentences[position]?.id;
    if (id) setPlayback({ id, scope, all: playAll });
  }

  // One owner for both single and sequential playback, including pending synthesis.
  useEffect(() => {
    if (!playback || playback.failed || !english || !userId || !speechId) return;
    let cancelled = false;
    let pending = true;
    let timer: number | undefined;
    const loadAudio = !useDemoAudio ? undefined : (signal: AbortSignal) =>
      getPracticeAudio(userId, speechId, english, signal, style, () => {
        if (!cancelled) setGenerating(playback);
      });
    speakAsync(english, { reportErrors: true, loadAudio }).then(() => {
      pending = false;
      if (cancelled) return;
      if (playback.all) {
        timer = window.setTimeout(() => advance(), 500);
      } else {
        setPlayback(null);
      }
    }, () => {
      pending = false;
      if (!cancelled) setPlayback({ ...playback, failed: true });
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (pending) stopSpeaking();
    };
  }, [english, userId, speechId, playback, speakAsync, stopSpeaking, style, useDemoAudio]);

  const phase: "failed" | "generating" | "loading" | "playing" | undefined = playback?.failed ? "failed"
    : isLoadingAudio ? (generating === playback ? "generating" : "loading")
    : isSpeaking ? "playing" : undefined;
  return {
    index, all, phase,
    toggleAll: () => all ? setPlayback(null) : play(0, true),
    toggleLine: (position: number) => position === index && !playback?.failed
      ? setPlayback(null) : play(position, false),
    navigate: (position: number) => play(position, true),
  };
}
