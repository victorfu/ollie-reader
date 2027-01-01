import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import type { UploadItem } from "../../hooks/useLessonUpload";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";

/** Longer queues collapse to a summary plus the files that are running or failed. */
const MAX_LISTED = 5;

export function UploadQueue({ items }: { items: UploadItem[] }) {
  const { t } = useLanguage();
  if (items.length === 0) return null;
  const failed = items.filter((i) => i.state === "failed").length;
  const processed = items.filter((i) => i.state === "done").length + failed;
  const long = items.length > MAX_LISTED;
  const listed = long ? items.filter((i) => i.state !== "done" && i.state !== "queued") : items;
  return (
    <div className="space-y-2">
      {long && (
        <p className="text-sm font-medium"><T k="speaking.queue.summary" params={{ processed, total: items.length, failed }} /></p>
      )}
      {listed.length > 0 && <ul aria-label={t("speaking.queue.label")} className="divide-y divide-border-hairline rounded-[10px] border border-border-hairline bg-background shadow-sm">
        {listed.map((item) => (
          <li key={item.fileName} className="flex items-center gap-2 px-3 py-2 text-sm">
            {item.state === "done" ? (
              <CheckCircle2 size={16} className="shrink-0 text-success" aria-hidden />
            ) : item.state === "failed" ? (
              <AlertCircle size={16} className="shrink-0 text-error" aria-hidden />
            ) : (
              <Loader2 size={16} className="shrink-0 text-muted-foreground motion-safe:animate-spin" aria-hidden />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{item.fileName}</span>
              {item.error && <span className="block text-xs text-error [overflow-wrap:anywhere]">{item.error}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              <T k={`speaking.queue.${item.state}`} />
            </span>
          </li>
        ))}
      </ul>}
    </div>
  );
}
