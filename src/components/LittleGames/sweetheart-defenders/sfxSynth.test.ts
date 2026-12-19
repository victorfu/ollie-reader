import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeAudioContext } from "./audioMocks";
import {
  AMBIENT_VOICE_LIMIT,
  EVENT_VOICE_LIMIT,
  SFX_RECIPES,
  createSynth,
  recipeDuration,
  type SynthSfxId,
} from "./sfxSynth";

afterEach(() => {
  vi.unstubAllGlobals();
});

const IDS = Object.keys(SFX_RECIPES) as SynthSfxId[];
const SHOTS = IDS.filter((id) => id.startsWith("shot"));

describe("sfx recipes", () => {
  it("covers every sound the battle needs", () => {
    expect(IDS.sort()).toEqual(
      [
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
      ].sort(),
    );
  });

  it("keeps every tone short, audible-range and quiet enough to never clip", () => {
    for (const id of IDS) {
      const recipe = SFX_RECIPES[id];
      expect(recipe.tones.length, id).toBeGreaterThan(0);
      expect(recipeDuration(recipe), id).toBeLessThanOrEqual(1.6);

      let peak = 0;
      for (const tone of recipe.tones) {
        expect(tone.at, id).toBeGreaterThanOrEqual(0);
        expect(tone.dur, id).toBeGreaterThan(0.02);
        for (const hz of [tone.from, tone.to ?? tone.from]) {
          expect(hz, id).toBeGreaterThanOrEqual(60);
          expect(hz, id).toBeLessThanOrEqual(4000);
        }
        expect(tone.gain, id).toBeGreaterThan(0);
        peak += tone.gain;
      }
      // 就算一個音效裡所有的音同時響，加起來也不超過 1（不破音）。
      expect(peak, id).toBeLessThanOrEqual(0.9);
    }
  });

  it("makes shots much quieter and shorter than one-off events", () => {
    const loudest = (id: SynthSfxId) =>
      Math.max(...SFX_RECIPES[id].tones.map((tone) => tone.gain));

    for (const id of SHOTS) {
      expect(SFX_RECIPES[id].ambient, id).toBe(true);
      expect(loudest(id), id).toBeLessThanOrEqual(0.08);
      expect(recipeDuration(SFX_RECIPES[id]), id).toBeLessThanOrEqual(0.2);
    }
    expect(loudest("cleared")).toBeGreaterThan(loudest("shotZap") * 1.5);
    expect(SFX_RECIPES.cleared.ambient).toBeFalsy();
  });

  it("gives each shot family its own sound", () => {
    const signature = (id: SynthSfxId) =>
      JSON.stringify(
        SFX_RECIPES[id].tones.map((tone) => [tone.wave, tone.from, tone.to]),
      );
    expect(new Set(SHOTS.map(signature)).size).toBe(SHOTS.length);
    expect(SHOTS).toHaveLength(4);
  });

  it("goes up for a win and down for a loss", () => {
    const direction = (id: SynthSfxId) => {
      const tones = SFX_RECIPES[id].tones;
      return tones[tones.length - 1].from - tones[0].from;
    };
    expect(direction("cleared")).toBeGreaterThan(0);
    expect(direction("lost")).toBeLessThan(0);
    expect(direction("upgrade")).toBeGreaterThan(0);
    expect(direction("sell")).toBeLessThan(0);
  });
});

