/**
 * 用 Web Audio 合成的音效。
 *
 * 原本的音效全部是從別的遊戲借來的檔案（attune_*、ui_*），聽起來跟甜點店
 * 沒什麼關係，而且每一聲都要開一個 <audio> 元素。這裡改成用振盪器 + 音量
 * 包絡線現場合成：不用下載任何東西，每個音效就是一小段「幾個音、各自多高、
 * 多長、多大聲」的配方。
 *
 * 這個模組只管「把一個配方排進 AudioContext」；靜音、音量、節流、分頁隱藏
 * 這些規則在 audio.ts。
 */

export type Tone = {
  wave: OscillatorType;
  /** 起始頻率（Hz） */
  from: number;
  /** 結束頻率（Hz）；不填就是固定音高 */
  to?: number;
  /** 這個音在音效開始後多久響（秒） */
  at: number;
  /** 長度（秒） */
  dur: number;
  /** 峰值音量（0–1），之後還會乘上玩家設定的音效音量 */
  gain: number;
};

export type SfxRecipe = {
  tones: Tone[];
  /**
   * 背景型的聲音（射擊、打倒敵人）：一秒可能觸發很多次，所以音量小、
   * 而且同時發聲數的上限比單次事件低很多。
   */
  ambient?: boolean;
};

export type SynthSfxId =
  | "place"
  | "upgrade"
  | "sell"
  | "shotZap"
  | "shotSplat"
  | "shotChime"
  | "shotThump"
  | "enemyDefeated"
  | "cakeLost"
  | "waveStart"
  | "bossWarn"
  | "ultimate"
  | "teamUltimate"
  | "cleared"
  | "lost";

// 音名對應的頻率，配方裡用得到的那幾個。
const G3 = 196;
const C4 = 262;
const E4 = 330;
const G4 = 392;
const C5 = 523;
const E5 = 659;
const G5 = 784;
const C6 = 1047;
const G6 = 1568;
const C7 = 2093;

