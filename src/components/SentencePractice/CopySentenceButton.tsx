import { useEffect, useState } from "react";
import { Check, CircleAlert, Copy } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";

export function CopySentenceButton({ text }: { text: string }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);

  useEffect(() => {
    if (!status) return;
    const timeout = window.setTimeout(() => setStatus(null), 2500);
    return () => window.clearTimeout(timeout);
  }, [status]);

  const copy = async () => {
    setStatus(null);
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };

  const label = t("practice.sentence.copy");
  return (
    <div className="relative">
      <button
        type="button"
        onClick={copy}
        title={label}
        aria-label={label}
        className="btn btn-circle btn-sm btn-ghost max-sm:size-11 text-base-content/60 hover:text-primary"
      >
        {status === "copied" ? (
          <Check size={18} className="text-success" />
        ) : status === "failed" ? (
          <CircleAlert size={18} className="text-error" />
        ) : (
          <Copy size={16} />
        )}
      </button>
      <span
        role="status"
        className="pointer-events-none absolute right-0 top-full z-10 w-max max-w-40 rounded-md bg-base-content px-2 py-1 text-xs text-base-100 shadow-sm empty:hidden"
      >
        {status === "copied" && t("practice.sentence.copied")}
        {status === "failed" && t("practice.sentence.copyFailed")}
      </span>
    </div>
  );
}
