import { PDFDocument, PageSizes, StandardFonts, rgb, type PDFFont } from "pdf-lib";

const [width, height] = PageSizes.A4;
const margin = 58;
const column = width - 2 * margin;
const bottom = 74;
const top = height - 95;
const ink = rgb(0.09, 0.14, 0.22);
const muted = rgb(0.31, 0.38, 0.47);

function wrap(text: string, measure: (value: string) => number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= column) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    // Long URLs and text without spaces must also fit the column.
    for (const char of word) {
      if (measure(line + char) > column) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Standard PDF fonts lack CJK glyphs. Typeset unsupported text with the
// browser's system fonts while keeping ordinary English selectable.
function systemText(size: number, bold: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(column * 3);
  canvas.height = size * 5;
  const context = canvas.getContext("2d")!;
  context.scale(3, 3);
  context.font = `${bold ? "bold" : "normal"} ${size}px system-ui, sans-serif`;
  context.fillStyle = "#172438";
  return {
    measure: (value: string) => context.measureText(value).width,
    render(value: string) {
      context.clearRect(0, 0, column, size * 2);
      context.fillText(value, 0, size * 1.15);
      return canvas.toDataURL("image/png");
    },
  };
}

export async function createSpeechPdf(name: string, text: string, date: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${name} - ${date}`);
  pdf.setCreator("Ollie Reader");
  const label = await pdf.embedFont(StandardFonts.Helvetica);
  const title = await pdf.embedFont(StandardFonts.HelveticaBold);
  const body = await pdf.embedFont(StandardFonts.TimesRoman);
  const supported = new Set(body.getCharacterSet());
  let page = pdf.addPage(PageSizes.A4);
  let y = top;

  async function paragraph(value: string, font: PDFFont, size: number, leading: number) {
    const fallback = Array.from(value).some(char => !supported.has(char.codePointAt(0)!))
      ? systemText(size, font === title)
      : null;
    const lines = wrap(value, fallback?.measure ?? (line => font.widthOfTextAtSize(line, size)));
    const span = (lines.length - 1) * leading;
    if (y - span < bottom && span <= top - bottom) {
      page = pdf.addPage(PageSizes.A4);
      y = top;
    }
    for (const line of lines) {
      if (y < bottom) {
        page = pdf.addPage(PageSizes.A4);
        y = top;
      }
      if (fallback) {
        const image = await pdf.embedPng(fallback.render(line));
        page.drawImage(image, {
          x: margin, y: y + size * 1.15 - image.height / 3,
          width: image.width / 3, height: image.height / 3,
        });
      } else {
        page.drawText(line, { x: margin, y, font, size, color: ink });
      }
      y -= leading;
    }
  }

  await paragraph(name, title, 24, 34);
  y -= 10;
  for (const sentence of text.split(/\r?\n/)) {
    if (!sentence.trim()) continue;
    await paragraph(sentence, body, 15, 23);
    y -= 9;
  }

  const pages = pdf.getPages();
  pages.forEach((sheet, index) => {
    sheet.drawText("ENGLISH SPEECH", {
      x: margin, y: height - 44, font: title, size: 9, color: rgb(0.12, 0.35, 0.65),
    });
    sheet.drawText(date, {
      x: width - margin - label.widthOfTextAtSize(date, 10),
      y: height - 44, font: label, size: 10, color: muted,
    });
    sheet.drawLine({
      start: { x: margin, y: height - 56 }, end: { x: width - margin, y: height - 56 },
      thickness: 0.6, color: rgb(0.79, 0.84, 0.9),
    });
    const number = `${index + 1}  /  ${pages.length}`;
    sheet.drawText(number, {
      x: width - margin - label.widthOfTextAtSize(number, 10),
      y: 38, font: label, size: 10, color: muted,
    });
  });
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
}
