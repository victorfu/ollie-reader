import { useEffect, useMemo, useState } from "react";
import { getCharacter } from "./data/characters";
import { candidateSquads, type TrialResult } from "./engine/autoSquad";
import type { LevelSpec, TowerCharacter } from "./types";

type Update = { result?: TrialResult; done?: number; finished?: boolean };

// 相同關卡及名單重開時直接沿用，離開頁面即失效，不儲存玩家資料。
const cache = new Map<string, TrialResult>();

export function useAutoSquad(level: LevelSpec | undefined, available: TowerCharacter[]) {
  // 雲端重新整理可能傳回相同名單的新陣列，避免焦點切換讓試打重頭開始。
  const roster = available.map((pet) => pet.id).join(",");
  const request = useMemo(() => {
    if (!level) return;
    const key = JSON.stringify([level.id, !!level.elite, roster]);
    const owned = roster.split(",").flatMap((id) => getCharacter(id) ?? []);
    return { key, level, candidates: candidateSquads(level, owned) };
  }, [level, roster]);
  const [update, setUpdate] = useState<(Update & { request: typeof request }) | null>(null);
  const cached = request && cache.get(request.key);

  useEffect(() => {
    if (!request || cached || !request.candidates.length) return;
    const { level, candidates, key } = request;
    let latest: TrialResult | undefined;
    let worker: Worker | undefined;
    let active = true;
    const stop = () => {
      active = false;
      worker?.terminate();
      clearTimeout(timer);
    };
    const fallback = () => {
      if (!active) return;
      stop();
      // 不支援背景執行或裝置太慢時仍可用估算隊伍出發。
      setUpdate({ request, result: latest, finished: true });
    };
    const timer = setTimeout(fallback, 20000);
    try {
      worker = new Worker(new URL("./engine/autoSquad.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Update>) => {
        if (!active) return;
        latest = data.result;
        if (data.finished) {
          if (data.result) cache.set(key, data.result);
          stop();
        }
        setUpdate({ ...data, request });
      };
      worker.onerror = fallback;
      worker.onmessageerror = fallback;
      worker.postMessage({ level, candidates });
    } catch {
      queueMicrotask(fallback);
    }
    return stop;
  }, [request, cached]);

  const current = update?.request === request ? update : undefined;
  const candidates = request?.candidates ?? [];
  const result = cached ?? current?.result;
  return {
    ids: result?.ids ?? candidates[0] ?? [],
    result,
    busy: !!level && !!candidates.length && !cached && !current?.finished,
    done: current?.done ?? 0,
    total: candidates.length,
  };
}
