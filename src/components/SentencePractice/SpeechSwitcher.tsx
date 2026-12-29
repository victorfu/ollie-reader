import { useEffect, useRef, useState } from "react";
import { ChevronDown, Plus, Copy, Pencil, Trash2, Check } from "lucide-react";
import type { Speech } from "../../types/sentencePractice";
import { ConfirmModal } from "../common/ConfirmModal";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";
import { speechDisplayTitle } from "../../utils/speechTitle";

interface SpeechSwitcherProps {
  speeches: Speech[];
  wordCounts: ReadonlyMap<string, number> | null;
  currentSpeechId: string | null;
  defaultSpeechId: string | null;
  onChangeDefault: (id: string | null) => Promise<void>;
  onSelect: (speechId: string) => void;
  onCreate: (name: string) => Promise<void>;
  onDuplicate: (sourceId: string, name: string) => Promise<void>;
  onRename: (speechId: string, name: string) => Promise<void>;
  onDelete: (speechId: string) => Promise<void>;
}

/** The speech heading, which also opens the version menu. */
export const SpeechSwitcher = ({
  speeches,
  wordCounts,
  currentSpeechId,
  defaultSpeechId,
  onChangeDefault,
  onSelect,
  onCreate,
  onDuplicate,
  onRename,
  onDelete,
}: SpeechSwitcherProps) => {
  const { t } = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultFailed, setDefaultFailed] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const current = speeches.find((s) => s.id === currentSpeechId);
  const currentTitle = current && speechDisplayTitle(current);

  const wordCountLabel = (id: string) => {
    if (!wordCounts) return null;
    const count = wordCounts.get(id) ?? 0;
    return (
      <span className="shrink-0 whitespace-nowrap text-xs font-normal tabular-nums opacity-75">
        {t(count === 1 ? "practice.speech.oneWord" : "practice.speech.words", { count })}
      </span>
    );
  };

  const close = () => {
    setOpen(false);
    setEditingId(null);
  };

  useEffect(() => {
    if (!open || deletingId || editingId) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open, deletingId, editingId]);

  const changeDefault = async (id: string | null) => {
    setDefaultFailed(false);
    setSavingDefault(true);
    try {
      await onChangeDefault(id);
    } catch {
      setDefaultFailed(true);
    } finally {
      setSavingDefault(false);
    }
  };

  const handleCreate = async () => {
    const name = window.prompt(t("practice.speech.createPrompt"));
    if (!name?.trim()) return;
    await onCreate(name.trim());
    close();
  };

  const handleDuplicate = async () => {
    if (!current) return;
    const name = window.prompt(
      t("practice.speech.duplicatePrompt"),
      t("practice.speech.copyName", { name: current.name }),
    );
    if (!name?.trim()) return;
    await onDuplicate(current.id, name.trim());
    close();
  };

  const startRename = (speech: Speech) => {
    setEditingId(speech.id);
    setEditingName(speech.name);
  };

  const commitRename = async () => {
    if (!editingId) return;
    const trimmed = editingName.trim();
    if (trimmed && trimmed !== speeches.find((s) => s.id === editingId)?.name) {
      await onRename(editingId, trimmed);
    }
    setEditingId(null);
  };

  const confirmDelete = async () => {
    if (!deletingId) return;
    await onDelete(deletingId);
    setDeletingId(null);
    close();
  };

  return (
    <div className="relative min-w-0">
      <h2 className="text-lg leading-7 font-semibold tracking-tight">
        <button
          type="button"
          ref={trigger}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="-ml-2 min-h-11 max-w-[calc(100%+0.5rem)] cursor-pointer rounded-lg px-2 py-2 text-left [overflow-wrap:anywhere] transition-colors hover:bg-base-content/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {current ? (
            <>
              <span className="sr-only"><T k="practice.sentence.version" /></span>
              {currentTitle}{" "}
              {currentTitle !== current.name && (
                <span className="text-xs font-normal tracking-normal opacity-75">{current.name} · </span>
              )}
            </>
          ) : (
            <T k="practice.speech.choose" />
          )}
          {/* Keep the arrow with the count so it never wraps onto a line of its own. */}
          <span className="whitespace-nowrap tracking-normal">
            {current && wordCountLabel(current.id)}
            <ChevronDown className="ml-1.5 inline size-4 align-[-0.125em]" aria-hidden />
          </span>
        </button>
      </h2>

      {open && (
        <>
          <button
            type="button"
            aria-label={t("practice.speech.closeMenu")}
            className="fixed inset-0 z-40"
            onClick={close}
          />
          <div className="absolute top-full left-0 z-50 mt-1 w-96 max-w-[100cqw] rounded-xl border border-border-hairline bg-base-100 shadow-floating">
            <div className="p-1">
              <div className="flex items-center gap-2 px-1 py-2 text-xs font-semibold text-muted-foreground">
                <span className="w-12 text-center"><T k="practice.speech.default" /></span>
                <T k="practice.speech.versions" />
                {savingDefault && <span className="loading loading-spinner loading-xs" />}
              </div>
              {defaultFailed && (
                <p role="alert" className="px-3 pb-2 text-sm text-error">
                  <T k="practice.speech.defaultFailed" />
                </p>
              )}
              <ul className="max-h-72 overflow-y-auto">
                {speeches.map((s) => {
                  const isActive = s.id === currentSpeechId;
                  const isEditing = editingId === s.id;
                  return (
                    <li key={s.id}>
                      <div
                        className={`group flex items-center gap-1 rounded-md px-1 transition-colors ${
                          isActive
                            ? "bg-accent-tint text-accent"
                            : "hover:bg-accent-tint hover:text-accent"
                        }`}
                      >
                        {isEditing ? (
                          <>
                            <input
                              autoFocus
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                // Safari may end composition before the confirming keydown.
                                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                                if (e.key === "Enter") commitRename();
                                if (e.key === "Escape") {
                                  setEditingId(null);
                                  trigger.current?.focus();
                                }
                              }}
                              className="input input-sm min-h-11 min-w-0 flex-1"
                            />
                            <button
                              type="button"
                              onClick={commitRename}
                              className="btn btn-ghost btn-square size-11"
                              title={t("practice.speech.confirm")}
                              aria-label={t("practice.speech.confirm")}
                            >
                              <Check className="size-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            <label className="flex min-h-11 w-12 shrink-0 cursor-pointer items-center justify-center">
                              <input
                                type="checkbox"
                                className="checkbox checkbox-sm checkbox-primary rounded-md"
                                aria-label={t("practice.speech.defaultFor", { name: s.name })}
                                checked={s.id === defaultSpeechId}
                                disabled={savingDefault}
                                onChange={(event) =>
                                  void changeDefault(event.target.checked ? s.id : null)
                                }
                              />
                            </label>
                            <button
                              type="button"
                              aria-current={isActive ? "true" : undefined}
                              onClick={() => {
                                onSelect(s.id);
                                close();
                              }}
                              className="min-h-11 min-w-0 flex-1 px-1 py-2 text-left text-sm [overflow-wrap:anywhere]"
                            >
                              {s.name} {wordCountLabel(s.id)}
                            </button>
                            <button
                              type="button"
                              onClick={() => startRename(s)}
                              className="btn btn-ghost btn-square size-11 pointer-fine:size-8"
                              title={t("practice.speech.rename")}
                              aria-label={t("practice.speech.rename")}
                            >
                              <Pencil className="size-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingId(s.id)}
                              className="btn btn-ghost btn-square size-11 text-base-content/65 hover:text-error pointer-fine:size-8"
                              title={t("practice.speech.deleteVersion")}
                              aria-label={t("practice.speech.deleteVersion")}
                              disabled={savingDefault || speeches.length <= 1}
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="px-3 py-2 text-xs text-muted-foreground">
                <T k="practice.speech.defaultHint" />
              </p>
              <div className="border-t border-border-hairline my-1" />
              <button
                type="button"
                onClick={handleCreate}
                className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent-tint hover:text-accent"
              >
                <Plus className="h-4 w-4" />
                <T k="practice.speech.newBlank" />
              </button>
              {current && (
                <button
                  type="button"
                  onClick={handleDuplicate}
                  className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent-tint hover:text-accent"
                >
                  <Copy className="h-4 w-4" />
                  <T k="practice.speech.duplicate" />
                </button>
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        isOpen={!!deletingId}
        title={<T k="practice.speech.deleteTitle" />}
        message={
          <T
            k="practice.speech.deleteMessage"
            params={{ name: speeches.find((s) => s.id === deletingId)?.name ?? "" }}
          />
        }
        confirmText={<T k="practice.speech.deleteConfirm" />}
        cancelText={<T k="practice.speech.cancel" />}
        confirmVariant="error"
        onConfirm={confirmDelete}
        onCancel={() => setDeletingId(null)}
      />
    </div>
  );
};