describe("synth", () => {
  it("does not create an AudioContext until asked to", () => {
    const fake = installFakeAudioContext();
    const synth = createSynth();
    expect(fake.contexts).toHaveLength(0);

    synth.prepare();
    expect(fake.contexts).toHaveLength(1);
    synth.prepare();
    expect(fake.contexts).toHaveLength(1);
  });

  it("reports unavailable when the browser has no Web Audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("webkitAudioContext", undefined);
    const synth = createSynth();

    expect(synth.available).toBe(false);
    expect(synth.play("place", 0.7)).toBe(false);
    expect(() => synth.prepare()).not.toThrow();
  });

  it("uses the prefixed constructor on old Safari", () => {
    const fake = installFakeAudioContext();
    const Fake = globalThis.AudioContext;
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("webkitAudioContext", Fake);

    expect(createSynth().play("place", 0.7)).toBe(true);
    expect(fake.started).toBeGreaterThan(0);
  });

  it("schedules one oscillator per tone, scaled by the volume", () => {
    const fake = installFakeAudioContext();
    const synth = createSynth();

    expect(synth.play("upgrade", 0.5)).toBe(true);

    const { oscillators, gains } = fake.context;
    const recipe = SFX_RECIPES.upgrade;
    expect(oscillators).toHaveLength(recipe.tones.length);
    recipe.tones.forEach((tone, index) => {
      expect(oscillators[index].type).toBe(tone.wave);
      expect(oscillators[index].startedAt).toBeCloseTo(tone.at);
      expect(oscillators[index].stoppedAt).toBeGreaterThan(tone.at + tone.dur);
      // 包絡線的峰值 = 音的音量 × 設定的音量。
      expect(
        gains[index].gain.linearRampToValueAtTime.mock.calls[0][0],
      ).toBeCloseTo(tone.gain * 0.5);
    });
  });

  it("plays nothing at zero volume", () => {
    const fake = installFakeAudioContext();
    expect(createSynth().play("place", 0)).toBe(false);
    expect(fake.started).toBe(0);
  });

  it("caps simultaneous shot voices so many towers do not become a wall of sound", () => {
    const fake = installFakeAudioContext();
    const synth = createSynth();

    const played = Array.from({ length: 19 }, () => synth.play("shotZap", 0.7));
    expect(played.filter(Boolean)).toHaveLength(AMBIENT_VOICE_LIMIT);

    // 重要的單次事件不被射擊聲擠掉。
    expect(synth.play("cakeLost", 0.7)).toBe(true);

    // 聲音播完之後名額就釋放出來。
    fake.context.currentTime += 1;
    expect(synth.play("shotZap", 0.7)).toBe(true);
  });

  it("has a hard ceiling on voices even for events", () => {
    installFakeAudioContext();
    const synth = createSynth();
    const played = Array.from({ length: 30 }, () => synth.play("place", 0.7));
    expect(played.filter(Boolean)).toHaveLength(EVENT_VOICE_LIMIT);
  });

  it("drops sounds instead of queueing them while the context is suspended", async () => {
    const fake = installFakeAudioContext("suspended");
    fake.options.allowResume = false;
    const synth = createSynth();

    for (let i = 0; i < 5; i += 1) synth.play("shotZap", 0.7);
    await Promise.resolve();
    await Promise.resolve();

    // 沒有使用者互動：context 起不來，聲音就丟掉——不能排著等，
    // 不然一解鎖會五個聲音同時炸出來。
    expect(fake.started).toBe(0);
    expect(fake.context.resume).toHaveBeenCalled();
  });

  it("plays the sound that unlocked the context (the first tap)", async () => {
    const fake = installFakeAudioContext("suspended");
    const synth = createSynth();

    // 在點擊處理函式裡呼叫：resume() 會成功，這一聲要響。
    expect(synth.play("place", 0.7)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(fake.context.state).toBe("running");
    expect(fake.started).toBe(SFX_RECIPES.place.tones.length);
  });

  it("suspends, resumes and closes its context", async () => {
    const fake = installFakeAudioContext();
    const synth = createSynth();
    synth.prepare();

    synth.suspend();
    expect(fake.context.suspend).toHaveBeenCalledTimes(1);
    expect(synth.play("place", 0.7)).toBe(false);

    synth.resume();
    await Promise.resolve();
    expect(fake.context.resume).toHaveBeenCalled();
    expect(synth.play("place", 0.7)).toBe(true);

    const context = fake.context;
    synth.close();
    expect(context.close).toHaveBeenCalledTimes(1);
    // 關掉之後再用會重新建立一個。
    expect(synth.play("place", 0.7)).toBe(true);
    expect(fake.contexts).toHaveLength(2);
  });

  it("never throws into the game when Web Audio misbehaves", () => {
    vi.stubGlobal(
      "AudioContext",
      class {
        constructor() {
          throw new Error("no audio device");
        }
      },
    );
    const synth = createSynth();
    expect(() => synth.play("place", 0.7)).not.toThrow();
    expect(synth.play("place", 0.7)).toBe(false);
  });
});
