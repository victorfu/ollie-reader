import { getCharacter } from "../data/characters";
import { getEnemy } from "../data/enemies";
import { enemyNameKey } from "./names";
import type { BattleState, LiveTower } from "../types";
import { CharacterName } from "./CharacterName";
import { BattleIcon } from "./BattleIcon";
import { Coins, LogIn, Star, Trophy } from "lucide-react";
import { starsForRun, summariseRun, type RunOutcome } from "../engine/progress";
import { GACHA_DRAW_COST } from "../../gacha-machine/gachaLogic";
import { useId, type ReactNode } from "react";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import { useFocusTrap } from "./useFocusTrap";
import type { MessageKey } from "../../../../i18n/translate";
import {
  starThresholds,
  type RewardState,
  type RunRewardSummary,
} from "./rewards";

type Props = {
  report?: { towers: LiveTower[]; frosting: number };
  outcome: RunOutcome;
  finalBreach?: BattleState["finalBreach"];
  /** 這一場賺到的扭蛋代幣；0 表示這關的獎勵早就領過了 */
  coinsEarned: number;
  /**
   * 兩份獎勵（首次通關、首次三星）在這一場之後各是什麼狀態。
   * 沒給就不畫明細。
   */
  reward?: RunRewardSummary;
  isSettling: boolean;
  settlementError: ReactNode;
  totalWaves: number;
  onRetry: () => void;
  onExit: () => void;
};

