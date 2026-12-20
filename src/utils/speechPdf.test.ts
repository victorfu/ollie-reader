import { PageSizes, PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { createSpeechPdf } from "./speechPdf";

it("creates a titled A4 PDF with automatic page breaks for a long speech", async () => {
  const text = Array.from({ length: 51 }, (_, i) => `Let’s read sentence ${i + 1}.`);
  const blob = await createSpeechPdf("Practice", text.join("\n"), "2026-12-20");
  expect(blob.type).toBe("application/pdf");
  const pdf = await PDFDocument.load(await blob.arrayBuffer());
  expect(pdf.getTitle()).toBe("Practice - 2026-12-20");
  expect(pdf.getPageCount()).toBeGreaterThan(1);
  for (const page of pdf.getPages()) {
    expect([page.getWidth(), page.getHeight()]).toEqual(PageSizes.A4);
  }
});
