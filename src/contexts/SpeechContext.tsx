import {
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
  type ReactNode,
} from "react";
import type { TTSEngine, TTSMode } from "../types/pdf";
import {
  SpeechContext,
  type SpeakOptions,
  type SpeechContextType,
} from "./SpeechContextType";
import { API_BASE_URL, ETTS_API_BASE_URL, ETTS_PATH } from "../constants/api";
import { useSettings } from "../hooks/useSettings";
import { ttsCache } from "../services/ttsCache";
import { apiFetch } from "../utils/apiUtil";
import { isAbortError } from "../utils/errorUtils";

interface SpeechProviderProps {
  children: ReactNode;
}

const SPEECH_TIMEOUT_MS = 30_000;
const SPEECH_PLAYBACK_FAILED = "Speech playback failed";

interface PendingAsyncSpeech {
  generation: number;
  timeoutId: number;
  browserPaused?: boolean;
  resolve: () => void;
  reject: (error: Error) => void;
}

/**
 * Fetch TTS audio blob from API or cache
 */
async function fetchTTSBlob(
  text: string,
  speechRate: number,
  engine: TTSEngine,
  signal: AbortSignal,
): Promise<Blob> {
  const openai = engine === "openai";
  // OpenAI audio is always synthesized at natural speed. Adjust it locally.
  const cacheKey = openai
    ? ttsCache.getCacheKey(text.trim(), 1, engine, "gpt-realtime-2.1-mini:marin:v1")
    : ttsCache.getCacheKey(text, speechRate, "edge");

  const pendingRequest = ttsCache.getPendingRequest(cacheKey);
  if (pendingRequest) {
    try {
      const blob = await pendingRequest;
      signal?.throwIfAborted();
      return blob;
    } catch (error) {
      // A same-key request may belong to the operation that was just stopped.
      // The latest caller must retry instead of inheriting that AbortError.
      if (signal?.aborted || !isAbortError(error)) throw error;
    }
  }

  const cachedBlob = await ttsCache.get(cacheKey);
  signal?.throwIfAborted();
  if (cachedBlob) {
    return cachedBlob;
  }

  const fetchPromise = (async () => {
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify(openai ? { text: text.trim() } : { text, speed: speechRate }),
    };
    const response = openai
      ? await apiFetch(`${API_BASE_URL}/api/openai/speech`, {
          ...options, includeAuthToken: true, includeAppCheckToken: true,
        })
      : await apiFetch(`${ETTS_API_BASE_URL}${ETTS_PATH}`, options);

    if (!response.ok) {
      let message = `TTS API 錯誤: ${response.status}`;
      try {
        const body: unknown = await response.json();
        if (body && typeof body === "object" && "detail" in body &&
          typeof body.detail === "string" && body.detail.trim()) {
          message = body.detail;
        }
      } catch (error) {
        if (isAbortError(error)) throw error;
      }
      signal?.throwIfAborted();
      throw new Error(message);
    }

    const blob = await response.blob();
    signal.throwIfAborted();
    if (openai && (blob.type !== "audio/wav" || blob.size <= 44)) {
      throw new Error("OpenAI 語音格式錯誤");
    }
    await ttsCache.set(cacheKey, blob);
    signal?.throwIfAborted();
    return blob;
  })();

  ttsCache.setPendingRequest(cacheKey, fetchPromise);

  return fetchPromise;
}

