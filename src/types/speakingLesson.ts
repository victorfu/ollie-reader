import type { LessonCategory, TopicCard } from "../../server/src/shared/speakingLesson";

export type { LessonCategory, TopicCard };

/** "uploaded": pages are stored, and the topic card is made the first time the lesson is opened. */
export type LessonStatus = "uploading" | "uploaded" | "preparing" | "ready" | "failed";

export interface SpeakingLesson {
  id: string;
  classIds: string[];
  classDates: string[];
  latestClassDate: string;
  category: LessonCategory;
  level?: number;
  unit?: number;
  titleEn: string;
  titleZh?: string;
  sourceFileName: string;
  /** The original PDF in `pdfFiles`; lessons made before it was kept have only page images. */
  pdfFileId?: string;
  pageCount: number;
  coverPath?: string;
  pagePaths: string[];
  pageTexts: string[];
  topicCard?: TopicCard;
  status: LessonStatus;
  preparedAt?: Date;
  preparedWithModel?: string;
  lastSession?: { sessionId: string; endedAt: Date; studentSpeakingSec: number };
  sessionCount: number;
}

export interface TranscriptEntry {
  speaker: "student" | "teacher";
  text: string;
  startMs: number;
  endMs: number;
}

export interface Recast {
  said: string;
  better: string;
  atMs: number;
}

export interface SpeakingSession {
  id: string;
  lessonId: string;
  startedAt: Date;
  endedAt: Date;
  durationSec: number;
  studentSpeakingSec: number;
  studentUtteranceCount: number;
  keywordsUsed: string[];
  transcript: TranscriptEntry[];
  corrections: Recast[];
  audioPath?: string;
  /** Lesson time (ms) at which the recording starts; transcript times minus this give audio positions. */
  recordingOffsetMs?: number;
  model: string;
}

export interface PreparePayload {
  titleEn: string;
  titleZh?: string;
  category: LessonCategory;
  pages: { pageIndex: number; text: string; imageDataUrl?: string }[];
}
