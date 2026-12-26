import { useEffect, useState, type RefObject } from "react";
import { layerSentences, type PdfSource } from "../../utils/pdfSentences";
import { SentencePlaybackHighlight, type SentencePlaybackTarget } from "./SentencePlaybackHighlight";

// The name alone isn't a reliable document id. Confirm the sentence on the
// recorded page before highlighting it; never highlight an unrelated line.
export function PassageTarget({ container, source }: {
  container: RefObject<HTMLDivElement | null>;
  source: PdfSource;
}) {
  const [target, setTarget] = useState<SentencePlaybackTarget | null>(null);
  useEffect(() => {
    const root = container.current;
    if (!root || !Number.isSafeInteger(source.page) || source.page < 1) return;
    const page = root.querySelector<HTMLElement>(`section[data-page-number="${source.page}"]`);
    if (!page) return;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new MutationObserver(locate);
    const stop = () => {
      observer.disconnect();
      clearTimeout(timer);
    };
    function locate() {
      const layer = page?.querySelector<HTMLElement>(".textLayer");
      if (!layer) return;
      const sentences = layerSentences(layer);
      const index = sentences.findIndex(s => s.text === source.sentence);
      if (index < 0) return;
      stop();
      const rect = sentences[index].ranges[0]?.getBoundingClientRect();
      if (rect && root) {
        root.scrollTop += rect.top - root.getBoundingClientRect().top - root.clientHeight * 0.35;
        root.scrollLeft += rect.left - root.getBoundingClientRect().left - root.clientWidth * 0.25;
      }
      setTarget({ page: source.page, text: source.sentence, index });
      timer = setTimeout(() => setTarget(null), 5000);
    }
    page.scrollIntoView({ block: "center" });
    observer.observe(page, { childList: true, subtree: true, attributes: true });
    timer = setTimeout(stop, 10_000);
    locate();
    return stop;
  }, [container, source]);
  return target && <SentencePlaybackHighlight containerRef={container} target={target} />;
}
