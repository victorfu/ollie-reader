import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import type { DifferentChoice, UploadItem } from "../../hooks/useLessonUpload";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";

/** Longer queues collapse to a summary plus the files that are running or failed. */
const MAX_LISTED = 5;

export function UploadQueue({ items, onResolve }: {
  items: UploadItem[];
  onResolve: (fileName: string, choice: DifferentChoice) => void;
}) {
  const { t } = useLanguage();
  if (items.length === 0) return null;
  const failed = items.filter((i) => i.state === "failed").length;
  const processed = items.filter((i) => i.state === "done").length + failed;
  const existing = items.filter((i) => i.existing).length;
  const long = items.length > MAX_LISTED;
  const listed = long ? items.filter((i) => i.differs || (i.state !== "done" && i.state !== "queued")) : items;
  return (
    <div className="space-y-2">
      {long && (
        <p className="text-sm font-medium"><T k="speaking.queue.summary" params={{ processed, total: items.length, failed }} />
          {existing > 0 && <> · <T k="speaking.queue.existingCount" params={{ count: existing }} /></>}
        </p>
      )}
      {listed.length > 0 && <ul aria-label={t("speaking.queue.label")} className="divide-y divide-border-hairline rounded-[10px] border border-border-hairline bg-background shadow-sm">
        {listed.map((item) => (
          <li key={item.fileName} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            {item.differs ? (
              <AlertCircle size={16} className="shrink-0 text-warning" aria-hidden />
            ) : item.state === "done" ? (
              <CheckCircle2 size={16} className="shrink-0 text-success" aria-hidden />
            ) : item.state === "failed" ? (
              <AlertCircle size={16} className="shrink-0 text-error" aria-hidden />
            ) : (
              <Loader2 size={16} className="shrink-0 text-muted-foreground motion-safe:animate-spin" aria-hidden />
            )}
            <span className="min-w-0 flex-1">
              <span className={item.differs ? "block [overflow-wrap:anywhere]" : "block truncate"}>{item.fileName}</span>
              {item.differs && <span className="block text-xs text-muted-foreground"><T k="speaking.queue.differs" /></span>}
              {item.error && <span className="block text-xs text-error [overflow-wrap:anywhere]">{item.error}</span>}
            </span>
            {item.differs ? (
              <span className="ml-auto flex shrink-0 gap-1">
                <button type="button" className="btn btn-ghost btn-sm min-h-11" title={t("speaking.queue.replaceHint")}
                  onClick={() => onResolve(item.fileName, "replace")}>
                  <T k="speaking.queue.replace" />
                </button>
                <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => onResolve(item.fileName, "copy")}>
                  <T k="speaking.queue.copy" />
                </button>
              </span>
            ) : (
              <span className="shrink-0 text-xs text-muted-foreground">
                <T k={item.existing ? "speaking.queue.existing" : `speaking.queue.${item.state}`} />
              </span>
            )}
          </li>
        ))}
      </ul>}
    </div>
  );
}
