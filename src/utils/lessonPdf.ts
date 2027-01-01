import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { LESSON_COPY_MARK } from "./lessonCopy";

const WIDTH = 720;
const MARGIN = 36;
const SIZE = 16;
const LEADING = 24;

/** pdf-lib embeds JPEG and PNG only. */
async function toJpeg(image: Blob): Promise<Blob> {
  if (image.type === "image/jpeg") return image;
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("無法轉換頁面圖片")), "image/jpeg", 0.85));
  } finally {
    bitmap.close();
  }
}

/**
 * Rebuilds a readable PDF for a lesson whose original was not kept. Where the
 * words sat on each page is unknown, so they are set below the picture, where
 * the reader can select, look up and read them aloud.
 */
export async function createLessonPdf(
  title: string, pages: { image: Blob; text: string }[],
): Promise<Blob> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());

  for (const { image, text } of pages) {
    const picture = await pdf.embedJpg(await (await toJpeg(image)).arrayBuffer());
    const pictureHeight = picture.height * WIDTH / picture.width;
    // The built-in font has no Chinese; the picture still shows it.
    const words = Array.from(text, (char) => supported.has(char.codePointAt(0)!) ? char : " ")
      .join("").split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    for (const word of words.some((word) => /[a-z]/i.test(word)) ? words : []) {
      const next = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && font.widthOfTextAtSize(next, SIZE) <= WIDTH - 2 * MARGIN) lines[lines.length - 1] = next;
      else lines.push(word);
    }
    const textHeight = lines.length ? lines.length * LEADING + 2 * MARGIN - (LEADING - SIZE) : 0;
    const page = pdf.addPage([WIDTH, pictureHeight + textHeight]);
    page.drawImage(picture, { x: 0, y: textHeight, width: WIDTH, height: pictureHeight });
    lines.forEach((line, index) => page.drawText(line, {
      x: MARGIN, y: textHeight - MARGIN - SIZE - index * LEADING, size: SIZE, font, color: rgb(0.09, 0.14, 0.22),
    }));
  }
  return new Blob([new Uint8Array(await pdf.save()), LESSON_COPY_MARK], { type: "application/pdf" });
}
