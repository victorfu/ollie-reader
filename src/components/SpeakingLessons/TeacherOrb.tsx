import type { CSSProperties } from "react";

interface TeacherOrbProps {
  level: number;
  listening: boolean;
  live: boolean;
}

export function TeacherOrb({ level, listening, live }: TeacherOrbProps) {
  const energy = live && !listening ? Math.min(1, Math.max(0, level)) : 0;
  return (
    <div
      data-testid="teacher-orb"
      data-orb-state={!live ? "offline" : listening ? "listening" : "ready"}
      aria-hidden="true"
      className="teacher-orb"
      style={{ "--voice-energy": energy } as CSSProperties}
    >
      <span className="teacher-orb-core" />
    </div>
  );
}
