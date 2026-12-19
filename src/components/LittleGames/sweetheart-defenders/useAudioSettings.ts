import { useCallback, useEffect, useState } from "react";
import {
  applyAudioSettings,
  attachAudioLifecycle,
  disposeAudio,
  readAudioSettings,
  type AudioSettings,
} from "./audio";

export type AudioControls = {
  settings: AudioSettings;
  setMuted: (muted: boolean) => void;
  setMusicVolume: (volume: number) => void;
  setSfxVolume: (volume: number) => void;
};

/**
 * 音量設定。
 *
 * audio.ts 是模組層級的單例（播放本來就是全域的事），這個 hook 只負責讓
 * React 那一層看得到目前的值，並把改動同步下去。
 */
export function useAudioSettings(): AudioControls {
  const [settings, setSettings] = useState<AudioSettings>(() => {
    const initial = readAudioSettings();
    applyAudioSettings(initial);
    return initial;
  });

  // 分頁藏起來時要暫停聲音、使用者互動時要喚醒 AudioContext——這些監聽跟著
  // 遊戲畫面的生命週期：進來掛上，離開拆掉並把 AudioContext 關掉。
  useEffect(() => {
    attachAudioLifecycle();
    return disposeAudio;
  }, []);

  const update = useCallback((patch: Partial<AudioSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      applyAudioSettings(next);
      return next;
    });
  }, []);

  return {
    settings,
    setMuted: useCallback((muted: boolean) => update({ muted }), [update]),
    setMusicVolume: useCallback((music: number) => update({ music }), [update]),
    setSfxVolume: useCallback((sfx: number) => update({ sfx }), [update]),
  };
}
