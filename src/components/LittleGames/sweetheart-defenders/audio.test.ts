import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AUDIO_SETTINGS, normalizeSettings } from "./audio";
import {
  installFakeAudioContext,
  installFakeAudioElement,
  setDocumentHidden,
} from "./audioMocks";

afterEach(async () => {
  // 每個測試都用 resetModules 載一份新的 audio 模組；用完要收掉，不然舊的那份
  // 還掛著 window / document 的監聽，會在後面的測試裡被事件叫醒。
  const audio = await import("./audio");
  audio.disposeAudio();
  setDocumentHidden(false);

  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * 音量設定是從 localStorage 讀進來的，等於使用者可以隨手改壞。
 * 壞掉的值一定要退回預設，不然音量可能變成 NaN，整個遊戲就沒聲音了。
 */
describe("normalizeSettings", () => {
  it("falls back to the defaults for junk", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(normalizeSettings("loud")).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it("keeps volumes that are already in range", () => {
    expect(normalizeSettings({ music: 0.25, sfx: 0.9, muted: false })).toEqual({
      music: 0.25,
      sfx: 0.9,
      muted: false,
    });
  });

  it("clamps volumes outside 0–1", () => {
    const settings = normalizeSettings({ music: 4, sfx: -2 });

    expect(settings.music).toBe(1);
    expect(settings.sfx).toBe(0);
  });

  it("replaces NaN and Infinity rather than passing them to the audio element", () => {
    const settings = normalizeSettings({
      music: Number.NaN,
      sfx: Number.POSITIVE_INFINITY,
    });

    // 這兩個不是「太大聲」，是壞掉的值，所以回預設而不是夾到 1。
    expect(settings.music).toBe(DEFAULT_AUDIO_SETTINGS.music);
    expect(settings.sfx).toBe(DEFAULT_AUDIO_SETTINGS.sfx);
  });

  it("does clamp a real number that is merely out of range", () => {
    expect(normalizeSettings({ music: 4 }).music).toBe(1);
    expect(normalizeSettings({ music: -1 }).music).toBe(0);
  });

  it("starts muted so the game never blurts out music on its own", () => {
    expect(DEFAULT_AUDIO_SETTINGS.muted).toBe(true);
    expect(normalizeSettings({}).muted).toBe(true);
    expect(normalizeSettings({ muted: "yes" }).muted).toBe(true);
  });

  it("remembers that the player turned sound on", () => {
    // 這條最重要：明確存成 false 代表玩家自己開過聲音，不能被預設值蓋回去。
    expect(normalizeSettings({ muted: false }).muted).toBe(false);
  });

  it("keeps the volumes usable so unmuting is a single tap", () => {
    // 預設靜音但音量是 0 的話，打開聲音還是沒聲音——那就等於壞掉。
    expect(DEFAULT_AUDIO_SETTINGS.music).toBeGreaterThan(0);
    expect(DEFAULT_AUDIO_SETTINGS.sfx).toBeGreaterThan(0);
  });
});

describe("music lifecycle", () => {
  it("resumes the same Vite asset after unmuting without reloading it", async () => {
    vi.useFakeTimers();
    vi.resetModules();

    class FakeAudio {
      static latest: FakeAudio | null = null;

      loop = false;
      volume = 0;
      paused = true;
      currentTime = 0;
      srcAssignments = 0;
      private source = "";

      constructor() {
        FakeAudio.latest = this;
      }

      get src() {
        return this.source ? new URL(this.source, document.baseURI).href : "";
      }

      set src(value: string) {
        this.source = value;
        this.srcAssignments += 1;
        // 瀏覽器重設 src 會把播放位置洗回開頭；這正是這條回歸測試要抓的事。
        this.currentTime = 0;
      }

      play = vi.fn(async () => {
        this.paused = false;
      });

      pause = vi.fn(() => {
        this.paused = true;
      });
    }

    vi.stubGlobal("Audio", FakeAudio);
    const audio = await import("./audio");
    const audible = { music: 0.4, sfx: 0.7, muted: false };

    audio.applyAudioSettings(audible);
    audio.playMusic("menu");
    await Promise.resolve();

    const element = FakeAudio.latest;
    expect(element).not.toBeNull();
    element!.currentTime = 23;

    audio.applyAudioSettings({ ...audible, muted: true });
    audio.applyAudioSettings(audible);
    await Promise.resolve();

    expect(element!.src).toMatch(/^http/);
    expect(element!.srcAssignments).toBe(1);
    expect(element!.currentTime).toBe(23);
    expect(element!.play).toHaveBeenCalledTimes(2);
  });

  it("does not resume a queued autoplay track after stopMusic", async () => {
    vi.useFakeTimers();
    vi.resetModules();

    class RejectedAudio {
      static latest: RejectedAudio | null = null;

      loop = false;
      volume = 0;
      paused = true;
      src = "";
      play = vi.fn(() => Promise.reject(new Error("autoplay blocked")));
      pause = vi.fn(() => {
        this.paused = true;
      });

      constructor() {
        RejectedAudio.latest = this;
      }
    }

    vi.stubGlobal("Audio", RejectedAudio);
    const audio = await import("./audio");
    audio.applyAudioSettings({ music: 0.4, sfx: 0.7, muted: false });
    audio.playMusic("menu");
    await Promise.resolve();
    await Promise.resolve();

    const element = RejectedAudio.latest;
    expect(element).not.toBeNull();
    audio.stopMusic();
    window.dispatchEvent(new Event("pointerdown"));
    await Promise.resolve();

    // 只有最初那次被擋下的 play；離開後的手勢不能把舊選單音樂叫回來。
    expect(element!.play).toHaveBeenCalledTimes(1);
  });

  it("does not queue an autoplay rejection that arrives after stopMusic", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const deferred: { reject?: (reason?: unknown) => void } = {};

    class DeferredAudio {
      static latest: DeferredAudio | null = null;

      loop = false;
      volume = 0;
      paused = true;
      src = "";
      play = vi.fn(
        () =>
          new Promise<void>((_resolve, reject) => {
            deferred.reject = reject;
          }),
      );
      pause = vi.fn(() => {
        this.paused = true;
      });

      constructor() {
        DeferredAudio.latest = this;
      }
    }

    vi.stubGlobal("Audio", DeferredAudio);
    const audio = await import("./audio");
    audio.applyAudioSettings({ music: 0.4, sfx: 0.7, muted: false });
    audio.playMusic("menu");
    const element = DeferredAudio.latest;
    audio.stopMusic();
    deferred.reject?.(new Error("autoplay blocked"));
    await Promise.resolve();
    await Promise.resolve();
    window.dispatchEvent(new Event("pointerdown"));

    expect(element!.play).toHaveBeenCalledTimes(1);
  });
});

describe("muting music transitions", () => {
  const audible = { music: 0.4, sfx: 0.7, muted: false };

  async function setup() {
    vi.useFakeTimers();
    vi.resetModules();
    const element = {
      loop: false,
      volume: 0,
      paused: true,
      src: "",
      play: vi.fn(async () => { element.paused = false; }),
      pause: vi.fn(() => { element.paused = true; }),
    };
    vi.stubGlobal("Audio", class { constructor() { return element; } });
    const audio = await import("./audio");
    audio.applyAudioSettings(audible);
    audio.playMusic("menu");
    await vi.advanceTimersByTimeAsync(600);
    return { audio, element };
  }

  it.each(["battle", "boss"] as const)("stays paused when muted during the fade to %s", async (track) => {
    const { audio, element } = await setup();
    const originalSource = element.src;
    audio.playMusic(track);
    await vi.advanceTimersByTimeAsync(200);
    audio.applyAudioSettings({ ...audible, muted: true });
    expect(element.paused).toBe(true);

    await vi.advanceTimersByTimeAsync(2000);
    window.dispatchEvent(new Event("pointerdown"));
    expect(element.play).toHaveBeenCalledTimes(1);
    expect(element.paused).toBe(true);
    expect(element.src).toBe(originalSource);

    audio.applyAudioSettings(audible);
    await vi.advanceTimersByTimeAsync(600);
    expect(element.play).toHaveBeenCalledTimes(2);
    expect(element.paused).toBe(false);
    expect(element.src).not.toBe(originalSource);
    expect(element.volume).toBeCloseTo(audible.music);
  });

  it("cancels the old transition even when unmuted before its next tick", async () => {
    const { audio, element } = await setup();
    audio.playMusic("battle");
    await vi.advanceTimersByTimeAsync(200);
    audio.applyAudioSettings({ ...audible, muted: true });
    let finish: (() => void) | undefined;
    element.play.mockImplementationOnce(() => new Promise<void>((resolve) => {
      element.paused = false;
      finish = resolve;
    }));
    audio.applyAudioSettings(audible);
    await vi.advanceTimersByTimeAsync(1000);
    expect(element.play).toHaveBeenCalledTimes(2);
    finish?.();
    await vi.advanceTimersByTimeAsync(600);
    expect(element.volume).toBeCloseTo(audible.music);
  });

  it.each(["resolve", "reject"] as const)("ignores a play promise that settles with %s while muted", async (outcome) => {
    const { audio, element } = await setup();
    let resolvePlay: (() => void) | undefined;
    let rejectPlay: ((reason: Error) => void) | undefined;
    element.play.mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
      resolvePlay = resolve;
      rejectPlay = reject;
    }));
    audio.playMusic("battle");
    await vi.advanceTimersByTimeAsync(600);
    audio.applyAudioSettings({ ...audible, muted: true });
    if (outcome === "resolve") resolvePlay?.();
    else rejectPlay?.(new Error("play interrupted"));
    await vi.advanceTimersByTimeAsync(600);
    expect(element.paused).toBe(true);
    expect(element.volume).toBe(0);

    // A late rejection must not restore the old track on the next gesture.
    audio.playMusic("boss");
    window.dispatchEvent(new Event("pointerdown"));
    audio.applyAudioSettings(audible);
    await vi.advanceTimersByTimeAsync(600);
    expect(element.src).toContain("warden_trial_loop");
    audio.stopMusic();
    await vi.advanceTimersByTimeAsync(600);
  });

  it("still changes tracks normally and stays stopped after leaving while muted", async () => {
    const { audio, element } = await setup();
    audio.playMusic("battle");
    await vi.advanceTimersByTimeAsync(1200);
    expect(element.src).toContain("region_map_loop");
    expect(element.volume).toBeCloseTo(audible.music);
    audio.playMusic("boss");
    await vi.advanceTimersByTimeAsync(200);
    audio.applyAudioSettings({ ...audible, muted: true });
    audio.stopMusic();
    await vi.advanceTimersByTimeAsync(1200);
    audio.applyAudioSettings(audible);
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(1200);
    expect(element.play).toHaveBeenCalledTimes(2);
    expect(element.paused).toBe(true);
  });
});

