import attuneFailSoft from "../../../assets/games/sweetheart-defenders/audio/attune_fail_soft.m4a";
import attuneReady from "../../../assets/games/sweetheart-defenders/audio/attune_ready.m4a";
import attuneSuccess from "../../../assets/games/sweetheart-defenders/audio/attune_success.m4a";
import bondSkillReady from "../../../assets/games/sweetheart-defenders/audio/bond_skill_ready.m4a";
import hubLoop from "../../../assets/games/sweetheart-defenders/audio/hub_loop.m4a";
import nodeUnlock from "../../../assets/games/sweetheart-defenders/audio/node_unlock.m4a";
import regionMapLoop from "../../../assets/games/sweetheart-defenders/audio/region_map_loop.m4a";
import uiBack from "../../../assets/games/sweetheart-defenders/audio/ui_back.m4a";
import uiConfirm from "../../../assets/games/sweetheart-defenders/audio/ui_confirm.m4a";
import uiLocked from "../../../assets/games/sweetheart-defenders/audio/ui_locked.m4a";
import uiSelect from "../../../assets/games/sweetheart-defenders/audio/ui_select.m4a";
import wardenTrialLoop from "../../../assets/games/sweetheart-defenders/audio/warden_trial_loop.m4a";
import wonderdexUpdate from "../../../assets/games/sweetheart-defenders/audio/wonderdex_update.m4a";
import { SFX_RECIPES, createSynth, type SynthSfxId } from "./sfxSynth";
import type { TowerArchetype } from "./types";

export type SfxId =
  | "select"
  | "place"
  | "upgrade"
  | "sell"
  | "denied"
  | "waveStart"
  | "bossWarn"
  | "cakeLost"
  | "cleared"
  | "lost"
  | "unlock"
  // 以下沒有對應的檔案，全部由 sfxSynth 合成。
  | "shotZap"
  | "shotSplat"
  | "shotChime"
  | "shotThump"
  | "enemyDefeated"
  | "ultimate"
  | "teamUltimate";

export type MusicId = "menu" | "battle" | "boss";

export type AudioSettings = {
  /** 0–1 */
  music: number;
  /** 0–1 */
  sfx: number;
  muted: boolean;
};

/**
 * 預設是靜音的。
 *
 * 這個遊戲會在瀏覽器分頁裡被打開，突然冒出音樂很擾人（在學校、在別人旁邊、
 * 或只是想安靜玩）。音量值照樣留著，所以按下開關就是正常大小聲，不用再調。
 */
export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  music: 0.4,
  sfx: 0.7,
  muted: true,
};

/**
 * 音量設定只存在這台裝置，不進雲端存檔——在平板上按靜音，不該讓爸爸的筆電
 * 也跟著沒聲音。
 */
const SETTINGS_KEY = "ollie-sweetheart-defenders-audio-v1";

/**
 * 借來的音效檔。
 *
 * 戰鬥裡的聲音現在都由 sfxSynth 合成（見 SFX_RECIPES）；這張表只剩兩個用途：
 * 還沒有合成版本的介面音（select / denied / unlock），以及瀏覽器沒有 Web Audio
 * 時的退路。新增的音效（射擊、打倒敵人、絕招）沒有檔案，退路就是安靜。
 */
const SFX_SOURCE: Partial<Record<SfxId, string>> = {
  select: uiSelect,
  place: uiConfirm,
  upgrade: attuneSuccess,
  sell: uiBack,
  denied: uiLocked,
  waveStart: bondSkillReady,
  bossWarn: nodeUnlock,
  cakeLost: attuneFailSoft,
  cleared: attuneReady,
  lost: attuneFailSoft,
  unlock: wonderdexUpdate,
};

/** 同一個音效的最短間隔，避免一次漏好幾塊蛋糕時疊成一團噪音。 */
const SFX_THROTTLE_MS: Partial<Record<SfxId, number>> = {
  cakeLost: 220,
  select: 60,
  // 一發範圍攻擊可以同時打倒一整群。
  enemyDefeated: 110,
  // 一波裡有兩隻 Boss 時只警告一次。
  bossWarn: 1500,
};

