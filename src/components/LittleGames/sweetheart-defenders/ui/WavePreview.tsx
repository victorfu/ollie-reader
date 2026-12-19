import { ChevronDown, Shield, Wind } from "lucide-react";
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
  onScout?: () => void;
  onGuide?: (page: EnemyKind | "basics") => void;
};

export function WavePreview({ wave, waveNumber, total, remaining, onGuide, onScout }: Props) {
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
      <button type="button" className="td-wave-number" onClick={onScout}
        title={t("defenders.scout.title") + " (V)"} aria-haspopup="dialog" aria-keyshortcuts="V"
        aria-label={t("defenders.hud.waves", { current: waveNumber, total: total ?? waveNumber }) + " · " + t("defenders.scout.title")}>
        <T k="defenders.hud.wave" params={{ n: waveNumber }} />
        <ChevronDown size={14} className="inline" aria-hidden="true" />
        {total && (
          <progress
            value={waveNumber}
            max={total}
            aria-label={t("defenders.hud.waves", { current: waveNumber, total })}
          />
        )}
      </button>
      <div className="td-foes">
        {groups.map(({ kind, count }) => {
          const spec = getEnemy(kind);
          const tactic = kind === "chocolate" && wave.escort ? "escort" :
            kind === "lollipop" && wave.slipstream ? "slipstream" : null;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => onGuide?.(kind)}
              title={t(enemyNameKey(kind)) + (tactic ? " · " + t(`defenders.formation.${tactic}`) : "")}
              data-boss={spec.boss}
              data-cleared={count === 0}
            >
              <img src={spec.sprite} alt="" />
              {spec.boss && <span className="sr-only">BOSS</span>}
              <span className="sr-only">
                <T k={enemyNameKey(kind)} />
              </span>
              <b>×{count}</b>
              {tactic && (
                <span className="td-tactic" role="img" aria-label={t(`defenders.formation.${tactic}`)}>
                  {tactic === "escort" ? <Shield size={12} /> : <Wind size={12} />}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