describe("synthesised sound effects", () => {
  const audible = { music: 0.4, sfx: 0.5, muted: false };

  async function setup(settings = audible) {
    vi.useFakeTimers();
    vi.resetModules();
    setDocumentHidden(false);
    const web = installFakeAudioContext();
    const files = installFakeAudioElement();
    const audio = await import("./audio");
    audio.applyAudioSettings(settings);
    return { audio, web, files };
  }

  it("synthesises the battle sounds instead of loading the borrowed files", async () => {
    const { audio, web, files } = await setup();

    audio.playSfx("place");

    expect(web.started).toBeGreaterThan(0);
    expect(files.elements).toHaveLength(0);
  });

  it.each([
    "place",
    "upgrade",
    "sell",
    "shotZap",
    "shotSplat",
    "shotChime",
    "shotThump",
    "enemyDefeated",
    "cakeLost",
    "waveStart",
    "bossWarn",
    "ultimate",
    "teamUltimate",
    "cleared",
    "lost",
  ] as const)("has a synthesised sound for %s", async (id) => {
    const { audio, web, files } = await setup();
    audio.playSfx(id);
    expect(web.started).toBeGreaterThan(0);
    expect(files.elements).toHaveLength(0);
  });

  it("stays completely silent, and creates no AudioContext, while muted", async () => {
    const { audio, web, files } = await setup({ ...audible, muted: true });

    audio.playSfx("place");
    audio.playSfx("select");

    expect(web.contexts).toHaveLength(0);
    expect(files.elements).toHaveLength(0);
  });

  it("respects the sfx volume", async () => {
    const { audio, web } = await setup({ ...audible, sfx: 0.5 });
    audio.playSfx("shotThump");
    const peak = web.context.gains[0].gain.linearRampToValueAtTime.mock.calls[0][0];

    const quiet = await setup({ ...audible, sfx: 0.25 });
    quiet.audio.playSfx("shotThump");
    const quietPeak =
      quiet.web.context.gains[0].gain.linearRampToValueAtTime.mock.calls[0][0];

    expect(quietPeak).toBeCloseTo(peak / 2);

    const off = await setup({ ...audible, sfx: 0 });
    off.audio.playSfx("shotThump");
    expect(off.web.started).toBe(0);
  });

  it("still plays the file-based ui sounds", async () => {
    const { audio, web, files } = await setup();

    audio.playSfx("denied");

    expect(files.elements).toHaveLength(1);
    expect(files.elements[0].src).toContain("ui_locked");
    expect(files.elements[0].volume).toBe(0.5);
    expect(web.started).toBe(0);
  });

  it("falls back to the old file when the browser has no Web Audio", async () => {
    const { audio, files } = await setup();
    vi.stubGlobal("AudioContext", undefined);

    audio.playSfx("place");
    // 新增的音效沒有對應的檔案：沒有 Web Audio 就安靜，不能丟例外。
    expect(() => audio.playSfx("shotZap")).not.toThrow();

    expect(files.elements).toHaveLength(1);
    expect(files.elements[0].src).toContain("ui_confirm");
  });

  it("rate-limits shots so a full board of towers is not a wall of sound", async () => {
    const { audio, web } = await setup();

    // 十九座塔在同一幀開火。
    for (let i = 0; i < 19; i += 1) audio.playSfx("shotZap");
    expect(web.started).toBe(1);

    // 不同家族的射擊聲也共用同一個節流：四種塔同時開火不會疊成四聲。
    audio.playSfx("shotThump");
    expect(web.started).toBe(1);

    vi.advanceTimersByTime(400);
    web.context.currentTime += 0.4;
    audio.playSfx("shotThump");
    expect(web.started).toBe(2);
  });

  it("rate-limits the defeat pop when a whole pack goes down at once", async () => {
    const { audio, web } = await setup();
    for (let i = 0; i < 12; i += 1) audio.playSfx("enemyDefeated");
    expect(web.started).toBe(1);
  });

  it("maps every attacking archetype to a shot family", async () => {
    const { audio } = await setup();
    const families = new Set<string>();
    for (const archetype of [
      "rapid",
      "syrup",
      "vine",
      "sniper",
      "lullaby",
      "burst",
      "cannon",
    ] as const) {
      const id = audio.shotSfxFor(archetype);
      expect(id, archetype).toMatch(/^shot/);
      families.add(id!);
    }
    expect(families.size).toBe(4);
    // 應援塔不開火。
    expect(audio.shotSfxFor("cheer")).toBeNull();
  });

  it("wakes a suspended AudioContext on the next user gesture", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    setDocumentHidden(false);
    const web = installFakeAudioContext("suspended");
    web.options.allowResume = false;
    installFakeAudioElement();
    const audio = await import("./audio");
    // 讀到「上次開著聲音」的設定：這不是使用者互動，context 起不來。
    audio.applyAudioSettings(audible);
    await Promise.resolve();
    expect(web.context.state).toBe("suspended");

    // 迴圈觸發的聲音（不是互動）先被丟掉。
    audio.playSfx("enemyDefeated");
    await Promise.resolve();
    expect(web.started).toBe(0);

    // 使用者點了畫面：這時 resume 才會成功。
    web.context.allowResume = true;
    window.dispatchEvent(new Event("pointerdown"));
    await Promise.resolve();
    expect(web.context.state).toBe("running");

    vi.advanceTimersByTime(500);
    audio.playSfx("enemyDefeated");
    expect(web.started).toBe(1);
  });
});

