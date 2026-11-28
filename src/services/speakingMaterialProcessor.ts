import { pdfjs } from "react-pdf";
import type { ParsedMaterial } from "../utils/oikidMaterialName";
import type { PreparePayload } from "../types/speakingLesson";

export type { PreparePayload };

export interface RenderedPage {
  pageIndex: number;
  text: string;
  /** WebP (JPEG where the browser cannot encode WebP), width 1280 */
  image: Blob;
}

const RENDER_WIDTH = 1280;
/** Same cap as the server's prepare/realtime APIs; checked before any rendering or upload. */
export const MAX_LESSON_PAGES = 40;
const DEFAULT_MAX_BYTES = 4_000_000;
/** Pages with at least this much text can be understood without their image. */
const TEXT_ONLY_MIN_CHARS = 400;
const REENCODE_STEPS = [
  { quality: 0.6, scale: 1 },
  { quality: 0.5, scale: 0.8 },
  { quality: 0.4, scale: 0.65 },
];

export interface ReencodeOptions { quality: number; scale: number }
export interface BuildDeps {
  reencode?: (image: Blob, options: ReencodeOptions) => Promise<Blob>;
}

function ensureWorker(): void {
  if (pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
}

function encodeCanvas(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("無法產生頁面圖片"))), type, quality);
  });
}

/** JPEG quality used when the browser silently ignores the WebP request (Safari returns PNG). */
const JPEG_FALLBACK_QUALITY = 0.8;

/** WebP when supported; otherwise JPEG, so the blob's type is always what we label it. */
async function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const webp = await encodeCanvas(canvas, "image/webp", quality);
  if (webp.type === "image/webp") return webp;
  const jpeg = await encodeCanvas(canvas, "image/jpeg", Math.min(quality, JPEG_FALLBACK_QUALITY));
  if (jpeg.type !== "image/jpeg") throw new Error("無法產生頁面圖片");
  return jpeg;
}

export async function renderPdf(file: File, signal?: AbortSignal): Promise<RenderedPage[]> {
  ensureWorker();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    if (pdf.numPages > MAX_LESSON_PAGES) {
      throw new Error(`教材有 ${pdf.numPages} 頁，超過 ${MAX_LESSON_PAGES} 頁上限，請分成較小的檔案`);
    }
    const pages: RenderedPage[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: RENDER_WIDTH / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("無法建立繪圖環境");
      await page.render({ canvasContext: context, canvas, viewport }).promise;
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      pages.push({ pageIndex: n - 1, text, image: await canvasToBlob(canvas, 0.8) });
      page.cleanup();
    }
    return pages;
  } finally {
    void pdf.destroy();
  }
}

/** Download stored page images (via signed URLs) and pair them with the stored text. */
export async function loadStoredPages(
  pageTexts: string[],
  pagePaths: string[],
  getUrl: (path: string) => Promise<string>,
  signal?: AbortSignal,
): Promise<RenderedPage[]> {
  const pages: RenderedPage[] = [];
  for (let i = 0; i < pagePaths.length; i++) {
    const response = await fetch(await getUrl(pagePaths[i]), { signal });
    if (!response.ok) throw new Error("無法下載教材頁面");
    pages.push({ pageIndex: i, text: pageTexts[i] ?? "", image: await response.blob() });
  }
  return pages;
}

async function defaultReencode(image: Blob, { quality, scale }: ReencodeOptions): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("無法建立繪圖環境");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await canvasToBlob(canvas, quality);
  } finally {
    bitmap.close();
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("無法讀取圖片"));
    reader.onload = () => {
      const base64 = String(reader.result).split(",", 2)[1] ?? "";
      const type = blob.type === "image/jpeg" ? "image/jpeg" : "image/webp";
      resolve(`data:${type};base64,${base64}`);
    };
    reader.readAsDataURL(blob);
  });
}

const byteLength = (payload: PreparePayload) => new TextEncoder().encode(JSON.stringify(payload)).length;

export async function buildPreparePayload(
  meta: ParsedMaterial,
  pages: RenderedPage[],
  maxBytes: number = DEFAULT_MAX_BYTES,
  deps: BuildDeps = {},
): Promise<PreparePayload> {
  const reencode = deps.reencode ?? defaultReencode;
  const assemble = (images: (string | undefined)[]): PreparePayload => {
    const payload: PreparePayload = { titleEn: meta.titleEn, category: meta.category, pages: [] };
    if (meta.titleZh !== undefined) payload.titleZh = meta.titleZh;
    payload.pages = pages.map((p, i) => {
      const entry: PreparePayload["pages"][number] = { pageIndex: p.pageIndex, text: p.text };
      if (images[i]) entry.imageDataUrl = images[i];
      return entry;
    });
    return payload;
  };

  let images: (string | undefined)[] = await Promise.all(pages.map((p) => blobToDataUrl(p.image)));
  let payload = assemble(images);
  if (byteLength(payload) <= maxBytes) return payload;

  for (const step of REENCODE_STEPS) {
    images = await Promise.all(pages.map(async (p) => blobToDataUrl(await reencode(p.image, step))));
    payload = assemble(images);
    if (byteLength(payload) <= maxBytes) return payload;
  }

  // Still too large: drop images from text-heavy pages first (longest text first), then any page from the end.
  const heavy = pages
    .map((p, i) => ({ i, len: p.text.length }))
    .filter((p) => p.len >= TEXT_ONLY_MIN_CHARS)
    .sort((a, b) => b.len - a.len)
    .map((p) => p.i);
  const heavySet = new Set(heavy);
  const rest = pages.map((_, i) => i).filter((i) => !heavySet.has(i)).reverse();
  for (const i of [...heavy, ...rest]) {
    images[i] = undefined;
    payload = assemble(images);
    if (byteLength(payload) <= maxBytes) return payload;
  }
  throw new Error("教材內容過大，無法送出備課");
}
