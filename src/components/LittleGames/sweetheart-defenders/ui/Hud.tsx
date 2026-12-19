import { getEnemy } from "../data/enemies";
import { enemyNameKey } from "./names";
import { BattleIcon } from "./BattleIcon";
import { ArrowLeft, Swords, Pause, Play } from "lucide-react";
import type { EnemyKind, WaveSpec } from "../types";
import type { AudioControls } from "../useAudioSettings";
import { AudioButton } from "./AudioControls";
import type { HudSnapshot } from "./BattleScreen";
import { WavePreview } from "./WavePreview";
import { useLanguage } from "../../../../hooks/useLanguage";
import type { ReactNode } from "react";
import { T } from "../../../common/T";
import { TUTORIAL_HIGHLIGHT } from "./tutorial";

type Props = {
  hud: HudSnapshot;
  /** 關卡名。通常是一個 <T>，英文介面才會帶中文提示。 */
  levelName: ReactNode;
  nextWave: WaveSpec | undefined;
  paused: boolean;
  audio: AudioControls;
  holdCountdown?: boolean;
  onScout?: () => void;
  onGuide?: (page: EnemyKind | "basics") => void;
  onStartWave: () => void;
  onToggleSpeed: () => void;
  onTogglePause: () => void;
  onExit: () => void;
  exitDisabled?: boolean;
};

export function Hud({
  hud,
  levelName,
  nextWave,
  paused,
  audio,
  holdCountdown,
  onGuide,
  onScout,
  onStartWave,
  onToggleSpeed,
  onTogglePause,
  onExit,
  exitDisabled = false,
}: Props) {
  const inPrep = hud.phase === "prep";
  const finished = hud.phase === "cleared" || hud.phase === "lost";
  const { t } = useLanguage();

  return (
    <header className="td-hud">
      <div className="td-resources">
        <button
          type="button"
          className="td-control"
          onClick={onExit}
          disabled={exitDisabled}
          aria-label={t("defenders.hud.back")}
        >
          <ArrowLeft size={20} />
        </button>
        <strong className="td-location">{levelName}</strong>
        <span
          className="td-meter"
          data-danger={!!hud.danger}
          role="img"
          aria-label={t("defenders.hud.cakes", { cakes: hud.cakes, max: hud.maxCakes })}
        >
          <BattleIcon icon="cake" />
          <b className={hud.cakes <= 3 ? "text-rose-300" : ""}>{hud.cakes}</b>
          <small>/{hud.maxCakes}</small>
        </span>
        <span
          className="td-meter"
          role="img"
          aria-label={t("defenders.hud.frostingAmount", { amount: hud.frosting })}
        >
          <BattleIcon icon="candy" />
          <b className="text-amber-200">{hud.frosting}</b>
        </span>
      </div>
      <WavePreview
        onGuide={onGuide}
        onScout={onScout}
        wave={nextWave}
        waveNumber={hud.waveNumber}
        total={hud.waveCount}
        remaining={hud.remaining}
      />
      <div className="td-controls">
        <AudioButton {...audio} align="right" />
        <button
          type="button"
          onClick={onToggleSpeed}
          className="td-control"
          aria-label={t("defenders.hud.speed")}
        >
          {hud.speed}×
        </button>
        <button
          type="button"
          onClick={onTogglePause}
          aria-pressed={paused}
          className="td-control"
          aria-label={t(paused ? "defenders.hud.resume" : "defenders.hud.pause")}
        >
          {paused ? <Play size={18} fill="currentColor" /> : <Pause size={18} fill="currentColor" />}
        </button>
        <div className="td-call">
          <button
            type="button"
            onClick={onStartWave}
            disabled={!inPrep || (holdCountdown && hud.towers.length === 0)}
            className={`td-go ${TUTORIAL_HIGHLIGHT.startWave} ${inPrep ? "" : "invisible"}`}
          >
            <BattleIcon icon="horn" />
            <span>
              <T k="defenders.hud.startWave" params={{ n: hud.waveNumber }} />
              <small>
                {!holdCountdown && `${hud.prepSeconds}s · `}+{hud.earlyBonus}
              </small>
            </span>
          </button>
          {hud.incoming && !hud.danger && (
            <span className="td-incoming">
              <img src={getEnemy(hud.incoming.kind).sprite} alt={t(enemyNameKey(hud.incoming.kind))} />
              <span>{t("defenders.scout.entry", { n: hud.incoming.entrance })}<br />{hud.incoming.seconds}s</span>
            </span>
          )}
          <span hidden={inPrep || finished} className="td-score" data-danger={!!hud.danger} role="status">
            <Swords size={18} />
            <T k={hud.danger ? "defenders.field.danger" : "defenders.elite.kills"} />{" "}
            {hud.danger || hud.kills}
          </span>
        </div>
      </div>
    </header>
  );
}