describe("tab visibility", () => {
  const audible = { music: 0.4, sfx: 0.7, muted: false };

  async function setup(settings = audible) {
    vi.useFakeTimers();
    vi.resetModules();
    setDocumentHidden(false);
    const web = installFakeAudioContext();
    const files = installFakeAudioElement();
    const audio = await import("./audio");
    audio.applyAudioSettings(settings);
    return { audio, web, files, music: () => files.elements[0] };
  }

  it("pauses the music while the tab is hidden and resumes it on return", async () => {
    const { audio, music } = await setup();
    audio.playMusic("battle");
    await vi.advanceTimersByTimeAsync(600);
    expect(music().paused).toBe(false);
    const source = music().src;

    setDocumentHidden(true);
    expect(music().paused).toBe(true);

    setDocumentHidden(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(music().paused).toBe(false);
    // 同一首接著放，不是從頭重載。
    expect(music().src).toBe(source);
    expect(music().volume).toBeCloseTo(audible.music);
  });

  it("does not start music on return if nothing was playing", async () => {
    const { audio, files } = await setup();
    audio.playMusic("battle");
    await vi.advanceTimersByTimeAsync(600);
    audio.stopMusic();
    await vi.advanceTimersByTimeAsync(600);
    const plays = files.elements[0].play.mock.calls.length;

    setDocumentHidden(true);
    setDocumentHidden(false);
    await vi.advanceTimersByTimeAsync(600);

    expect(files.elements[0].play).toHaveBeenCalledTimes(plays);
    expect(files.elements[0].paused).toBe(true);
  });

  it("stays silent on return if the player muted in the meantime", async () => {
    const { audio, music } = await setup();
    audio.playMusic("battle");
    await vi.advanceTimersByTimeAsync(600);

    setDocumentHidden(true);
    audio.applyAudioSettings({ ...audible, muted: true });
    setDocumentHidden(false);
    await vi.advanceTimersByTimeAsync(600);

    expect(music().paused).toBe(true);
  });

  it("holds a track requested while hidden until the tab is visible again", async () => {
    const { audio, files } = await setup();

    setDocumentHidden(true);
    audio.playMusic("boss");
    await vi.advanceTimersByTimeAsync(600);
    expect(files.elements.every((element) => element.paused)).toBe(true);

    setDocumentHidden(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(files.elements[0].paused).toBe(false);
    expect(files.elements[0].src).toContain("warden_trial_loop");
  });

  it("does not let a fade in progress keep the music going after hiding", async () => {
    const { audio, music } = await setup();
    audio.playMusic("battle");
    await vi.advanceTimersByTimeAsync(600);
    audio.playMusic("boss");
    await vi.advanceTimersByTimeAsync(100);

    setDocumentHidden(true);
    await vi.advanceTimersByTimeAsync(2000);

    expect(music().paused).toBe(true);
  });

  it("suspends sound effects while hidden and resumes them on return", async () => {
    const { audio, web } = await setup();
    audio.playSfx("place");
    const before = web.started;

    setDocumentHidden(true);
    expect(web.context.suspend).toHaveBeenCalledTimes(1);
    audio.playSfx("upgrade");
    audio.playSfx("select");
    expect(web.started).toBe(before);

    setDocumentHidden(false);
    await Promise.resolve();
    expect(web.context.resume).toHaveBeenCalled();
    audio.playSfx("upgrade");
    expect(web.started).toBeGreaterThan(before);
  });

  it("cleans up its listeners and its AudioContext on dispose", async () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const { audio, web, music } = await setup();
    audio.playMusic("battle");
    audio.playSfx("place");
    audio.playSfx("sell");
    await vi.advanceTimersByTimeAsync(600);

    const listeners = added.mock.calls.filter(
      ([type]) => type === "visibilitychange",
    );
    // 不管播了幾次，監聽只掛一個。
    expect(listeners).toHaveLength(1);

    const context = web.context;
    audio.disposeAudio();
    expect(removed).toHaveBeenCalledWith("visibilitychange", listeners[0][1]);
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(music().paused).toBe(true);

    // 拆掉之後，切分頁不會再碰任何東西。
    const plays = music().play.mock.calls.length;
    setDocumentHidden(true);
    setDocumentHidden(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(music().play).toHaveBeenCalledTimes(plays);

    added.mockRestore();
    removed.mockRestore();
  });

  it("works again after being disposed (React StrictMode remounts)", async () => {
    const { audio, web, files } = await setup();
    audio.playSfx("place");
    audio.disposeAudio();

    audio.applyAudioSettings(audible);
    audio.playMusic("menu");
    audio.playSfx("place");
    await vi.advanceTimersByTimeAsync(600);

    expect(web.contexts).toHaveLength(2);
    expect(web.context.oscillators.length).toBeGreaterThan(0);
    expect(files.elements[files.elements.length - 1].paused).toBe(false);
  });
});
