import { expect, it } from "vitest";
import { encodeWav, isSilent, SHADOWING_RATE } from "./wavEncode";

it("writes a canonical 16 kHz mono PCM16 WAV and clamps samples", async () => {
  const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), SHADOWING_RATE);
  expect(wav.type).toBe("audio/wav");
  expect(wav.size).toBe(52);
  const view = new DataView(await wav.arrayBuffer());
  const tag = (offset: number) => String.fromCharCode(...[0, 1, 2, 3].map(i => view.getUint8(offset + i)));
  expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
  expect(view.getUint32(4, true)).toBe(44);
  expect(view.getUint32(16, true)).toBe(16);
  expect(view.getUint16(20, true)).toBe(1);
  expect(view.getUint16(22, true)).toBe(1);
  expect(view.getUint32(24, true)).toBe(16000);
  expect(view.getUint32(28, true)).toBe(32000);
  expect(view.getUint16(32, true)).toBe(2);
  expect(view.getUint16(34, true)).toBe(16);
  expect(view.getUint32(40, true)).toBe(8);
  expect([44, 46, 48, 50].map(o => view.getInt16(o, true))).toEqual([0, 32767, -32768, 16384]);

  const clipped = new DataView(await encodeWav(new Float32Array([2, -2]), SHADOWING_RATE).arrayBuffer());
  expect([clipped.getInt16(44, true), clipped.getInt16(46, true)]).toEqual([32767, -32768]);
});

it("detects silence by RMS", () => {
  expect(isSilent(new Float32Array(0))).toBe(true);
  expect(isSilent(new Float32Array(1600))).toBe(true);
  expect(isSilent(Float32Array.from({ length: 1600 }, (_, i) => i % 2 ? 0.001 : -0.001))).toBe(true);
  expect(isSilent(Float32Array.from({ length: 1600 }, (_, i) => 0.1 * Math.sin(i / 5)))).toBe(false);
});
