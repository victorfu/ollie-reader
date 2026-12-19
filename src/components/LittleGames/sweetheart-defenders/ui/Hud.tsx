import {
  ArrowLeft,
  CakeSlice,
  Candy,
  Pause,
  Play,
  Snowflake,
} from "lucide-react";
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
  onGuide?: (page: EnemyKind | "basics") => void;
  onSyrup?: () => void;
  onStartWave: () => void;
  onToggleSpeed: () => void;
  onTogglePause: () => void;
  onExit: () => void;
  exitDisabled?: boolean;
};

/**
 * 戰鬥畫面上方的狀態列。
 *
 * 主要玩家是小朋友，所以剩幾條命和打到第幾波都改成用看的：蛋糕是一排圖示，
 * 被偷走就少一塊；波次是一排點，打完一波填滿一顆。原本是「12/12」「1/10」
 * 這種要先讀數字再心算的寫法。糖霜留數字，因為那個值本來就是拿來跟造價比的。
 */
export function Hud({
  hud,
  levelName,
  nextWave,
  paused,
  audio,
  holdCountdown,
  onGuide,
  onSyrup,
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
    // relative z-30：header 的 backdrop-blur 會自成一個堆疊環境，static 又排在
    // 畫布前面，音量彈窗（z-40）會被關進來、整個沉到畫布底下。給 header 一個明確
    // 的堆疊層級，讓工具列（連同它的彈窗）浮在遊玩區之上、但仍低於結算視窗。
    <header className="relative z-30 border-b border-black/5 bg-white/70 px-2 py-1 backdrop-blur-md lg:px-4">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 lg:gap-x-3">
        <button
          type="button"
          onClick={onExit}
          disabled={exitDisabled}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-[8px] px-2 text-slate-600 transition hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={t("defenders.hud.back")}
        >
          <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" />
        </button>

        <span className="hidden text-sm font-semibold tracking-tight text-slate-800 xl:inline">
          {levelName}
        </span>

        <CakeMeter cakes={hud.cakes} maxCakes={hud.maxCakes} />

        <span
          className="flex items-center gap-1 rounded-full bg-amber-100/70 px-2.5 py-1 text-sm font-semibold text-amber-700"
          role="img"
          aria-label={t("defenders.hud.frostingAmount", {
            amount: hud.frosting,
          })}
        >
          <Candy size={14} strokeWidth={2} aria-hidden="true" />
          {hud.frosting}
        </span>

        <WaveDots current={hud.waveNumber} total={hud.waveCount} />

        <div className="order-last w-full min-w-0 min-[640px]:landscape:order-none min-[640px]:landscape:w-auto min-[640px]:landscape:flex-1">
          <WavePreview
            onGuide={onGuide}
            wave={nextWave}
            waveNumber={hud.waveNumber}
          />
        </div>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <AudioButton {...audio} align="right" />

          {!finished && (
            <button
              type="button"
              onClick={onTogglePause}
              aria-pressed={paused}
              aria-label={t(
                paused ? "defenders.hud.resume" : "defenders.hud.pause",
              )}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border px-3 shadow-sm transition ${
                paused
                  ? "border-[#ff6f9f] bg-[#ff6f9f] text-white"
                  : "border-black/5 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {paused ? (
                <Play size={16} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Pause size={16} strokeWidth={2} aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleSpeed}
            className="min-h-11 min-w-11 rounded-[8px] border border-black/5 bg-white px-3 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
            aria-label={t("defenders.hud.speed")}
          >
            {hud.speed}×
          </button>

          {/* 開打後用 invisible 保留佔位而不是卸載：按鈕一下有一下沒，
              右側的暫停／速度鈕會跟著左右跳，整排工具列在每波都閃一次。 */}
          <div className="relative shrink-0">
            <button
              type="button"
              disabled={holdCountdown && hud.towers.length === 0}
              onClick={onStartWave}
              className={`min-h-11 min-w-28 rounded-[8px] bg-rose-600 disabled:bg-slate-400 px-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.98] ${TUTORIAL_HIGHLIGHT.startWave} ${
                inPrep ? "" : "invisible"
              }`}
            >
              <T k="defenders.hud.startWave" params={{ n: hud.waveNumber }} />
              <span className="flex items-center justify-center gap-1 text-[11px] leading-tight tabular-nums">
                <span className="w-6">
                  {holdCountdown ? "▶" : `${hud.prepSeconds}s`}
                </span>
                <Candy size={12} aria-hidden="true" />
                <span className="w-6">+{hud.earlyBonus}</span>
              </span>
            </button>
            <button
              type="button"
              hidden={inPrep || finished}
              onClick={onSyrup}
              disabled={hud.syrup !== "ready"}
              title={t("defenders.guide.syrup")}
              className="absolute inset-0 flex items-center justify-center gap-1 rounded-lg bg-sky-700 text-sm font-bold text-white shadow-sm transition hover:bg-sky-800 disabled:bg-slate-100 disabled:text-slate-500"
            >
              <Snowflake size={16} aria-hidden="true" />
              <T
                k={
                  hud.syrup === "used"
                    ? "defenders.guide.used"
                    : "defenders.guide.cast"
                }
              />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

/**
 * 剩下幾塊蛋糕。
 *
 * 一塊圖示一條命，被偷走的變成空殼——小朋友不用讀「9/12」就知道還剩多少、
 * 剛剛是不是掉了一塊。上限很高時（挑戰以外的難度最多 12）就退回數字，
 * 免得整排圖示把工具列擠爆。
 */
function CakeMeter({ cakes, maxCakes }: { cakes: number; maxCakes: number }) {
  const { t } = useLanguage();
  const label = t("defenders.hud.cakes", { cakes, max: maxCakes });

  if (maxCakes > 12) {
    return (
      <span
        className="flex items-center gap-1 rounded-full bg-rose-100/70 px-2.5 py-1 text-sm font-semibold text-rose-700"
        role="img"
        aria-label={label}
      >
        <CakeSlice size={14} strokeWidth={2} aria-hidden="true" />
        {cakes}/{maxCakes}
      </span>
    );
  }

  return (
    <span
      className="flex items-center gap-0.5 rounded-full bg-rose-100/70 px-2 py-1"
      role="img"
      aria-label={label}
    >
      <span className="flex items-center gap-1 text-sm font-bold text-rose-700 lg:hidden">
        <CakeSlice size={15} />
        {cakes}
      </span>
      {Array.from({ length: maxCakes }, (_, index) => (
        <CakeSlice
          key={index}
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className={
            index < cakes
              ? "hidden text-rose-600 lg:block"
              : // 被偷走的留在原位變淡，才看得出「本來有幾塊」。
                "hidden text-rose-300/50 lg:block"
          }
        />
      ))}
    </span>
  );
}

/** 打到第幾波。一波一顆點，打完填滿，正在打的那顆會亮。 */
function WaveDots({ current, total }: { current: number; total: number }) {
  const { t } = useLanguage();
  return (
    <span
      className="hidden items-center gap-1 xl:flex"
      role="img"
      aria-label={t("defenders.hud.waves", { current, total })}
    >
      {Array.from({ length: total }, (_, index) => {
        const waveNumber = index + 1;
        return (
          <span
            key={waveNumber}
            aria-hidden="true"
            className={`size-2 rounded-full transition-colors ${
              waveNumber < current
                ? "bg-[#ff6f9f]"
                : waveNumber === current
                  ? "bg-[#ff6f9f] ring-2 ring-[#ff6f9f]/30"
                  : "bg-slate-300/70"
            }`}
          />
        );
      })}
    </span>
  );
}
