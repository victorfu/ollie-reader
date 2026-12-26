import { useEffect, useRef, useState, type RefObject } from "react";
import { Page, type PageProps } from "react-pdf";

// Retain the native text layer for browser Find and cross-page selections.
// Only pages within one viewport of the scroller need a bitmap and annotations.
export function WindowedPage({ root, onLoadSuccess, ...props }: PageProps & {
  root: RefObject<HTMLDivElement | null>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => props.pageNumber === 1 ||
    typeof IntersectionObserver === "undefined");
  const [ratio, setRatio] = useState<number>();

  useEffect(() => {
    const element = box.current;
    const container = root.current;
    if (!element || !container || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      setVisible(entries[entries.length - 1].isIntersecting);
    }, { root: container, rootMargin: "100% 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [root]);

  return (
    <div ref={box} data-pdf-window={visible ? "active" : "placeholder"}
      style={{ aspectRatio: ratio ?? 0.75 }}>
      <Page {...props}
        renderMode={visible ? "canvas" : "none"}
        renderAnnotationLayer={visible}
        renderTextLayer
        onLoadSuccess={page => {
          if (page.originalWidth && page.originalHeight) setRatio(page.originalWidth / page.originalHeight);
          onLoadSuccess?.(page);
        }}
      />
    </div>
  );
}
