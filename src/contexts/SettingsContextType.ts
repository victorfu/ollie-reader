import { createContext } from "react";
import type {
  TTSMode,
  TTSEngine,
  ReadingMode,
  VocabularyPanelMode,
} from "../types/pdf";

export type SettingsContextValue = {
  ttsMode: TTSMode;
  ttsEngine: TTSEngine;
  speechRate: number;
  readingMode: ReadingMode;
  showChineseTranslation: boolean;
  vocabularyPanelMode: VocabularyPanelMode;
  loading: boolean;
  error: string | null;
  updateTtsMode: (mode: TTSMode, engine?: TTSEngine) => Promise<void>;
  updateSpeechRate: (rate: number) => Promise<void>;
  updateReadingMode: (mode: ReadingMode) => Promise<void>;
  updateShowChineseTranslation: (show: boolean) => void;
  updateVocabularyPanelMode: (mode: VocabularyPanelMode) => void;
};

export const SettingsContext = createContext<SettingsContextValue | undefined>(
  undefined,
);
