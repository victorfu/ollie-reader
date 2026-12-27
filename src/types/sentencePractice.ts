export type SpeechStyle = "natural" | "competition" | "dramatic";

export interface PracticeSentence {
  id?: string;
  english: string;
  chinese: string;
  userId: string;
  speechId: string;
  order?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface Speech {
  id: string;
  userId: string;
  name: string;
  /** Shown instead of the version name when set. */
  title?: string;
  description?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SentencePracticeFilters {
  sortBy?: "createdAt" | "order";
  sortOrder?: "asc" | "desc";
  limit?: number;
  cursor?: string; // Last document ID for pagination
}

export interface SentencePracticeResult {
  sentences: PracticeSentence[];
  hasMore: boolean;
  lastDocId?: string;
}

export const DEFAULT_SENTENCE_PAGE_SIZE = 50;
export const DEFAULT_SPEECH_NAME = "預設";
