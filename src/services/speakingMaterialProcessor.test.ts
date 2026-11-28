import { describe, expect, it, vi } from "vitest";

const pdfMocks = vi.hoisted(() => ({ getDocument: vi.fn() }));
vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: {}, getDocument: pdfMocks.getDocument },
}));

import { buildPreparePayload, renderPdf, type RenderedPage } from "./speakingMaterialProcessor";
import type { ParsedMaterial } from "../utils/oikidMaterialName";

const meta: ParsedMaterial = { lessonId: "l", classDate: "2026-11-01T10:00", category: "story", titleEn: "T" };

function pages(n: number, bytes: number, text: (i: number) => string): RenderedPage[] {
  return Array.from({ length: n }, (_, i) => ({
    pageIndex: i,
    text: text(i),
    image: new Blob([new Uint8Array(bytes).fill(65)], { type: "image/webp" }),
  }));
}
const size = (p: unknown) => new TextEncoder().encode(JSON.stringify(p)).length;
const shrink = (factor: number) => async (b: Blob, o: { quality: number; scale: number }) =>
  new Blob([new Uint8Array(Math.floor(b.size * o.quality * o.scale * factor)).fill(66)], { type: "image/webp" });

describe("buildPreparePayload", () => {
  it("re-encodes images smaller before dropping any", async () => {
    const payload = await buildPreparePayload(meta, pages(30, 300_000, () => "short"), 4_000_000, { reencode: shrink(1) });
    expect(size(payload)).toBeLessThanOrEqual(4_000_000);
    expect(payload.pages.every((p) => p.imageDataUrl?.startsWith("data:image/webp;base64,"))).toBe(true);
  });

  it("drops images from text-heavy pages when re-encoding is not enough, keeping all text", async () => {
    const text = (i: number) => (i % 2 === 0 ? "t".repeat(500) : "short");
    const payload = await buildPreparePayload(meta, pages(30, 300_000, text), 2_000_000, { reencode: shrink(1) });
    expect(size(payload)).toBeLessThanOrEqual(2_000_000);
    expect(payload.pages).toHaveLength(30);
    expect(payload.pages.map((p) => p.text)).toEqual(Array.from({ length: 30 }, (_, i) => text(i)));
    // heavy pages lose images first; light pages keep theirs while that suffices
    expect(payload.pages.filter((p) => p.text.length < 400).every((p) => p.imageDataUrl)).toBe(true);
    expect(payload.pages.some((p) => p.text.length >= 400 && !p.imageDataUrl)).toBe(true);
  });

  it("omits titleZh when absent and passes metadata", async () => {
    const payload = await buildPreparePayload(meta, pages(1, 10, () => "x"));
    expect("titleZh" in payload).toBe(false);
    expect(payload.category).toBe("story");
  });

  it("throws if even text alone exceeds the cap", async () => {
    await expect(buildPreparePayload(meta, pages(1, 10, () => "x".repeat(1000)), 500)).rejects.toThrow();
  });
});

describe("renderPdf", () => {
  it("returns one page per PDF page with text joined by spaces", async () => {
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(["img"], { type: "image/webp" })));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(toBlob as never);
    const page = (words: string[]) => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 640 * scale, height: 480 * scale }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => ({ items: words.map((str) => ({ str })) }),
      cleanup: vi.fn(),
    });
    const pgs = [page(["Hello", "world"]), page(["Bye"])];
    pdfMocks.getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 2, getPage: async (n: number) => pgs[n - 1], destroy: vi.fn() }),
    });
    const out = await renderPdf(new File([new Uint8Array(4)], "a.pdf"));
    expect(out.map((p) => [p.pageIndex, p.text])).toEqual([[0, "Hello world"], [1, "Bye"]]);
    expect(out[0].image.type).toBe("image/webp");
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/webp", 0.8);
  });

  it("falls back to JPEG when the browser returns PNG for a WebP request (Safari)", async () => {
    const toBlob = vi.fn((cb: (b: Blob | null) => void, type: string) =>
      cb(new Blob(["img"], { type: type === "image/jpeg" ? "image/jpeg" : "image/png" })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(toBlob as never);
    const page = {
      getViewport: ({ scale }: { scale: number }) => ({ width: 640 * scale, height: 480 * scale }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => ({ items: [{ str: "Hi" }] }),
      cleanup: vi.fn(),
    };
    pdfMocks.getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage: async () => page, destroy: vi.fn() }),
    });
    const out = await renderPdf(new File([new Uint8Array(4)], "a.pdf"));
    expect(out[0].image.type).toBe("image/jpeg");
    expect(toBlob).toHaveBeenLastCalledWith(expect.any(Function), "image/jpeg", 0.8);
    const payload = await buildPreparePayload(meta, out);
    expect(payload.pages[0].imageDataUrl?.startsWith("data:image/jpeg;base64,")).toBe(true);
  });

  it("rejects a PDF with more than 40 pages before rendering any page", async () => {
    const getPage = vi.fn();
    const destroy = vi.fn();
    pdfMocks.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 41, getPage, destroy }) });
    await expect(renderPdf(new File([new Uint8Array(4)], "a.pdf"))).rejects.toThrow(/40/);
    expect(getPage).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalled();
  });
});
