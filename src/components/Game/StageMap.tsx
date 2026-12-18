import { Fragment } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Coins, Hand, Lock, Skull, Star } from "lucide-react";
import type { Stage, PlayerProgress } from "../../types/game";
import { coinsForStageClear } from "../../services/economyService";
import { replayClearTokens } from "../../services/gameReplayReward";
import {
  CHAPTERS,
  getChapterForStageIndex,
  type Chapter,
} from "../../constants/chapters";
import { useLanguage } from "../../hooks/useLanguage";
import { msg } from "../../i18n/translate";
import { T } from "../common/T";

interface StageMapProps {
  stages: Stage[];
  progress: PlayerProgress;
  isStageCompleted: (stageIndex: number) => boolean;
  isStagePlayable: (stageIndex: number) => boolean;
  /** 代幣倍率（英文模式為 2），讓預覽數字與實際入帳一致 */
  coinMultiplier: number;
  /** 生字本還在載入、或正在準備題目：先不能選關，並顯示載入中 */
  isBusy?: boolean;
  onSelectStage: (stageIndex: number) => void;
  onBack: () => void;
}

export function StageMap({
  stages,
  progress,
  isStageCompleted,
  isStagePlayable,
  coinMultiplier,
  isBusy = false,
  onSelectStage,
  onBack,
}: StageMapProps) {
  const reduceMotion = useReducedMotion();
  const { t } = useLanguage();
  const completedCount = stages.filter((_, i) => isStageCompleted(i)).length;
  const progressPercent = Math.round(
    (completedCount / (stages.length || 1)) * 100,
  );

  // 章節分隔線（含該章 mini 進度）
  const renderDivider = (chapter: Chapter) => {
    const ci = CHAPTERS.indexOf(chapter);
    const endIdx =
      ci + 1 < CHAPTERS.length
        ? CHAPTERS[ci + 1].firstStageIndex
        : stages.length;
    let done = 0;
    for (let k = chapter.firstStageIndex; k < endIdx; k++) {
      if (isStageCompleted(k)) done++;
    }
    return (
      <div className="col-span-full mt-2">
        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-border-hairline" />
          <div className="text-center">
            <h2 className="text-base font-semibold">{chapter.name}</h2>
            <p className="text-xs text-muted-foreground">{chapter.subtitle}</p>
          </div>
          <div className="h-px flex-1 bg-border-hairline" />
        </div>
        <p className="text-center text-xs text-muted-foreground mt-1">
          <T
            k="adventure.map.chapterProgress"
            params={{ done, total: endIdx - chapter.firstStageIndex }}
          />
        </p>
      </div>
    );
  };

  return (
    <div className="min-h-[calc(100vh-8rem)] flex flex-col">
      {/* 頂部區域 - 固定顯示 */}
      <div className="sticky top-0 z-10 toolbar pb-4">
        <div className="px-4 sm:px-6 pt-4">
          {/* 返回按鈕與標題 */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={onBack}
              className="btn btn-circle btn-ghost btn-sm pointer-coarse:size-11 active:scale-[0.98]"
              aria-label={t("adventure.map.back")}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
            <div className="flex-1">
              <h1 className="text-lg font-semibold tracking-tight">
                <T k="adventure.map.title" />
              </h1>
              <p className="text-sm text-muted-foreground">
                <T k="adventure.map.subtitle" />
              </p>
            </div>
            <div className="badge badge-primary badge-lg gap-1">
              <span className="text-xs">Lv.</span>
              <span className="font-bold">{progress.level}</span>
            </div>
          </div>

          {/* 進度條 */}
          <div className="surface-card rounded-2xl p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium">
                <T k="adventure.map.progress" />
              </span>
              <span className="text-sm text-muted-foreground">
                <T
                  k="adventure.map.progressCount"
                  params={{ done: completedCount, total: stages.length }}
                />
              </span>
            </div>
            <div className="relative h-3 bg-base-300 rounded-full overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${progressPercent}%` }}
                transition={{ duration: 0.8, ease: "easeOut" }}
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-primary to-secondary rounded-full"
              />
            </div>
            <div className="flex justify-between mt-1">
              <span className="text-xs text-muted-foreground">
                <T k="adventure.map.progressStart" />
              </span>
              <span className="text-xs font-medium text-primary">
                {progressPercent}%
              </span>
              <span className="text-xs text-muted-foreground">
                <T k="adventure.map.progressEnd" />
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 關卡列表 - 垂直捲動 */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-8">
        <div className="grid gap-4 auto-grid">
          {stages.map((stage, index) => {
            const completed = isStageCompleted(index);
            const playable = isStagePlayable(index);
            const locked = !playable && !completed;
            const isCurrent = index === progress.currentStageIndex;
            const clearCoins = coinsForStageClear(
              stage.rewardCoins,
              stage.isBoss,
              coinMultiplier,
            );

            // 章節分隔 + 鎖定章節 teaser
            const chapterStart = CHAPTERS.find(
              (c) => c.firstStageIndex === index,
            );
            const myChapter = getChapterForStageIndex(index);
            const chapterLocked =
              !isStageCompleted(myChapter.firstStageIndex) &&
              !isStagePlayable(myChapter.firstStageIndex);

            // 鎖定章節：只在開頭顯示 teaser，其餘關卡隱藏
            if (chapterLocked && index !== myChapter.firstStageIndex) {
              return null;
            }

            const dividerNode = chapterStart
              ? renderDivider(chapterStart)
              : null;

            if (chapterLocked) {
              const prevName = stages[index - 1]?.name;
              return (
                <Fragment key={stage.id}>
                  {dividerNode}
                  <div className="col-span-full surface-card rounded-2xl p-6 text-center">
                    <Lock
                      className="mx-auto h-9 w-9 text-base-content/40"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <p className="mt-2 font-semibold">
                      <T
                        k="adventure.map.chapterLocked"
                        params={{
                          stage: prevName ?? msg("adventure.map.previousStage"),
                          chapter: myChapter.name,
                        }}
                      />
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {myChapter.subtitle}
                    </p>
                  </div>
                </Fragment>
              );
            }

            return (
              <Fragment key={stage.id}>
                {dividerNode}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.03 }}
                >
                <button
                  onClick={() => playable && !isBusy && onSelectStage(index)}
                  disabled={locked || isBusy}
                  aria-busy={isBusy || undefined}
                  className={`
                    relative w-full text-left rounded-2xl transition-all duration-200
                    ${
                      locked
                        ? "opacity-60 cursor-not-allowed"
                        : isBusy
                          ? "cursor-wait"
                          : "active:scale-[0.98]"
                    }
                    ${
                      completed
                        ? "bg-success/10 border-2 border-success/30 hover:border-success/50"
                        : ""
                    }
                    ${
                      isCurrent
                        ? "bg-primary/10 border-2 border-primary"
                        : ""
                    }
                    ${
                      playable && !completed && !isCurrent
                        ? "surface-card border-2 border-border-hairline hover:border-primary/50 hover:shadow-elevated"
                        : ""
                    }
                    ${
                      locked ? "bg-base-200/50 border-2 border-border-hairline" : ""
                    }
                  `}
                >
                  <div className="p-4">
                    <div className="flex items-start gap-4">
                      {/* 關卡圖示 */}
                      <div
                        className={`
                          relative shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-xl flex items-center justify-center
                          ${completed ? "bg-success text-success-content" : ""}
                          ${isCurrent ? "bg-primary text-primary-content" : ""}
                          ${
                            playable && !completed && !isCurrent
                              ? "bg-base-200"
                              : ""
                          }
                          ${locked ? "bg-base-300/50" : ""}
                          ${stage.isBoss ? "ring-2 ring-error/50" : ""}
                        `}
                      >
                        {completed ? (
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-7 w-7 sm:h-8 sm:w-8"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                          >
                            <path
                              fillRule="evenodd"
                              d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                              clipRule="evenodd"
                            />
                          </svg>
                        ) : locked ? (
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-7 w-7 sm:h-8 sm:w-8 text-base-content/30"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                          >
                            <path
                              fillRule="evenodd"
                              d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z"
                              clipRule="evenodd"
                            />
                          </svg>
                        ) : stage.isBoss ? (
                          <Skull className="h-7 w-7 sm:h-8 sm:w-8" strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <span className="text-xl sm:text-2xl font-bold">
                            {stage.stageNumber}
                          </span>
                        )}

                        {/* Boss 標籤 */}
                        {stage.isBoss && (
                          <span className="absolute -top-1 -right-1 badge badge-error badge-xs">
                            BOSS
                          </span>
                        )}
                      </div>

                      {/* 關卡資訊 */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <h3
                            className={`font-semibold truncate ${
                              locked ? "text-base-content/40" : ""
                            }`}
                          >
                            {stage.name}
                          </h3>
                          {isCurrent && (
                            <span className="badge badge-primary badge-xs shrink-0 whitespace-nowrap">
                              {t("adventure.map.current")}
                            </span>
                          )}
                        </div>

                        {/* 獎勵資訊 */}
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              locked ? "text-base-content/30" : "text-primary"
                            }`}
                          >
                            <Star className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                            +{stage.rewardExp} EXP
                          </span>

                          {/* 扭蛋代幣獎勵預覽：已通關的關卡顯示打折後的重玩獎勵，
                              和結算實際入帳的金額一致 */}
                          {!locked && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-warning">
                              <Coins
                                className="h-3.5 w-3.5"
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                              {completed
                                ? t("adventure.map.replayCoins", {
                                    coins: replayClearTokens(clearCoins),
                                  })
                                : t("adventure.map.coins", {
                                    coins: clearCoins,
                                  })}
                            </span>
                          )}
                        </div>

                        {/* 等級需求 */}
                        {locked && stage.requiredLevel > progress.level && (
                          <div className="mt-1 text-xs text-error flex items-center gap-1">
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              className="h-3 w-3"
                              viewBox="0 0 20 20"
                              fill="currentColor"
                            >
                              <path
                                fillRule="evenodd"
                                d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z"
                                clipRule="evenodd"
                              />
                            </svg>
                            <T
                              k="adventure.map.requiredLevel"
                              params={{ level: stage.requiredLevel }}
                            />
                          </div>
                        )}
                      </div>

                      {/* 右側箭頭 */}
                      {playable && (
                        <div className="shrink-0 self-center">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className={`h-5 w-5 ${
                              isCurrent
                                ? "text-primary"
                                : "text-base-content/30"
                            }`}
                            viewBox="0 0 20 20"
                            fill="currentColor"
                          >
                            <path
                              fillRule="evenodd"
                              d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 當前關卡的脈動光暈：畫在卡片外側，避免與卡片自身的
                      border-2 疊成雙線（inset-0 會落在 border box 內緣，
                      且圓角半徑已被 border 內縮 2px，轉角會對不齊） */}
                  {isCurrent && (
                    <motion.div
                      animate={reduceMotion ? undefined : { opacity: [0.2, 0.6, 0.2] }}
                      transition={{ duration: 2, repeat: Infinity }}
                      className="absolute -inset-1 rounded-[20px] border-2 border-primary opacity-40 pointer-events-none"
                    />
                  )}
                </button>
                </motion.div>
              </Fragment>
            );
          })}
        </div>
      </div>

      {/* 底部提示 - 固定顯示 */}
      <div className="sticky bottom-0 toolbar pt-4 pb-4 px-4 sm:px-6">
        <div className="text-center">
          {isBusy ? (
            <p
              className="inline-flex items-center gap-2 text-sm text-muted-foreground"
              role="status"
            >
              <span
                className="loading loading-spinner loading-xs"
                aria-hidden="true"
              />
              <T k="adventure.loading" />
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              <Hand
                className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]"
                strokeWidth={2}
                aria-hidden="true"
              />
              <T k="adventure.map.hint" />
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default StageMap;
