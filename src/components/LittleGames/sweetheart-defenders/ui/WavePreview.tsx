import { BookOpen } from "lucide-react";
import { getEnemy } from "../data/enemies";
import { previewWave } from "../engine/waves";
import type { EnemyKind, WaveSpec } from "../types";
import { T } from "../../../common/T";
import { enemyNameKey } from "./names";

type Props = {
  wave: WaveSpec | undefined;
  waveNumber: number;
  onGuide?: (page: EnemyKind | "basics") => void;
};

export function WavePreview({ wave, waveNumber, onGuide }: Props) {
  if (!wave) return null;

  return (
    <div className="flex items-center gap-1 text-xs lg:gap-2">
      <button
        type="button"
        onClick={() => onGuide?.("basics")}
        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-violet-100 px-3 font-bold text-violet-800 hover:bg-violet-200"
      >
        <BookOpen size={16} aria-hidden="true" />
        <span className="max-xl:landscape:sr-only">
          <T k="defenders.guide.title" />
        </span>
      </button>
      <span className="shrink-0 font-semibold text-slate-600">
        <T k="defenders.hud.wave" params={{ n: waveNumber }} />
      </span>
      <div className="@container flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
        {previewWave(wave).map(({ kind, count }) => {
          const spec = getEnemy(kind);
          return (
            <button
              key={kind}
              type="button"
              onClick={() => onGuide?.(kind)}
              className={`flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2 font-semibold @max-[42rem]:flex-col @max-[42rem]:gap-0 @max-[42rem]:px-1 @max-[42rem]:leading-none text-slate-700 hover:border-violet-300 ${spec.boss ? "border-amber-200 bg-amber-50" : "border-black/5 bg-white"}`}
            >
              <img src={spec.sprite} alt="" className="size-9 object-contain @max-[42rem]:size-7" />
              {spec.boss && <span className="text-amber-700 @max-[42rem]:sr-only">BOSS</span>}
              <span className="@max-[42rem]:sr-only">
                <T k={enemyNameKey(kind)} />
              </span>
              <span className="tabular-nums text-violet-700">×{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
