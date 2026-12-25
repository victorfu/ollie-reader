export interface ShadowingFeedback {
  status: "ok" | "unclear";
  heard: string;
  praise: string;
  tips: { focus: string; advice: string }[];
  model: string;
}

export interface ShadowingAttempt {
  id: string;
  speechId: string;
  sentenceId: string;
  sentenceText: string;
  audioPath: string | null;
  durationMs: number;
  demoDurationMs: number;
  feedback: ShadowingFeedback | null;
  createdAt: Date;
}

export const SHADOWING_MAX_CHARS = 300;
export const SHADOWING_MAX_SECONDS = 30;
