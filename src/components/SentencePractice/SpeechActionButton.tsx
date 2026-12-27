import type { LucideIcon } from "lucide-react";
import { Tooltip } from "../common/Tooltip";

interface SpeechActionButtonProps {
  label: string;
  icon: LucideIcon;
  className: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  position?: "top" | "bottom";
  alignEnd?: boolean;
}

export function SpeechActionButton({
  label, icon: Icon, className, onClick, disabled, busy, position = "bottom", alignEnd,
}: SpeechActionButtonProps) {
  return (
    <Tooltip content={label} position={position} alignEnd={alignEnd}>
      <button
        type="button"
        aria-label={label}
        aria-busy={busy}
        disabled={disabled || busy}
        onClick={onClick}
        className={`btn btn-square size-11 sm:size-9 pointer-coarse:size-11 active:scale-[0.98] ${className}`}
      >
        {busy ? <span className="loading loading-spinner loading-xs" /> : <Icon size={18} aria-hidden />}
      </button>
    </Tooltip>
  );
}
