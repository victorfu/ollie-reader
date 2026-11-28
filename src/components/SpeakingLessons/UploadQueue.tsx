import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import type { UploadItem } from "../../hooks/useLessonUpload";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";

export function UploadQueue({ items }: { items: UploadItem[] }) {
  const { t } = useLanguage();
  if (items.length === 0) return null;
  return (
    <ul aria-label={t("speaking.queue.label")} className="divide-y divide-border-hairline rounded-[10px] border border-border-hairline bg-background shadow-sm">
      {items.map((item) => (
        <li key={item.fileName} className="flex items-center gap-2 px-3 py-2 text-sm">
          {item.state === "done" ? (
            <CheckCircle2 size={16} className="shrink-0 text-success" aria-hidden />
          ) : item.state === "failed" ? (
            <AlertCircle size={16} className="shrink-0 text-destructive" aria-hidden />
          ) : (
            <Loader2 size={16} className="shrink-0 text-muted-foreground motion-safe:animate-spin" aria-hidden />
          )}
          <span className="min-w-0 flex-1 truncate">{item.fileName}</span>
          <span className="shrink-0 text-xs text-muted-foreground" title={item.error}>
            <T k={`speaking.queue.${item.state}`} />
          </span>
        </li>
      ))}
    </ul>
  );
}
