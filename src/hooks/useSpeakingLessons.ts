import { useCallback, useEffect, useRef, useState } from "react";
import { listLessons } from "../services/speakingLessonService";
import type { SpeakingLesson } from "../types/speakingLesson";
import { logger } from "../utils/logger";

export function useSpeakingLessons() {
  const [lessons, setLessons] = useState<SpeakingLesson[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await listLessons();
      if (!mounted.current) return;
      setLessons(next);
      setError(undefined);
    } catch (e) {
      logger.error("Failed to list speaking lessons", e);
      if (mounted.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mounted.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  return { lessons, isLoading, error, refresh };
}
