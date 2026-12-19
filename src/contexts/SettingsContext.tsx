import { useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { useAuth } from "../hooks/useAuth";
import { getUserSettings, saveUserSettings } from "../services/settingsService";
import { SettingsContext } from "./SettingsContextType";
import type {
  TTSMode,
  TTSEngine,
  ReadingMode,
  ComputeMode,
  VocabularyPanelMode,
} from "../types/pdf";
import {
  readVocabularyPanelMode,
  writeVocabularyPanelMode,
} from "../utils/vocabularyPanelPreferences";
import { getComputeMode, setComputeMode } from "../services/localBackend";

interface SettingsProviderProps {
  children: ReactNode;
}

const SHOW_CHINESE_TRANSLATION_KEY = "ollie-reader-show-chinese-translation";

const getShowChineseTranslationFromStorage = (): boolean => {
  try {
    const stored = localStorage.getItem(SHOW_CHINESE_TRANSLATION_KEY);
    if (stored === "true") return true;
    if (stored === "false") return false;
  } catch {
    // localStorage not available
  }
  return false; // default: hide Chinese, show English-to-English
};

export const SettingsProvider = ({ children }: SettingsProviderProps) => {
  const { user } = useAuth();
  const [ttsMode, setTtsMode] = useState<TTSMode>("browser");
  const [ttsEngine, setTtsEngine] = useState<TTSEngine>("edge");
  const [speechRate, setSpeechRate] = useState<number>(1);
  const [readingMode, setReadingMode] = useState<ReadingMode>("word");
  const [showChineseTranslation, setShowChineseTranslation] = useState<boolean>(
    getShowChineseTranslationFromStorage,
  );
  const [computeMode, setComputeModeState] = useState<ComputeMode>(getComputeMode);
  const [vocabularyPanelMode, setVocabularyPanelMode] =
    useState<VocabularyPanelMode>(readVocabularyPanelMode);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load user settings when user logs in
  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      setTtsEngine("edge");
      if (!user) {
        setTtsMode("browser"); // Default when logged out
        setSpeechRate(1); // Default when logged out
        setReadingMode("word"); // Default when logged out
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const settings = await getUserSettings(user.uid);
        if (!active) return;
        if (settings) {
          setTtsEngine(settings.ttsEngine ?? "edge");
          setTtsMode(settings.ttsMode);
          setSpeechRate(settings.speechRate ?? 1);
          setReadingMode(settings.readingMode ?? "word");
        } else {
          // No settings found, use defaults
          setTtsMode("api");
          setSpeechRate(1);
          setReadingMode("word");
        }
      } catch (err) {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : "Failed to load settings";
        setError(message);
        console.error("Error loading settings:", err);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadSettings();
    return () => { active = false; };
  }, [user]);

  // Generic setting update helper (for Firestore-synced settings)
  const updateSetting = useCallback(
    async (
      changes: Parameters<typeof saveUserSettings>[1],
      apply: () => void,
    ): Promise<void> => {
      if (!user) {
        setError("User not authenticated");
        return;
      }

      setError(null);

      try {
        await saveUserSettings(user.uid, changes);
        apply();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to update settings";
        setError(message);
        throw err;
      }
    },
    [user],
  );

  const updateTtsMode = useCallback(
    (mode: TTSMode, engine: TTSEngine = "edge") =>
      updateSetting({ ttsMode: mode, ttsEngine: engine }, () => {
        setTtsMode(mode);
        setTtsEngine(engine);
      }),
    [updateSetting],
  );

  const updateSpeechRate = useCallback(
    (rate: number) => updateSetting({ speechRate: rate }, () => setSpeechRate(rate)),
    [updateSetting],
  );

  const updateReadingMode = useCallback(
    (mode: ReadingMode) => updateSetting({ readingMode: mode }, () => setReadingMode(mode)),
    [updateSetting],
  );

  const updateShowChineseTranslation = useCallback((show: boolean) => {
    try {
      localStorage.setItem(SHOW_CHINESE_TRANSLATION_KEY, String(show));
    } catch {
      // localStorage not available
    }
    setShowChineseTranslation(show);
  }, []);

  const updateComputeMode = useCallback((mode: ComputeMode) => {
    setComputeMode(mode);
    setComputeModeState(mode);
  }, []);

  const updateVocabularyPanelMode = useCallback((mode: VocabularyPanelMode) => {
    writeVocabularyPanelMode(mode);
    setVocabularyPanelMode(mode);
  }, []);

  const value = useMemo(
    () => ({
      ttsMode,
      ttsEngine,
      speechRate,
      readingMode,
      showChineseTranslation,
      computeMode,
      vocabularyPanelMode,
      loading,
      error,
      updateTtsMode,
      updateSpeechRate,
      updateReadingMode,
      updateShowChineseTranslation,
      updateComputeMode,
      updateVocabularyPanelMode,
    }),
    [
      ttsMode,
      ttsEngine,
      speechRate,
      readingMode,
      showChineseTranslation,
      computeMode,
      vocabularyPanelMode,
      loading,
      error,
      updateTtsMode,
      updateSpeechRate,
      updateReadingMode,
      updateShowChineseTranslation,
      updateComputeMode,
      updateVocabularyPanelMode,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
};