export const SpeechProvider = ({ children }: SpeechProviderProps) => {
  const {
    ttsMode,
    ttsEngine,
    speechRate,
    updateTtsMode,
  } = useSettings();
  const [isSpeaking, setIsSpeaking] = useState(false);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [speakingText, setSpeakingText] = useState<string | null>(null);
  const currentAudioUrl = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const speechGenerationRef = useRef(0);
  const mountedRef = useRef(true);
  const pendingAsyncRef = useRef<PendingAsyncSpeech | null>(null);

  // Update settings when ttsMode changes
  const handleSetTtsMode = useCallback(
    (mode: TTSMode) => {
      updateTtsMode(mode).catch((err) => {
        console.error("Failed to save TTS mode:", err);
      });
    },
    [updateTtsMode],
  );

  const speechSupported =
    typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    if (!speechSupported) return;
    const handle = () => {
      void window.speechSynthesis.getVoices();
    };
    window.speechSynthesis.onvoiceschanged = handle;
    handle();
    return () => {
      if (window.speechSynthesis.onvoiceschanged === handle) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, [speechSupported]);

  const pickEnglishVoice = useCallback((): SpeechSynthesisVoice | null => {
    if (!speechSupported) return null;
    const voices = window.speechSynthesis.getVoices();
    const en = voices.find((v) => v.lang?.toLowerCase().startsWith("en"));
    return en ?? null;
  }, [speechSupported]);

  const isCurrentOperation = useCallback(
    (generation: number) =>
      mountedRef.current && speechGenerationRef.current === generation,
    [],
  );

  const cleanupAudioUrl = useCallback(() => {
    if (currentAudioUrl.current) {
      URL.revokeObjectURL(currentAudioUrl.current);
      currentAudioUrl.current = null;
    }
  }, []);

  const settleAsyncSpeech = useCallback(
    (generation: number, error?: Error) => {
      const pending = pendingAsyncRef.current;
      if (!pending || pending.generation !== generation) return;
      window.clearTimeout(pending.timeoutId);
      pendingAsyncRef.current = null;
      if (error) pending.reject(error);
      else pending.resolve();
    },
    [],
  );

  const stopSpeaking = useCallback(() => {
    speechGenerationRef.current += 1;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (speechSupported) {
      window.speechSynthesis.cancel();
      if (pendingAsyncRef.current?.browserPaused) window.speechSynthesis.resume();
    }
    const audio = currentAudioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.currentTime = 0;
      currentAudioRef.current = null;
    }
    cleanupAudioUrl();
    const pending = pendingAsyncRef.current;
    if (pending) {
      window.clearTimeout(pending.timeoutId);
      pendingAsyncRef.current = null;
      pending.resolve();
    }
    if (mountedRef.current) {
      setIsSpeaking(false);
      setIsLoadingAudio(false);
    }
  }, [speechSupported, cleanupAudioUrl]);

  const playAudioBlob = useCallback(
    async (
      blob: Blob,
      generation: number,
      onEnd?: () => void,
      onError?: (err: Error) => void,
      usePlaybackRate = ttsEngine === "openai",
    ): Promise<void> => {
      if (!isCurrentOperation(generation)) return;

      const audioUrl = URL.createObjectURL(blob);
      currentAudioUrl.current = audioUrl;
      setIsLoadingAudio(false);

      const audio = new Audio(audioUrl);
      if (usePlaybackRate) audio.playbackRate = speechRate;
      currentAudioRef.current = audio;
      setIsSpeaking(true);

      audio.onended = () => {
        if (
          !isCurrentOperation(generation)
          || currentAudioRef.current !== audio
        ) return;
        setIsSpeaking(false);
        currentAudioRef.current = null;
        if (currentAudioUrl.current === audioUrl) cleanupAudioUrl();
        onEnd?.();
      };

      audio.onerror = () => {
        if (
          !isCurrentOperation(generation)
          || currentAudioRef.current !== audio
        ) return;
        setIsSpeaking(false);
        setIsLoadingAudio(false);
        currentAudioRef.current = null;
        if (currentAudioUrl.current === audioUrl) cleanupAudioUrl();
        const error = new Error("音訊播放失敗");
        if (onError) {
          onError(error);
        } else {
          console.error(error);
        }
      };

      try {
        await audio.play();
      } catch (error) {
        if (
          isCurrentOperation(generation)
          && currentAudioRef.current === audio
        ) {
          currentAudioRef.current = null;
          if (currentAudioUrl.current === audioUrl) cleanupAudioUrl();
          setIsSpeaking(false);
          setIsLoadingAudio(false);
        }
        throw error;
      }
    },
    [cleanupAudioUrl, isCurrentOperation, speechRate, ttsEngine],
  );

  const speakWithAPI = useCallback(
    async (text: string, generation: number) => {
      const controller = new AbortController();
      ttsAbortRef.current = controller;

      try {
        if (!isCurrentOperation(generation)) return;
        setIsLoadingAudio(true);
        setIsSpeaking(false);

        const blob = await fetchTTSBlob(
          text,
          speechRate,
          ttsEngine,
          controller.signal,
        );
        if (!isCurrentOperation(generation)) return;
        if (ttsAbortRef.current === controller) ttsAbortRef.current = null;
        await playAudioBlob(blob, generation);
      } catch (err: unknown) {
        if (!isCurrentOperation(generation) || isAbortError(err)) return;
        setIsSpeaking(false);
        setIsLoadingAudio(false);
        const message = err instanceof Error ? err.message : "TTS API 呼叫失敗";
        throw new Error(message);
      }
    },
    [
      speechRate,
      ttsEngine,
      isCurrentOperation,
      playAudioBlob,
    ],
  );

  const speakWithBrowser = useCallback(
    (text: string, generation: number) => {
      if (!speechSupported) return;
      const voice = pickEnglishVoice();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = voice?.lang || "en-US";
      utterance.voice = voice || null;
      utterance.rate = speechRate;
      utterance.onend = () => {
        if (isCurrentOperation(generation)) setIsSpeaking(false);
      };
      utterance.onerror = () => {
        if (isCurrentOperation(generation)) setIsSpeaking(false);
      };
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    },
    [pickEnglishVoice, speechRate, speechSupported, isCurrentOperation],
  );

  const speak = useCallback(
    (text: string) => {
      if (!text.trim()) return;

      stopSpeaking();
      setSpeakingText(text);
      const generation = speechGenerationRef.current;

      if (ttsMode === "api") {
        speakWithAPI(text, generation).catch((err) => {
          console.error("TTS API error:", err);
          // 雲端語音失敗（斷線、額度用完）時改用系統語音，不然聽力題只剩選項沒有聲音。
          // speakWithAPI 對已取消／被取代的請求不會丟錯；這裡再確認一次是不是最新的一次。
          if (isCurrentOperation(generation)) speakWithBrowser(text, generation);
        });
      } else {
        speakWithBrowser(text, generation);
      }
    },
    [ttsMode, stopSpeaking, speakWithAPI, speakWithBrowser, isCurrentOperation],
  );

  // Async version of speak that returns a Promise resolving when speech ends
  const speakAsync = useCallback(
    async (text: string, options?: SpeakOptions): Promise<void> => {
      if (!text.trim()) return;

      const reportErrors = options?.reportErrors === true;
      stopSpeaking();
      setSpeakingText(text);
      const generation = speechGenerationRef.current;

      const useAudio = options?.loadAudio || ttsMode === "api";
      const timeout = options?.loadAudio || (useAudio && ttsEngine === "openai") ? 210_000 : SPEECH_TIMEOUT_MS;
      const startTimeout = () => window.setTimeout(() => {
        if (!isCurrentOperation(generation)) return;
        if (options?.loadAudio) settleAsyncSpeech(generation, new Error(SPEECH_PLAYBACK_FAILED));
        stopSpeaking();
      }, timeout);

      const ready = (audio: HTMLAudioElement | null) => {
        options?.onReady?.(paused => {
          const pending = pendingAsyncRef.current;
          if (pending?.generation !== generation) return;
          window.clearTimeout(pending.timeoutId);
          if (!paused) pending.timeoutId = startTimeout();
          if (audio) {
            if (paused) audio.pause();
            else void audio.play().catch(error => {
              if (!isAbortError(error) && currentAudioRef.current === audio) {
                audio.onerror?.(new Event("error"));
              }
            });
          } else {
            pending.browserPaused = paused;
            if (paused) window.speechSynthesis.pause();
            else window.speechSynthesis.resume();
          }
          setIsSpeaking(!paused);
        });
      };

      if (useAudio) {
        return new Promise((resolve, reject) => {
          pendingAsyncRef.current = { generation, timeoutId: startTimeout(), resolve, reject };

          const controller = new AbortController();
          ttsAbortRef.current = controller;

          (async () => {
            try {
              setIsLoadingAudio(true);
              setIsSpeaking(false);

              const blob = options?.loadAudio
                ? await options.loadAudio(controller.signal)
                : await fetchTTSBlob(text, speechRate, ttsEngine, controller.signal);
              if (!isCurrentOperation(generation)) return;
              if (ttsAbortRef.current === controller) ttsAbortRef.current = null;

              await playAudioBlob(
                blob,
                generation,
                () => {
                  settleAsyncSpeech(generation);
                },
                (err) => {
                  settleAsyncSpeech(generation, err);
                },
                options?.loadAudio ? true : undefined,
              );
              if (isCurrentOperation(generation) && currentAudioRef.current) ready(currentAudioRef.current);
            } catch (err) {
              if (!isCurrentOperation(generation)) return;
              if (isAbortError(err)) return settleAsyncSpeech(generation);
              setIsSpeaking(false);
              setIsLoadingAudio(false);
              settleAsyncSpeech(
                generation,
                err instanceof Error ? err : new Error("TTS API 呼叫失敗"),
              );
            }
          })();
        });
      } else {
        // Browser speech synthesis mode
        if (!speechSupported) {
          if (reportErrors) throw new Error(SPEECH_PLAYBACK_FAILED);
          return;
        }

        return new Promise((resolve, reject) => {
          pendingAsyncRef.current = { generation, timeoutId: startTimeout(), resolve, reject };

          const voice = pickEnglishVoice();
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = voice?.lang || "en-US";
          utterance.voice = voice || null;
          utterance.rate = speechRate;

          utterance.onend = () => {
            if (!isCurrentOperation(generation)) return;
            setIsSpeaking(false);
            settleAsyncSpeech(generation);
          };

          utterance.onerror = () => {
            if (!isCurrentOperation(generation)) return;
            setIsSpeaking(false);
            settleAsyncSpeech(
              generation,
              reportErrors ? new Error(SPEECH_PLAYBACK_FAILED) : undefined,
            );
          };

          setIsSpeaking(true);
          window.speechSynthesis.speak(utterance);
          ready(null);
        });
      }
    },
    [
      pickEnglishVoice,
      speechRate,
      speechSupported,
      ttsEngine,
      ttsMode,
      stopSpeaking,
      isCurrentOperation,
      playAudioBlob,
      settleAsyncSpeech,
    ],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopSpeaking();
    };
  }, [stopSpeaking]);

  const value: SpeechContextType = useMemo(
    () => ({
      speechRate,
      isSpeaking,
      ttsMode,
      ttsEngine,
      setTtsMode: handleSetTtsMode,
      isLoadingAudio,
      speakingText,
      speechSupported,
      speak,
      speakAsync,
      stopSpeaking,
    }),
    [
      speechRate,
      isSpeaking,
      ttsMode,
      ttsEngine,
      handleSetTtsMode,
      isLoadingAudio,
      speakingText,
      speechSupported,
      speak,
      speakAsync,
      stopSpeaking,
    ]
  );

  return (
    <SpeechContext.Provider value={value}>{children}</SpeechContext.Provider>
  );
};