/**
 * 所有射擊聲共用的最短間隔。
 *
 * 場上最多十九座塔，速射塔一秒開好幾槍；每一發都出聲就是一面噪音牆。四種
 * 射擊聲共用同一個節流，所以不管場上有幾座塔、幾種塔，一秒最多七聲左右
 * ——聽得出「有在打」，也聽得出現在主要是哪一種塔在開火。
 */
const SHOT_THROTTLE_MS = 140;
const SHOT_THROTTLE_KEY = "shot";

/** 每種打法開火時的聲音。應援塔不開火。 */
const SHOT_SFX_BY_ARCHETYPE: Record<TowerArchetype, SfxId | null> = {
  rapid: "shotZap",
  sniper: "shotZap",
  syrup: "shotSplat",
  vine: "shotSplat",
  lullaby: "shotChime",
  burst: "shotThump",
  cannon: "shotThump",
  cheer: null,
};

export function shotSfxFor(archetype: TowerArchetype): SfxId | null {
  return SHOT_SFX_BY_ARCHETYPE[archetype];
}

function isSynthId(id: SfxId): id is SynthSfxId {
  return id in SFX_RECIPES;
}

const MUSIC_SOURCE: Record<MusicId, string> = {
  menu: hubLoop,
  battle: regionMapLoop,
  boss: wardenTrialLoop,
};

const FADE_STEP_MS = 40;
const FADE_MS = 500;

let settings: AudioSettings = DEFAULT_AUDIO_SETTINGS;
let currentMusicId: MusicId | null = null;
let musicElement: HTMLAudioElement | null = null;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
const lastPlayedAt = new Map<string, number>();
const synth = createSynth();
/** 分頁可見性與「互動後喚醒 AudioContext」的監聽有沒有掛上。 */
let lifecycleAttached = false;
/** 瀏覽器要等使用者互動過才准播音樂；擋下來的話先記著，等第一次互動再補播。 */
let pendingMusic: MusicId | null = null;
let unlockListenerAttached = false;
let unlockListener: (() => void) | null = null;

export function readAudioSettings(): AudioSettings {
  if (typeof window === "undefined") return DEFAULT_AUDIO_SETTINGS;

  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_AUDIO_SETTINGS;
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_AUDIO_SETTINGS;
  }
}

export function normalizeSettings(raw: unknown): AudioSettings {
  if (typeof raw !== "object" || raw === null) return DEFAULT_AUDIO_SETTINGS;
  const record = raw as Record<string, unknown>;

  return {
    music: clampVolume(record.music, DEFAULT_AUDIO_SETTINGS.music),
    sfx: clampVolume(record.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
    // 明確存成 false 代表玩家自己開過聲音，那要留住；缺欄位或亂七八糟的值
    // 才回預設（靜音）。
    muted:
      typeof record.muted === "boolean"
        ? record.muted
        : DEFAULT_AUDIO_SETTINGS.muted,
  };
}

export function applyAudioSettings(next: AudioSettings): void {
  settings = next;
  attachAudioLifecycle();

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // 無痕模式：這一場照樣有聲音，只是設定不會留下來。
    }
  }

  if (next.muted) {
    // 取消尚未完成的換曲與手勢補播，保留 currentMusicId 供解除靜音時接續。
    clearFade();
    clearPendingMusic();
    musicElement?.pause();
    return;
  }

  // 解除靜音通常發生在點擊開關的當下——正是瀏覽器允許啟動 AudioContext 的
  // 時機。靜音時則完全不建立：預設靜音的人不該為了聽不到的東西佔一個音訊裝置。
  synth.prepare();

  // 靜音時根本沒開始放，所以解除靜音要從頭把曲子接起來。
  if (!currentMusicId) return;
  if (!musicElement || musicElement.paused || !musicElement.src) {
    startTrack(currentMusicId);
  } else {
    musicElement.volume = next.music;
  }
}

