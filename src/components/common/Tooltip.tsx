interface TooltipProps {
  content: string;
  position?: "top" | "bottom" | "left" | "right";
  alignEnd?: boolean;
  children: React.ReactNode;
}

/**
 * Tailwind only emits the DaisyUI classes it can find as literal strings in the
 * source, so the placement is looked up rather than interpolated: a
 * `tooltip-${position}` template produced no rule at all, leaving every tooltip
 * at DaisyUI's default top placement whatever the caller asked for.
 */
const POSITION_CLASS = {
  top: "tooltip-top",
  bottom: "tooltip-bottom",
  left: "tooltip-left",
  right: "tooltip-right",
} as const;

export function Tooltip({
  content,
  position = "top",
  alignEnd = false,
  children,
}: TooltipProps) {
  // Offset only the bubble, leaving the arrow centered on the trigger.
  const end = alignEnd && (position === "top" || position === "bottom")
    ? "before:left-auto before:right-0 before:translate-x-1/2"
    : "";
  return (
    <div className={`tooltip ${POSITION_CLASS[position]} ${end}`} data-tip={content}>
      {children}
    </div>
  );
}