export const SFX_RECIPES: Record<SynthSfxId, SfxRecipe> = {
  // 放塔：「啵」一聲往上，再一個小小的叮。
  place: {
    tones: [
      { wave: "sine", from: 420, to: 780, at: 0, dur: 0.09, gain: 0.18 },
      { wave: "sine", from: C6, at: 0.07, dur: 0.1, gain: 0.09 },
    ],
  },
  // 升級：往上的三連音。
  upgrade: {
    tones: [
      { wave: "triangle", from: C5, at: 0, dur: 0.12, gain: 0.14 },
      { wave: "triangle", from: E5, at: 0.07, dur: 0.12, gain: 0.14 },
      { wave: "triangle", from: G5, at: 0.14, dur: 0.2, gain: 0.14 },
    ],
  },
  // 賣掉：往下的兩個音，像硬幣掉進罐子。
  sell: {
    tones: [
      { wave: "triangle", from: G5, at: 0, dur: 0.09, gain: 0.13 },
      { wave: "triangle", from: C5, at: 0.08, dur: 0.14, gain: 0.13 },
    ],
  },
  // 速射 / 狙擊：短促往下的「咻」。
  shotZap: {
    ambient: true,
    tones: [{ wave: "square", from: 1400, to: 700, at: 0, dur: 0.06, gain: 0.03 }],
  },
  // 糖漿 / 藤蔓：軟軟的「噗」。
  shotSplat: {
    ambient: true,
    tones: [{ wave: "sine", from: 420, to: 180, at: 0, dur: 0.09, gain: 0.06 }],
  },
  // 催眠：一個清脆的高音。
  shotChime: {
    ambient: true,
    tones: [
      { wave: "sine", from: 1320, at: 0, dur: 0.14, gain: 0.04 },
      { wave: "sine", from: 1980, at: 0, dur: 0.08, gain: 0.015 },
    ],
  },
  // 爆裂 / 重砲：低沉的「咚」。
  shotThump: {
    ambient: true,
    tones: [{ wave: "triangle", from: 170, to: 70, at: 0, dur: 0.14, gain: 0.08 }],
  },
  // 打倒敵人：往下掉的小「啾」。
  enemyDefeated: {
    ambient: true,
    tones: [{ wave: "sine", from: 900, to: 300, at: 0, dur: 0.09, gain: 0.07 }],
  },
  // 蛋糕被偷：兩個往下滑的音，「啊喔」。
  cakeLost: {
    tones: [
      { wave: "triangle", from: 440, to: 300, at: 0, dur: 0.18, gain: 0.2 },
      { wave: "triangle", from: 330, to: 200, at: 0.16, dur: 0.26, gain: 0.18 },
    ],
  },
  // 波次開始：三個音的小號角。
  waveStart: {
    tones: [
      { wave: "triangle", from: G4, at: 0, dur: 0.12, gain: 0.15 },
      { wave: "triangle", from: C5, at: 0.12, dur: 0.12, gain: 0.15 },
      { wave: "triangle", from: G5, at: 0.24, dur: 0.28, gain: 0.15 },
    ],
  },
  // Boss 登場：兩下低沉的鼓聲墊著一個長低音。
  bossWarn: {
    tones: [
      { wave: "sawtooth", from: 110, to: 82, at: 0, dur: 0.4, gain: 0.14 },
      { wave: "sawtooth", from: 110, to: 82, at: 0.48, dur: 0.5, gain: 0.14 },
      { wave: "sine", from: 220, to: 165, at: 0, dur: 1, gain: 0.08 },
    ],
  },
  // 角色絕招：一道往上衝的滑音，頂端一聲亮音。
  ultimate: {
    tones: [
      { wave: "sine", from: 300, to: 1200, at: 0, dur: 0.3, gain: 0.16 },
      { wave: "triangle", from: G6, at: 0.28, dur: 0.22, gain: 0.11 },
    ],
  },
  // 隊伍大絕招：快速上行的琶音 + 滑音 + 最高的一顆星。
  teamUltimate: {
    tones: [
      { wave: "triangle", from: C5, at: 0, dur: 0.2, gain: 0.12 },
      { wave: "triangle", from: E5, at: 0.08, dur: 0.2, gain: 0.12 },
      { wave: "triangle", from: G5, at: 0.16, dur: 0.2, gain: 0.12 },
      { wave: "triangle", from: C6, at: 0.24, dur: 0.4, gain: 0.12 },
      { wave: "sine", from: C4, to: C6, at: 0, dur: 0.45, gain: 0.1 },
      { wave: "sine", from: C7, at: 0.36, dur: 0.45, gain: 0.07 },
    ],
  },
  // 過關：往上的大三和弦，最後一個音拉長。
  cleared: {
    tones: [
      { wave: "triangle", from: C5, at: 0, dur: 0.28, gain: 0.16 },
      { wave: "triangle", from: E5, at: 0.12, dur: 0.28, gain: 0.16 },
      { wave: "triangle", from: G5, at: 0.24, dur: 0.28, gain: 0.16 },
      { wave: "triangle", from: C6, at: 0.36, dur: 0.7, gain: 0.16 },
      { wave: "sine", from: G6, at: 0.36, dur: 0.7, gain: 0.07 },
    ],
  },
  // 失敗：慢慢往下走的四個音。溫和一點——對象是小孩，不要嚇人。
  lost: {
    tones: [
      { wave: "triangle", from: G4, at: 0, dur: 0.3, gain: 0.15 },
      { wave: "triangle", from: E4, at: 0.2, dur: 0.3, gain: 0.15 },
      { wave: "triangle", from: C4, at: 0.4, dur: 0.3, gain: 0.15 },
      { wave: "triangle", from: G3, at: 0.6, dur: 0.7, gain: 0.15 },
    ],
  },
};

/** 一個音效從開始到最後一個音結束有多長（秒）。 */
export function recipeDuration(recipe: SfxRecipe): number {
  let end = 0;
  for (const tone of recipe.tones) end = Math.max(end, tone.at + tone.dur);
  return end;
}

/**
 * 同時發聲數的上限。
 *
 * 場上可以有十九座塔同時開火；每一發都出聲的話就是一面噪音牆。背景型的
 * 聲音只有在「正在響的聲音少於 3 個」時才播，其餘直接丟掉——聽起來是
 * 「有在打」而不是每一發都數得出來。單次事件（放塔、過關…）的上限高得多，
 * 不會被射擊聲擠掉。
 */
export const AMBIENT_VOICE_LIMIT = 3;
export const EVENT_VOICE_LIMIT = 8;

const ATTACK_SECONDS = 0.008;
/** context 還沒起來時，等它多久；超過就把這一聲丟掉。 */
const UNLOCK_GRACE_MS = 250;

type AudioContextConstructor = new () => AudioContext;

function findConstructor(): AudioContextConstructor | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

