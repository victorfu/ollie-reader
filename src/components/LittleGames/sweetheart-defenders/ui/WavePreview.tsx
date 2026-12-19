import type { Counts } from "../engine/waveStatus";
import { BattleIcon } from "./BattleIcon";
import { useLanguage } from "../../../../hooks/useLanguage";
import { getEnemy } from "../data/enemies";
import { previewWave } from "../engine/waves";
import type { EnemyKind, WaveSpec } from "../types";
import { T } from "../../../common/T";
import { enemyNameKey } from "./names";

type Props = {
  wave: WaveSpec | undefined;
  waveNumber: number;
  total?: number;
  remaining?: Counts;
  onGuide?: (page: EnemyKind | "basics") => void;
};

export function WavePreview({ wave, waveNumber, total, remaining, onGuide }: Props) {
  const { t } = useLanguage();
  if (!wave) return null;
  const groups = previewWave(wave);
  if (remaining) {
    for (const entry of groups) entry.count = remaining[entry.kind] ?? 0;
    for (const kind of Object.keys(remaining) as EnemyKind[]) {
      if (!groups.some((entry) => entry.kind === kind)) groups.push({ kind, count: remaining[kind]! });
    }
  }

  return (
    <div className="td-waves">
      <button
        type="button"
        className="td-book"
        onClick={() => onGuide?.("basics")}
        title={t("defenders.guide.title")}
        aria-label={t("defenders.guide.title")}
      >
        <BattleIcon icon="book" />
      </button>
      <strong className="td-wave-number">
        <T k="defenders.hud.wave" params={{ n: waveNumber }} />
        {total && (
          <progress
            value={waveNumber}
            max={total}
            aria-label={t("defenders.hud.waves", { current: waveNumber, total })}
          />
        )}
      </strong>
      <div className="td-foes">
        {groups.map(({ kind, count }) => {
          const spec = getEnemy(kind);
          return (
            <button
              key={kind}
              type="button"
              onClick={() => onGuide?.(kind)}
              title={t(enemyNameKey(kind))}
              data-boss={spec.boss}
              data-cleared={count === 0}
            >
              <img src={spec.sprite} alt="" />
              {spec.boss && <span className="sr-only">BOSS</span>}
              <span className="sr-only">
                <T k={enemyNameKey(kind)} />
              </span>
              <b>×{count}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}
