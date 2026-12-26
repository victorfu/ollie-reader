import { memo, useEffect, useRef, useState, type RefObject } from "react";
import type { UseCefrLevels } from "../../hooks/useCefrLevels";
import { feedItemKey, type FeedItem } from "../../utils/unifiedFeed";
import { SentenceRow } from "../SentenceTranslation/SentenceRow";
import { VocabularyRow } from "./VocabularyRow";

type Actions = {
  levelOf: UseCefrLevels["levelOf"];
  onSelect: (item: FeedItem) => void;
  onDelete: (item: FeedItem) => void;
};

const Entry = memo(function Entry({ item, active, levelOf, onSelect, onDelete }: Actions & {
  item: FeedItem;
  active: boolean;
}) {
  const actions = {
    isActive: active,
    onSelect: () => onSelect(item),
    onDelete: () => onDelete(item),
  };
  return item.kind === "word"
    ? <VocabularyRow word={item.word} cefr={levelOf(item.word.word)} {...actions} />
    : <SentenceRow sentence={item.sentence} {...actions} />;
});

const BATCH = 16;
type Props = Actions & {
  items: FeedItem[];
  selectedKey?: string;
  root: RefObject<HTMLDivElement | null>;
  first: boolean;
};

// Keep the selected row and keyboard focus mounted. Other batches reserve
// exactly the same space as their rows, including the optional source line.
function Batch({ items, selectedKey, root, first, ...actions }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(first || typeof IntersectionObserver === "undefined");
  const [focused, setFocused] = useState(false);
  const selected = selectedKey && items.some(item => feedItemKey(item) === selectedKey);

  useEffect(() => {
    const node = box.current;
    if (!node || !root.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      setNear(entries[entries.length - 1].isIntersecting);
    }, { root: root.current, rootMargin: "600px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [root]);

  const height = items.reduce((sum, item) =>
    sum + (item.kind === "word" && item.word.sourcePdfName ? 5 : 4), 0);
  return (
    <div ref={box} style={{ height: height + "rem" }}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}>
      {(near || focused || selected) && items.map(item => {
        const key = feedItemKey(item);
        return <Entry key={key} item={item} active={key === selectedKey} {...actions} />;
      })}
    </div>
  );
}

export const BookRows = memo(function BookRows({ items, first, ...rest }: Props) {
  return Array.from({ length: Math.ceil(items.length / BATCH) }, (_, index) =>
    <Batch key={index} first={first && index === 0} {...rest}
      items={items.slice(index * BATCH, (index + 1) * BATCH)} />,
  );
});
