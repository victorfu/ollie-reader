import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Document, Page } from "react-pdf";
import { useAuth } from "../../hooks/useAuth";
import { useBookMarks } from "../../hooks/useBookMarks";
import { useLanguage } from "../../hooks/useLanguage";
import { openPdfFile } from "../../services/pdfFileService";
import type { SpeakingLesson } from "../../types/speakingLesson";
import { logger } from "../../utils/logger";
import { pdfDocumentOptions } from "../../utils/pdfConfig";
import { MarkShapes } from "../PdfReader/MarkLayer";

/** Share of the window height a page may take, leaving room for the class controls. */
const MAX_HEIGHT = 0.6;
// The class goes on without highlights; the hook has already logged why.
const ignoreMarkErrors = () => undefined;

const spinner = <Loader2 size={24} className="motion-safe:animate-spin text-muted-foreground" aria-hidden />;

/** One page of the lesson's PDF, with the highlights made in the reader. */
export function LessonPageView({ lesson, pageIndex }: { lesson: SpeakingLesson; pageIndex: number }) {
  const { pdfFileId, sourceFileName } = lesson;
  const { t } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    openPdfFile({ id: pdfFileId, name: sourceFileName }).then((pdf) => {
      if (active) setFile(pdf);
    }, (error) => {
      logger.error("Lesson PDF failed to load", error);
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [pdfFileId, sourceFileName]);

  if (failed) {
    return (
      <p role="alert" className="flex items-center gap-2 p-4 text-sm">
        <AlertCircle size={16} className="shrink-0 text-error" aria-hidden />
        {t("speaking.class.pageFailed")}
      </p>
    );
  }
  return file
    ? <PdfPage file={file} pageIndex={pageIndex} label={t("speaking.class.pageImage", { page: pageIndex + 1 })} onFail={() => setFailed(true)} />
    : spinner;
}

function PdfPage({ file, pageIndex, label, onFail }: {
  file: File;
  pageIndex: number;
  label: string;
  onFail: () => void;
}) {
  const { user } = useAuth();
  const { marks } = useBookMarks(file, user?.uid, ignoreMarkErrors);
  const box = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [ratio, setRatio] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setSpace((previous) => {
      const width = Math.floor(element.clientWidth);
      const height = Math.floor(window.innerHeight * MAX_HEIGHT);
      return previous.width === width && previous.height === height ? previous : { width, height };
    });
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const width = ratio ? Math.min(space.width, Math.floor(space.height * ratio)) : space.width;
  const fail = (error: Error) => {
    logger.error("Lesson PDF failed to open", error);
    onFail();
  };

  return (
    <div ref={box} role="img" aria-label={label} className="flex w-full justify-center">
      <Document file={file} options={pdfDocumentOptions} loading={spinner} error={null} onLoadError={fail}>
        {space.width > 0 && (
          <div className="relative overflow-hidden" style={{ width }}>
            {/* Invisible until its shape is known, so it never shows at the wrong size. */}
            <div className={ratio ? undefined : "invisible h-0"}>
              <Page pageNumber={pageIndex + 1} width={width} renderTextLayer={false} renderAnnotationLayer={false}
                loading={null} error={null}
                onLoadSuccess={({ originalWidth, originalHeight }) => setRatio(originalWidth / originalHeight)} />
              <MarkShapes marks={marks.filter(({ page }) => page === pageIndex + 1)} />
            </div>
          </div>
        )}
      </Document>
    </div>
  );
}