export function playSfx(id: SfxId): void {
  if (settings.muted || settings.sfx <= 0) return;
  // 分頁藏起來時模擬是凍結的，不該有聲音。
  if (isHidden()) return;

  const throttleKey = id.startsWith("shot") ? SHOT_THROTTLE_KEY : id;
  const throttle =
    throttleKey === SHOT_THROTTLE_KEY ? SHOT_THROTTLE_MS : SFX_THROTTLE_MS[id];
  if (throttle) {
    const now = Date.now();
    if (now - (lastPlayedAt.get(throttleKey) ?? 0) < throttle) return;
    lastPlayedAt.set(throttleKey, now);
  }

  attachAudioLifecycle();

  // 有 Web Audio 就現場合成；同時發聲數的上限在 synth 裡面。
  if (isSynthId(id) && synth.available) {
    synth.play(id, settings.sfx);
    return;
  }

  const source = SFX_SOURCE[id];
  if (!source || typeof Audio === "undefined") return;

  try {
    // 每次都開一個新的元素，同一個音效才能重疊播放。
    const audio = new Audio(source);
    audio.volume = settings.sfx;
    void audio.play().catch(() => {
      // 還沒互動過就被擋下來；音效不像音樂需要補播，直接放掉。
    });
  } catch {
    // 音訊不可用時不該讓遊戲爆掉。
  }
}

export function playMusic(id: MusicId | null): void {
  if (typeof Audio === "undefined") return;
  if (id === currentMusicId) return;

  currentMusicId = id;
  if (id !== null) attachAudioLifecycle();

  if (id === null) {
    fadeTo(0, () => {
      musicElement?.pause();
    });
    return;
  }

  // 靜音時連載都不要載——背景音樂是整包資源裡最大的，預設靜音的人不該
  // 為了他不會聽到的東西付下載成本。
  if (settings.muted) return;

  // 已經在放別的曲子就先淡出，換曲不會啪一聲。
  if (musicElement && !musicElement.paused) {
    fadeTo(0, () => startTrack(id));
  } else {
    startTrack(id);
  }
}

function startTrack(id: MusicId): void {
  if (settings.muted || currentMusicId !== id) return;
  // 分頁藏著的時候不開始放；currentMusicId 已經記著，回來時會接上。
  if (isHidden()) return;

  if (!musicElement) {
    musicElement = new Audio();
    musicElement.loop = true;
  }

  // HTMLMediaElement.src 讀回來是瀏覽器正規化後的絕對 URL，Vite 匯入的資產則可能
  // 是相對路徑。直接比字串會永遠不相等，解除靜音時便重設 src、把歌曲洗回開頭。
  if (!isSameSource(musicElement.src, MUSIC_SOURCE[id])) {
    musicElement.src = MUSIC_SOURCE[id];
  }
  musicElement.volume = 0;

  void musicElement
    .play()
    .then(() => {
      // 這次 play 完成前可能已經離開遊戲或換曲；舊 Promise 不可以把音樂復活。
      if (settings.muted || currentMusicId !== id) {
        // 所有曲目共用同一個 audio element；若已切到另一首，不能由舊 Promise
        // pause，否則反而會把新曲停掉。真正的 stop 已有 fade/pause 負責收尾。
        return;
      }
      // play 還沒完成分頁就被藏起來了：不要在背景開始唱。
      if (isHidden()) {
        musicElement?.pause();
        return;
      }
      clearPendingMusic();
      fadeTo(settings.music);
    })
    .catch(() => {
      // autoplay 的拒絕也是非同步的。若期間已 stop，就不要再掛一個過期的補播。
      if (!settings.muted && currentMusicId === id) queueUnlock(id);
    });
}

function isSameSource(current: string, expected: string): boolean {
  if (!current) return false;

  try {
    const base =
      typeof document === "undefined" ? undefined : document.baseURI;
    return current === new URL(expected, base).href;
  } catch {
    // 非瀏覽器測試環境或不合法 URL：退回原字串比較，音訊仍可 fail-soft。
    return current === expected;
  }
}

export function stopMusic(): void {
  clearPendingMusic();
  playMusic(null);
}

function isHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/**
 * 分頁被藏起來（切分頁、鎖螢幕、iPad 回主畫面）時 rAF 會停，模擬等於凍結，
 * 但 <audio> 與 AudioContext 不會自己停——音樂會對著一個看不到的畫面繼續唱。
 *
 * 藏起來：暫停音樂、暫停合成器。回來：只有「本來就該在放」時才接回去
 * （沒靜音、而且有一首目前的曲子）；被 stopMusic 停掉的、靜音中的都不會復活。
 */
