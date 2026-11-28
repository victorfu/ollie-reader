import { useEffect, useRef, useState } from "react";
import { getSignedUrl } from "../services/speakingLessonService";
import { logger } from "../utils/logger";

/** Resolves Supabase cover paths to signed URLs, caching one URL per path. */
export function useCoverUrls(paths: (string | undefined)[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());
  const key = paths.filter(Boolean).join("|");

  useEffect(() => {
    let cancelled = false;
    for (const path of key ? key.split("|") : []) {
      if (requested.current.has(path)) continue;
      requested.current.add(path);
      getSignedUrl(path)
        .then((url) => {
          if (!cancelled) setUrls((prev) => ({ ...prev, [path]: url }));
        })
        .catch((e) => {
          requested.current.delete(path);
          logger.error("Cover URL failed", e);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [key]);

  return urls;
}
