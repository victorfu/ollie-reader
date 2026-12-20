import { useEffect, useMemo, useState } from "react";
import { CAPTION_SAMPLE_RATE, PauseSegmenter, toPodcastWords } from "../utils/podcastCaptions";
import { matchSpeechWords, speechLine, speechTimeline, type SpeechAnchor } from "../utils/speechCaptions";
import { logger } from "../utils/logger";

export function useSpeechDemoCaptions(
  recording: Blob, script: string, duration: number, time: number, enabled: boolean,
) {
  const words = useMemo(() => script.match(/\S+/g) ?? [], [script]);
  const [anchors, setAnchors] = useState<SpeechAnchor[]>([]);
  const [status, setStatus] = useState<"preparing" | "ready" | "estimated">("preparing");

  useEffect(() => {
    if (!enabled || status !== "preparing") return;
    const controller = new AbortController();
    const { signal } = controller;
    // The complete mono MP3 is already in memory. Decode ahead independently
    // of playback, so seeking, looping and speed changes never reset captions.
    void (async () => {
      const context = new OfflineAudioContext(1, 1, CAPTION_SAMPLE_RATE);
      const pcm = await context.decodeAudioData(await recording.arrayBuffer());
      signal.throwIfAborted();
      const samples = pcm.getChannelData(0);
      const { createWhistle } = await import("cactus-needle/browser");
      signal.throwIfAborted();
      const model = await createWhistle({ abortSignal: signal });
      try {
        const segmenter = new PauseSegmenter();
        const matches: SpeechAnchor[] = [];
        for (let i = 0; i < samples.length; i += CAPTION_SAMPLE_RATE) {
          const end = i + CAPTION_SAMPLE_RATE;
          const jobs = segmenter.push(samples.subarray(i, end));
          if (end >= samples.length) {
            const tail = segmenter.flush();
            if (tail) jobs.push(tail);
          }
          for (const job of jobs) {
            signal.throwIfAborted();
            const result = await model.transcribe(job.samples, { language: "en", wordTimestamps: true });
            signal.throwIfAborted();
            const heard = toPodcastWords(result.words ?? [], job.start, 1);
            const offset = (matches.at(-1)?.index ?? -1) + 1;
            matches.push(...matchSpeechWords(words, offset, heard));
            setAnchors([...matches]);
          }
        }
        if (!signal.aborted) setStatus(matches.length >= words.length / 2 ? "ready" : "estimated");
      } finally {
        await model.close();
      }
    })().catch(error => {
      if (signal.aborted) return;
      logger.warn("Speech captions using estimated timing", error);
      setStatus("estimated");
    });
    return () => controller.abort();
  }, [recording, words, enabled, status]);

  const starts = useMemo(() => speechTimeline(words.length, duration || words.length, anchors), [words, duration, anchors]);
  return { ...speechLine(words, starts, duration ? time : 0), status };
}