function onVisibilityChange(): void {
  if (isHidden()) {
    // 換曲的淡出淡入進行到一半也要停，不然計時器跑完會在背景把新曲播起來。
    clearFade();
    musicElement?.pause();
    synth.suspend();
    return;
  }

  if (settings.muted) return;
  synth.resume();
  if (currentMusicId) startTrack(currentMusicId);
}

/**
 * 使用者每次互動時試著喚醒 AudioContext。
 *
 * 設定是從 localStorage 讀回來的（上次開著聲音），那一刻不是使用者互動，
 * AudioContext 建得出來但起不來；要等第一次點擊或按鍵才能 resume。
 */
function onUserGesture(): void {
  if (settings.muted || isHidden()) return;
  synth.prepare();
}

const GESTURE_EVENTS = ["pointerdown", "keydown", "touchend"] as const;

/**
 * 掛上分頁可見性與互動喚醒的監聽。重複呼叫只會掛一次。
 *
 * 播放函式自己會呼叫它，所以平常不需要手動掛；公開出來是給 useAudioSettings
 * 在掛載時明確配對 disposeAudio 用的。
 */
export function attachAudioLifecycle(): void {
  if (lifecycleAttached || typeof document === "undefined") return;
  lifecycleAttached = true;

  document.addEventListener("visibilitychange", onVisibilityChange);
  if (typeof window !== "undefined") {
    for (const type of GESTURE_EVENTS) {
      window.addEventListener(type, onUserGesture, { passive: true });
    }
  }
}

/**
 * 離開遊戲時收拾：停掉音樂、拆掉所有監聽、關掉 AudioContext。
 *
 * 之後再呼叫任何播放函式都會重新把需要的東西建起來，所以 React StrictMode
 * 的「掛載 → 卸載 → 再掛載」不會讓聲音壞掉。
 */
export function disposeAudio(): void {
  clearFade();
  clearPendingMusic();
  musicElement?.pause();
  currentMusicId = null;
  lastPlayedAt.clear();
  synth.close();

  if (!lifecycleAttached) return;
  lifecycleAttached = false;

  if (typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", onVisibilityChange);
  }
  if (typeof window !== "undefined") {
    for (const type of GESTURE_EVENTS) {
      window.removeEventListener(type, onUserGesture);
    }
  }
}

function clearFade(): void {
  if (fadeTimer !== null) clearInterval(fadeTimer);
  fadeTimer = null;
}

function fadeTo(target: number, onDone?: () => void): void {
  if (!musicElement) {
    onDone?.();
    return;
  }

  clearFade();
  const element = musicElement;
  const step = ((target - element.volume) * FADE_STEP_MS) / FADE_MS;

  fadeTimer = setInterval(() => {
    const next = element.volume + step;
    const done = step >= 0 ? next >= target : next <= target;

    element.volume = clamp01(done ? target : next);
    if (!done) return;

    clearFade();
    onDone?.();
  }, FADE_STEP_MS);
}

/** 自動播放被擋下來時，掛一次性的互動監聽，等使用者一碰畫面就補播。 */
function queueUnlock(id: MusicId | null): void {
  pendingMusic = id;
  if (unlockListenerAttached || typeof window === "undefined") return;

  unlockListenerAttached = true;
  const resume = () => {
    window.removeEventListener("pointerdown", resume);
    window.removeEventListener("keydown", resume);
    unlockListenerAttached = false;
    unlockListener = null;

    const queued = pendingMusic;
    pendingMusic = null;
    if (queued) {
      currentMusicId = null;
      playMusic(queued);
    }
  };

  unlockListener = resume;
  window.addEventListener("pointerdown", resume, { once: true });
  window.addEventListener("keydown", resume, { once: true });
}

/** 離開遊戲或成功開始播放後，取消仍在等待手勢的舊曲。 */
function clearPendingMusic(): void {
  pendingMusic = null;
  if (!unlockListener || typeof window === "undefined") return;

  window.removeEventListener("pointerdown", unlockListener);
  window.removeEventListener("keydown", unlockListener);
  unlockListener = null;
  unlockListenerAttached = false;
}

function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return clamp01(value);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
