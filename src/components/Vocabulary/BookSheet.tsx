import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";

export function BookSheet({ children, navigation, onClose, label }: {
  children: ReactNode;
  navigation?: ReactNode;
  onClose: () => void;
  label: string;
}) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal?.();
    return () => dialog?.close?.();
  }, []);
  return (
    <dialog ref={ref} aria-label={label} className="modal modal-open modal-bottom sm:modal-middle"
      onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal-box flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-border-hairline bg-base-100 p-0 shadow-floating">
        <div className="flex shrink-0 items-center justify-between border-b border-border-hairline px-3 py-1">
          {navigation}
          <button type="button" onClick={onClose}
            className="btn btn-ghost btn-circle ml-auto size-11 min-h-11" aria-label={t("common.close")}>
            <X className="size-5" />
          </button>
        </div>
        <div key={label} className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </dialog>
  );
}
