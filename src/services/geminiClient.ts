import type { GenerateContentResult, GenerateContentRequest, Part } from "firebase/ai";
import {
  GEMINI_MODEL_NAME,
  firebaseApp,
  geminiModel,
} from "../utils/firebaseUtil";
import { geminiRequestQueue } from "./geminiRequestQueue";
import { geminiCrossTabGate } from "./geminiCrossTabGate";
import { getGeminiMinimumStartIntervalMs } from "./geminiRuntimeConfig";

export type GeminiAction =
  | "word_details"
  | "translation"
  | "smart_lookup"
  | "sentence_parse"
  | "word_definition"
  | "speech_title"
  | "speech_script"
  | "game_words"
  | "sentence_review";

export interface GenerateGeminiContentOptions {
  action: GeminiAction;
  signal?: AbortSignal;
  retry?: boolean;
  onDelta?: (delta: string) => void;
}

const GEMINI_QUOTA_KEY = `${firebaseApp.options.projectId ?? "unknown-project"}:${GEMINI_MODEL_NAME}`;

/** The only application boundary allowed to invoke Firebase generateContent. */
export function generateGeminiContent(
  prompt: string | Array<string | Part> | GenerateContentRequest,
  options: GenerateGeminiContentOptions,
): Promise<GenerateContentResult> {
  return geminiRequestQueue.run(
    (signal) =>
      geminiCrossTabGate.run(
        async (providerSignal) => {
          try {
            if (options.onDelta && geminiModel.generateContentStream) {
              const result = await geminiModel.generateContentStream(prompt, { signal: providerSignal });
              // Consume both branches inside the gate, including failures on either side.
              const consume = async () => {
                for await (const chunk of result.stream) {
                  providerSignal.throwIfAborted();
                  options.onDelta?.(chunk.text());
                }
              };
              const [response] = await Promise.all([result.response, consume()]);
              const reason = response.candidates?.[0]?.finishReason;
              if (reason && reason !== "STOP") throw new Error("Incomplete Gemini translation");
              return { response };
            }
            return await geminiModel.generateContent(prompt, {
              signal: providerSignal,
            });
          } catch (error) {
            // Persist breaker/cooldown state while the provider Web Lock is
            // still held, before another tab can begin its request.
            const observation = geminiRequestQueue.observeProviderError(
              error,
              GEMINI_QUOTA_KEY,
            );
            if (observation && !observation.crossTabStatePersisted) {
              geminiCrossTabGate.blockProviderUntil(observation.blockUntil);
            }
            throw error;
          }
        },
        {
          signal,
          minIntervalMs: getGeminiMinimumStartIntervalMs,
          beforeStart: (providerSignal) =>
            geminiRequestQueue.waitForSharedAvailability(
              GEMINI_QUOTA_KEY,
              providerSignal,
            ),
        },
      ),
    {
      action: options.action,
      quotaKey: GEMINI_QUOTA_KEY,
      signal: options.signal,
      ...(options.retry === false ? { retry: false } : {}),
    },
  );
}
