import type { LucideIcon } from "lucide-react";
import { Tooltip } from "../common/Tooltip";

interface SpeechActionButtonProps {
  label: string;
  /** What pressing the button will do right now, when the label alone does not say. */
  hint?: string;
  icon: LucideIcon;
  className?: string;
  onClick: () => void;
  disabled?: boolean;
}

export function SpeechActionButton({
  label, hint, icon: Icon, className = "", onClick, disabled,
}: SpeechActionButtonProps) {
  const button = (
    <button
      type="button"
      aria-label={hint && `${label} – ${hint}`}
      disabled={disabled}
      onClick={onClick}
      className={`btn min-h-11 w-full flex-nowrap gap-1.5 px-2 whitespace-nowrap active:scale-[0.98] @md:w-auto @md:px-3 sm:pointer-fine:min-h-9 sm:pointer-fine:h-9 ${className}`}
    >
      <Icon size={18} className="shrink-0" aria-hidden />
      {label}
    </button>
  );
  return hint ? <Tooltip content={hint} position="bottom">{button}</Tooltip> : button;
}
