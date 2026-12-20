import { Mp3Encoder } from "@breezystack/lamejs";

// Keep one encoder across excerpts so MP3 frame padding occurs only once.
self.onmessage = async (event: MessageEvent<Blob[]>) => {
  try {
    const encoder = new Mp3Encoder(1, 24000, 96);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (const wav of event.data) {
      const samples = new Int16Array(await wav.slice(44).arrayBuffer());
      for (let i = 0; i < samples.length; i += 1152) {
        const frame = encoder.encodeBuffer(samples.subarray(i, i + 1152));
        if (frame.length) parts.push(new Uint8Array(frame));
      }
    }
    parts.push(new Uint8Array(encoder.flush()));
    self.postMessage(new Blob(parts, { type: "audio/mpeg" }));
  } catch {
    self.postMessage(null);
  }
};