export function ResultDialog({
  report,
  finalBreach,
  outcome,
  coinsEarned,
  reward,
  isSettling,
  settlementError,
  totalWaves,
  onRetry,
  onExit,
}: Props) {
  const stars = starsForRun(outcome);
  const { title, detail } = summariseRun(outcome, totalWaves);
  const cleared = outcome.phase === "cleared";
  const thresholds = starThresholds(outcome.maxCakes);
  const { t } = useLanguage();
  const titleId = useId();
  const dialogRef = useFocusTrap<HTMLDivElement>();

  return (
    // z-40：結算視窗蓋住整個畫面，要壓在工具列 header（z-30）之上。
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm">
      {/* 沒有 Esc 關閉：結算視窗只有「再玩」與「回選單」兩條路，沒有「取消」。 */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="td-sheet td-dialog w-full max-w-sm focus:outline-none"
      >
        <p className="td-result-mark" aria-hidden="true">
          {cleared ? (
            <Trophy size={44} strokeWidth={1.5} />
          ) : (
            <BattleIcon icon="cake" />
          )}
        </p>

        <h2
          id={titleId}
          className="mt-2 text-xl font-semibold tracking-tight text-slate-900"
        >
          <T k={title.key} params={title.params} />
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          <T k={detail.key} params={detail.params} />
        </p>

        {cleared && (
          <p
            className="mt-3 flex justify-center gap-1"
            role="img"
            aria-label={t("defenders.result.stars", { stars })}
          >
            {[0, 1, 2].map((index) => (
              <Star
                key={index}
                size={26}
                strokeWidth={1.5}
                aria-hidden="true"
                className={
                  index < stars
                    ? "fill-amber-400 text-amber-400"
                    : "fill-slate-200 text-slate-200"
                }
              />
            ))}
          </p>
        )}

        {/* 星數看的是蛋糕剩幾塊；把那個數字和門檻講出來，才知道下次差多少。 */}
        {cleared && (
          <p className="mt-1.5 text-xs leading-snug text-slate-500">
            <span className="font-semibold text-slate-700">
              <T
                k="defenders.result.cakesLeft"
                params={{ cakes: outcome.cakes, max: outcome.maxCakes }}
              />
            </span>
            <br />
            <T
              k="defenders.result.starRule"
              params={{ two: thresholds.two, three: thresholds.three }}
            />
          </p>
        )}

        {!cleared && finalBreach && (
          <section className="mt-3 flex items-center gap-3 rounded-xl p-3 text-left text-sm">
            <img className="size-12 object-contain" src={getEnemy(finalBreach.kind).sprite} alt="" />
            <div>
              <h3 className="font-bold">
                <T k="defenders.result.breach" params={{
                  name: t(enemyNameKey(finalBreach.kind)), n: finalBreach.pathIndex + 1,
                }} />
              </h3>
              <p className="mt-1"><T k={`defenders.guide.tip.${finalBreach.kind}`} /></p>
            </div>
          </section>
        )}

        {report && (
          <section className="mt-3 rounded-xl bg-amber-50 p-3 text-left text-xs text-amber-950">
            <h3 className="font-bold"><T k="defenders.elite.report" /></h3>
            <p className="mb-2"><T k="defenders.elite.kills" /> {outcome.kills} · <T k="defenders.elite.left" /> {report.frosting}</p>
            {[...report.towers].sort((a, b) => b.totalDamage - a.totalDamage).map((tower) => {
              const pet = getCharacter(tower.characterId);
              return pet && (
                <div key={tower.slotId} className="flex items-center gap-2 py-0.5">
                  <img src={pet.sprite} alt="" className="size-6 object-contain" />
                  <CharacterName character={pet} /> Lv.{tower.level}
                  <span className="ml-auto tabular-nums">{Math.round(tower.totalDamage)}</span>
                </div>
              );
            })}
          </section>
        )}

        {coinsEarned > 0 && (
          <p className="mt-3 flex items-center justify-center gap-1.5 rounded-[10px] bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-700">
            <Coins size={16} strokeWidth={2} aria-hidden="true" />
            <T k="defenders.result.coins" params={{ coins: coinsEarned }} />
            <span className="font-normal text-amber-600/80">
              <T
                k="defenders.result.draws"
                params={{ n: Math.floor(coinsEarned / GACHA_DRAW_COST) }}
              />
            </span>
          </p>
        )}

        {reward && (
          <ul className="mt-3 space-y-1 text-left text-xs">
            <RewardRow label="defenders.result.reward.clear" {...reward.clear} />
            <RewardRow
              label="defenders.result.reward.threeStars"
              {...reward.threeStars}
            />
          </ul>
        )}

        {/* 訪客沒有代幣錢包：講清楚這些代幣要登入才留得住，不然就是默默不見。 */}
        {reward && reward.guestCoinsPending > 0 && (
          <p className="mt-2 flex items-center justify-center gap-1.5 rounded-[10px] bg-[#e1eddb] px-3 py-2 text-xs font-semibold text-[#1a5544]">
            <LogIn size={14} strokeWidth={2} aria-hidden="true" className="shrink-0" />
            <T
              k="defenders.guest.resultPending"
              params={{ coins: reward.guestCoinsPending }}
            />
          </p>
        )}

        {isSettling && (
          <p
            role="status"
            className="mt-3 flex items-center justify-center gap-2 text-sm font-medium text-slate-600"
          >
            <span className="loading loading-spinner loading-sm" />
            <T k="defenders.result.settling" />
          </p>
        )}

        {!isSettling && settlementError && (
          <p role="alert" className="mt-3 text-sm font-medium text-amber-700">
            {settlementError}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={onRetry}
            disabled={isSettling}
            className="td-primary px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <T
              k={
                isSettling
                  ? "defenders.result.settling"
                  : cleared
                    ? "defenders.result.playAgain"
                    : "defenders.result.retry"
              }
            />
          </button>
          <button
            type="button"
            onClick={onExit}
            disabled={isSettling}
            className="td-secondary px-4 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <T k="defenders.result.menu" />
          </button>
        </div>
      </div>
    </div>
  );
}

const REWARD_STATE: Record<RewardState, { label: MessageKey; className: string }> = {
  earned: {
    label: "defenders.result.reward.earned",
    className: "bg-amber-100 text-amber-800",
  },
  claimed: {
    label: "defenders.result.reward.claimed",
    className: "bg-slate-100 text-slate-500",
  },
  missed: {
    label: "defenders.result.reward.missed",
    className: "bg-white text-slate-400 ring-1 ring-inset ring-black/5",
  },
  guest: {
    label: "defenders.result.reward.guest",
    className: "bg-sky-100 text-[#1a5544]",
  },
};

/** 一份獎勵一列：是什麼、值多少、這次拿到了還是早就領過。 */
function RewardRow({
  label,
  coins,
  state,
}: {
  label: MessageKey;
  coins: number;
  state: RewardState;
}) {
  const badge = REWARD_STATE[state];

  return (
    <li
      data-reward={state}
      className="flex items-center gap-2 rounded-[8px] bg-[#fff8e6] px-2.5 py-1.5"
    >
      <span className="min-w-0 flex-1 font-medium text-slate-700">
        <T k={label} />
      </span>
      <span className="flex shrink-0 items-center gap-1 tabular-nums text-slate-500">
        <Coins size={12} strokeWidth={2} aria-hidden="true" />
        <T k="defenders.result.reward.coins" params={{ coins }} />
      </span>
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
      >
        <T k={badge.label} />
      </span>
    </li>
  );
}
