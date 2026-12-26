import type { QueryDocumentSnapshot } from "../utils/firestore";

export interface VocabularyWord {
  id?: string;
  word: string;
  userId: string;

  // Word details
  emoji?: string;
  definitions: Definition[];
  examples: Example[];
  synonyms: string[];
  antonyms: string[];

  // Context from PDF
  sourceContext?: string;
  sourcePdfName?: string;
  sourcePage?: number;

  // Organization
  tags: string[];
  difficulty?: "easy" | "medium" | "hard";

  // Metadata
  createdAt: Date;
  updatedAt: Date;
  reviewCount: number;
  lastReviewedAt?: Date;

  // Review statistics for smart selection
  forgotCount?: number;
  rememberedCount?: number;
}

// Review mode types
export type ReviewMode = "smart" | "tag";

export interface Definition {
  partOfSpeech: string; // noun, verb, adjective, etc.
  definition: string;
  definitionChinese?: string;
}

export interface Example {
  sentence: string;
  translation?: string;
}

export interface VocabularyFilters {
  searchQuery?: string;
  tags?: string[];
  difficulty?: "easy" | "medium" | "hard";
  sortBy?: "createdAt" | "word" | "reviewCount";
  sortOrder?: "asc" | "desc";
  limit?: number;
  cursorSnapshot?: QueryDocumentSnapshot;
  cursor?: string; // Last document ID for pagination
}

export interface VocabularyResult {
  words: VocabularyWord[];
  hasMore: boolean;
  lastDocId?: string;
  lastSnapshot?: QueryDocumentSnapshot;
}

export interface VocabularySearchOptions {
  /** `null` returns every matching word (used by the full-library search). */
  limit?: number | null;
  mode?: "prefix" | "contains";
}

export const DEFAULT_PAGE_SIZE = 50;
