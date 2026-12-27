import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "./useAuth";
import {
  createSpeech,
  deleteSpeech as deleteSpeechService,
  duplicateSpeech as duplicateSpeechService,
  ensureSpeechesAndMigrate,
  getDefaultSpeechId,
  saveDefaultSpeechId,
  watchSpeechWordCounts,
  renameSpeech as renameSpeechService,
  updateSpeechTitle,
} from "../services/speechService";
import type { Speech } from "../types/sentencePractice";
import { logger } from "../utils/logger";

const STORAGE_KEY = "ollie:currentSpeechId";

export const useSpeeches = () => {
  const { user } = useAuth();
  const userId = user?.uid;
  const generation = useRef<symbol | null>(null);
  const [defaultSpeechId, setDefaultSpeechId] = useState<string | null>(null);
  const [speeches, setSpeeches] = useState<Speech[]>([]);
  const [currentSpeechId, setCurrentSpeechIdState] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [totals, setTotals] = useState<{
    userId: string;
    counts: Map<string, number> | null;
  } | null>(null);

  useEffect(() => {
    if (!userId) return;
    return watchSpeechWordCounts(userId, (counts) => setTotals({ userId, counts }));
  }, [userId]);

  const setCurrentSpeechId = useCallback((id: string | null) => {
    setCurrentSpeechIdState(id);
    if (id) {
      try {
        localStorage.setItem(STORAGE_KEY, id);
      } catch {
        /* ignore */
      }
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const request = Symbol();
    generation.current = request;
    setLoading(true);
    setError(null);
    try {
      const [list, savedId] = await Promise.all([
        ensureSpeechesAndMigrate(userId),
        getDefaultSpeechId(userId).catch((err) => {
          logger.warn("Failed to load the default speech", err);
          return null;
        }),
      ]);
      if (request !== generation.current) return;
      setSpeeches(list);
      const defaultId = list.find((s) => s.id === savedId)?.id ?? null;
      setDefaultSpeechId(defaultId);

      // Only use the last selection if no valid account default exists.
      let preferred: string | null = null;
      try {
        preferred = localStorage.getItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
      const lastId = list.find((s) => s.id === preferred)?.id;
      setCurrentSpeechId(defaultId ?? lastId ?? list[0]?.id ?? null);
    } catch (err) {
      if (request !== generation.current) return;
      logger.error("Failed to load speeches:", err);
      setError("載入演講版本失敗");
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [userId, setCurrentSpeechId]);

  useEffect(() => {
    void refresh();
    return () => {
      generation.current = null;
    };
  }, [refresh]);

  const changeDefault = useCallback(async (id: string | null) => {
    if (!userId) return;
    const request = generation.current;
    await saveDefaultSpeechId(userId, id);
    if (request === generation.current) setDefaultSpeechId(id);
  }, [userId]);

  const create = useCallback(
    async (name: string): Promise<Speech | null> => {
      if (!user) return null;
      const speech = await createSpeech(user.uid, name);
      setSpeeches((prev) => [...prev, speech]);
      setCurrentSpeechId(speech.id);
      return speech;
    },
    [user, setCurrentSpeechId],
  );

  const duplicate = useCallback(
    async (sourceSpeechId: string, newName: string): Promise<Speech | null> => {
      if (!user) return null;
      const speech = await duplicateSpeechService(
        user.uid,
        sourceSpeechId,
        newName,
        speeches.find((s) => s.id === sourceSpeechId)?.title,
      );
      setSpeeches((prev) => [...prev, speech]);
      setCurrentSpeechId(speech.id);
      return speech;
    },
    [user, speeches, setCurrentSpeechId],
  );

  const rename = useCallback(async (speechId: string, name: string) => {
    await renameSpeechService(speechId, name);
    setSpeeches((prev) =>
      prev.map((s) =>
        s.id === speechId ? { ...s, name, updatedAt: new Date() } : s,
      ),
    );
  }, []);

  const updateTitle = useCallback(async (speechId: string, title: string) => {
    const trimmed = title.trim();
    await updateSpeechTitle(speechId, trimmed);
    setSpeeches((prev) =>
      prev.map((s) =>
        s.id === speechId
          ? { ...s, title: trimmed || undefined, updatedAt: new Date() }
          : s,
      ),
    );
  }, []);

  const remove = useCallback(
    async (speechId: string) => {
      if (!user) return;
      await deleteSpeechService(user.uid, speechId);
      setSpeeches((prev) => prev.filter((s) => s.id !== speechId));
      setDefaultSpeechId((id) => (id === speechId ? null : id));
      if (currentSpeechId === speechId) {
        const remaining = speeches.filter((s) => s.id !== speechId);
        const fallback = remaining.find((s) => s.id === defaultSpeechId) ?? remaining[0];
        setCurrentSpeechId(fallback?.id ?? null);
      }
    },
    [user, speeches, currentSpeechId, defaultSpeechId, setCurrentSpeechId],
  );

  return {
    speeches,
    wordCounts: totals && totals.userId === userId ? totals.counts : null,
    defaultSpeechId,
    changeDefault,
    currentSpeechId,
    setCurrentSpeechId,
    loading,
    error,
    refresh,
    create,
    duplicate,
    rename,
    updateTitle,
    remove,
  };
};
