export const SHADOWING_RATE = 16000;
const HEADER_BYTES = 44;
const SILENCE_RMS = 0.005;

/** Canonical 44-byte header, mono PCM16. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const dataBytes = samples.length * 2;
  const view = new DataView(new ArrayBuffer(HEADER_BYTES + dataBytes));
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  tag(0, "RIFF");
  view.setUint32(4, HEADER_BYTES - 8 + dataBytes, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  tag(36, "data");
  view.setUint32(40, dataBytes, true);
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(HEADER_BYTES + i * 2, Math.round(clamped * (clamped < 0 ? 0x8000 : 0x7fff)), true);
  });
  return new Blob([view.buffer], { type: "audio/wav" });
}

export function isSilent(samples: Float32Array): boolean {
  const energy = samples.reduce((sum, sample) => sum + sample * sample, 0);
  return Math.sqrt(energy / (samples.length || 1)) < SILENCE_RMS;
}

/** Decodes any browser-playable audio to mono samples at SHADOWING_RATE. */
export async function decodeTo16k(audio: Blob): Promise<{ samples: Float32Array; durationMs: number }> {
  // decodeAudioData resamples to the context's rate.
  const context = new OfflineAudioContext(1, 1, SHADOWING_RATE);
  const pcm = await context.decodeAudioData(await audio.arrayBuffer());
  const samples = new Float32Array(pcm.length);
  for (let channel = 0; channel < pcm.numberOfChannels; channel++) {
    pcm.getChannelData(channel).forEach((sample, i) => {
      samples[i] += sample / pcm.numberOfChannels;
    });
  }
  return { samples, durationMs: Math.round(samples.length / SHADOWING_RATE * 1000) };
}
