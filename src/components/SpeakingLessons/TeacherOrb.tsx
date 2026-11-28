import { useEffect, useState } from "react";

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

interface TeacherOrbProps {
  /** Teacher voice level, 0 to 1. */
  level: number;
}

/** The AI teacher's avatar: glows and swells with the teacher's voice (static under reduced motion). */
export function TeacherOrb({ level }: TeacherOrbProps) {
  const reduced = usePrefersReducedMotion();
  const l = Math.min(1, Math.max(0, level));
  const style = reduced
    ? undefined
    : { transform: `scale(${1 + l * 0.18})`, boxShadow: `0 0 ${12 + l * 36}px oklch(0.6 0.2 250 / ${0.25 + l * 0.5})` };
  return (
    <div
      data-testid="teacher-orb"
      aria-hidden
      style={style}
      className="size-16 shrink-0 rounded-full bg-gradient-to-br from-accent to-accent/60 transition-[transform,box-shadow] duration-100 ease-out"
    />
  );
}
