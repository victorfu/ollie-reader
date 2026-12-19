import { vi } from "vitest";

/**
 * 測試專用：假的 Web Audio 與假的 <audio>。
 *
 * jsdom 沒有 AudioContext。這裡的假貨只記錄「排了哪些聲音、什麼時候、多大聲」，
 * 讓測試能驗證靜音、音量、同時發聲數上限與分頁隱藏時的行為——真正聽起來
 * 如何，只有人耳能判斷。
 */

export type FakeParam = {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
};

function param(value: number): FakeParam {
  return {
    value,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
}

export type FakeOscillator = {
  type: string;
  frequency: FakeParam;
  startedAt: number | null;
  stoppedAt: number | null;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start(when?: number): void;
  stop(when?: number): void;
};

export type FakeGain = {
  gain: FakeParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
};

/**
 * 安裝假的 AudioContext 到 window 上，回傳可以檢查的把手。
 * `initialState` 是剛建立時的狀態：iOS 上在使用者互動之前是 "suspended"。
 */
export function installFakeAudioContext(
  initialState: "running" | "suspended" = "running",
) {
  const contexts: FakeAudioContext[] = [];
  const options = { allowResume: true };

  class FakeAudioContext {
    state: "running" | "suspended" | "closed" = initialState;
    currentTime = 0;
    destination = { kind: "destination" };
    oscillators: FakeOscillator[] = [];
    gains: FakeGain[] = [];
    /** resume() 會不會成功。模擬「還沒有使用者互動」時設成 false。 */
    allowResume = options.allowResume;

    constructor() {
      contexts.push(this);
    }

    resume = vi.fn(async () => {
      if (this.allowResume && this.state !== "closed") this.state = "running";
    });

    suspend = vi.fn(async () => {
      if (this.state !== "closed") this.state = "suspended";
    });

    close = vi.fn(async () => {
      this.state = "closed";
    });

    createOscillator(): FakeOscillator {
      const oscillator: FakeOscillator = {
        type: "sine",
        frequency: param(440),
        startedAt: null,
        stoppedAt: null,
        onended: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start(when = 0) {
          oscillator.startedAt = when;
        },
        stop(when = 0) {
          oscillator.stoppedAt = when;
        },
      };
      this.oscillators.push(oscillator);
      return oscillator;
    }

    createGain(): FakeGain {
      const gain: FakeGain = {
        gain: param(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      this.gains.push(gain);
      return gain;
    }
  }

  vi.stubGlobal("AudioContext", FakeAudioContext);

  return {
    contexts,
    /** 之後新建立的 context 能不能被 resume()（模擬有沒有使用者互動）。 */
    options,
    get context() {
      return contexts[contexts.length - 1];
    },
    /** 到目前為止總共開始了幾個振盪器（= 排了幾個音）。 */
    get started() {
      return contexts.reduce(
        (sum, context) =>
          sum + context.oscillators.filter((o) => o.startedAt !== null).length,
        0,
      );
    },
  };
}

/** 假的 <audio>：記下所有建立過的元素。 */
export function installFakeAudioElement() {
  const elements: FakeAudioElement[] = [];

  class FakeAudioElement {
    loop = false;
    volume = 1;
    paused = true;
    src: string;
    play = vi.fn(async () => {
      this.paused = false;
    });
    pause = vi.fn(() => {
      this.paused = true;
    });

    constructor(src = "") {
      this.src = src;
      elements.push(this);
    }
  }

  vi.stubGlobal("Audio", FakeAudioElement);
  return { elements };
}

/** 切換分頁的可見狀態並發出 visibilitychange。 */
export function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (hidden ? "hidden" : "visible"),
  });
  document.dispatchEvent(new Event("visibilitychange"));
}
