import { useState, useEffect, useRef, type ReactNode } from "react";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";

interface SentenceInputProps {
  onSubmit: (text: string) => Promise<boolean>;
  isProcessing: boolean;
  isOpen: boolean;
  error?: ReactNode;
  onClose: () => void;
}

export const SentenceInput = ({
  onSubmit,
  isProcessing,
  isOpen,
  error,
  onClose,
}: SentenceInputProps) => {
  const { t } = useLanguage();
  const [text, setText] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const latestTextRef = useRef("");
  const submitRequestIdRef = useRef(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    dialog.showModal();
    textareaRef.current?.focus();
    return () => dialog.close();
  }, [isOpen]);

  const handleSubmit = async () => {
    if (!text.trim() || isProcessing) return;

    const submittedText = text.trim();
    const requestId = ++submitRequestIdRef.current;
    const success = await onSubmit(submittedText);
    if (
      !success ||
      requestId !== submitRequestIdRef.current ||
      latestTextRef.current.trim() !== submittedText
    ) {
      return;
    }

    latestTextRef.current = "";
    setText("");
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Submit on Ctrl/Cmd + Enter
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label={t("practice.sentence.add")}
      className="modal modal-bottom sm:modal-middle"
      onCancel={(event) => {
        event.preventDefault();
        if (!isProcessing) onClose();
      }}
    >
      <div className="modal-box max-h-[90dvh] w-full max-w-xl bg-base-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
              />
            </svg>
            <T k="practice.sentence.inputTitle" />
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="btn btn-ghost size-11 btn-circle active:scale-[0.98]"
            title={t("practice.sentence.close")}
            aria-label={t("practice.sentence.close")}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        <p className="text-sm text-muted-foreground mb-2">
          <T k="practice.sentence.inputHint" />
        </p>
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            submitRequestIdRef.current += 1;
            latestTextRef.current = e.target.value;
            setText(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t("practice.sentence.inputPlaceholder")}
          aria-label={t("practice.sentence.inputTitle")}
          className="textarea h-40 w-full text-base focus:border-transparent focus:shadow-none focus:outline-primary focus:-outline-offset-2"
          disabled={isProcessing}
        />
        {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
        <div className="flex flex-wrap gap-2 justify-between items-center mt-3">
          <span className="text-xs text-muted-foreground">
            <T k="practice.sentence.inputShortcuts" />
          </span>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!text.trim() || isProcessing}
            className="btn btn-primary min-h-11 active:scale-[0.98]"
          >
            {isProcessing ? (
              <>
                <span className="loading loading-spinner loading-sm"></span>
                <T k="practice.sentence.processing" />
              </>
            ) : (
              <>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"
                  />
                </svg>
                <T k="practice.sentence.splitAndTranslate" />
              </>
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
};