export type Synth = {
  /** 這個瀏覽器有沒有 Web Audio。沒有的話呼叫端可以退回播檔案。 */
  readonly available: boolean;
  /**
   * 先把 AudioContext 建起來（並試著啟動）。
   *
   * 瀏覽器（尤其 iOS Safari）規定 AudioContext 要在使用者互動當下建立或
   * resume 才會出聲，所以這個函式要在點擊 / 按鍵的處理函式裡呼叫。
   */
  prepare(): void;
  /** 播一個音效。回傳有沒有被接受（被上限擋掉、沒有 Web Audio 都是 false）。 */
  play(id: SynthSfxId, volume: number): boolean;
  /** 分頁被藏起來時暫停，回來再繼續。 */
  suspend(): void;
  resume(): void;
  /** 離開遊戲：關掉 AudioContext，把音訊裝置還給系統。 */
  close(): void;
};

export function createSynth(): Synth {
  let context: AudioContext | null = null;
  /** 被 suspend() 明確暫停中（分頁隱藏）：這段期間不播也不嘗試喚醒。 */
  let held = false;
  /** 還在響的聲音各自什麼時候結束（context 時間，秒）。 */
  const voiceEnds: number[] = [];

  const ensure = (): AudioContext | null => {
    if (context && context.state !== "closed") return context;

    const Constructor = findConstructor();
    if (!Constructor) return null;

    try {
      context = new Constructor();
      voiceEnds.length = 0;
    } catch {
      // 沒有音訊裝置、或瀏覽器不讓建：當成沒有音效，遊戲照玩。
      context = null;
    }
    return context;
  };

  const activeVoices = (now: number): number => {
    for (let i = voiceEnds.length - 1; i >= 0; i -= 1) {
      if (voiceEnds[i] <= now) voiceEnds.splice(i, 1);
    }
    return voiceEnds.length;
  };

  const schedule = (
    ctx: AudioContext,
    recipe: SfxRecipe,
    volume: number,
  ): boolean => {
    const now = ctx.currentTime;
    const limit = recipe.ambient ? AMBIENT_VOICE_LIMIT : EVENT_VOICE_LIMIT;
    if (activeVoices(now) >= limit) return false;

    try {
      for (const tone of recipe.tones) {
        const start = now + tone.at;
        const end = start + tone.dur;
        const oscillator = ctx.createOscillator();
        const envelope = ctx.createGain();

        oscillator.type = tone.wave;
        oscillator.frequency.setValueAtTime(tone.from, start);
        if (tone.to !== undefined) {
          oscillator.frequency.exponentialRampToValueAtTime(tone.to, end);
        }

        // 很短的起音 + 指數衰減：沒有起音的話每一聲開頭都會「啪」一下。
        envelope.gain.setValueAtTime(0.0001, start);
        envelope.gain.linearRampToValueAtTime(
          tone.gain * volume,
          start + ATTACK_SECONDS,
        );
        envelope.gain.exponentialRampToValueAtTime(0.0001, end);

        oscillator.connect(envelope);
        envelope.connect(ctx.destination);
        oscillator.onended = () => {
          oscillator.disconnect();
          envelope.disconnect();
        };
        oscillator.start(start);
        oscillator.stop(end + 0.02);
      }
    } catch {
      return false;
    }

    voiceEnds.push(now + recipeDuration(recipe));
    return true;
  };

  return {
    get available() {
      return findConstructor() !== null;
    },

    prepare() {
      const ctx = ensure();
      if (!ctx || held) return;
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    },

    play(id, volume) {
      if (held || volume <= 0) return false;

      const ctx = ensure();
      if (!ctx) return false;

      const recipe = SFX_RECIPES[id];
      if (ctx.state === "running") return schedule(ctx, recipe, volume);

      // context 還沒起來。如果現在正在使用者互動裡（第一次點擊），resume() 會
      // 馬上成功，這一聲就照播；不是的話 resume() 會一直懸著，那這一聲就丟掉。
      // 絕對不能先排進去等——context 暫停時時間不會走，排著的聲音會在解鎖的
      // 那一刻全部同時響。
      const requestedAt = Date.now();
      void ctx
        .resume()
        .then(() => {
          if (held || ctx.state !== "running") return;
          if (Date.now() - requestedAt > UNLOCK_GRACE_MS) return;
          schedule(ctx, recipe, volume);
        })
        .catch(() => {});
      return true;
    },

    suspend() {
      held = true;
      if (context && context.state === "running") {
        void context.suspend().catch(() => {});
      }
    },

    resume() {
      held = false;
      if (context && context.state === "suspended") {
        void context.resume().catch(() => {});
      }
    },

    close() {
      const closing = context;
      context = null;
      held = false;
      voiceEnds.length = 0;
      if (closing && closing.state !== "closed") {
        void closing.close().catch(() => {});
      }
    },
  };
}
