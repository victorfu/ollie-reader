import { useEffect } from "react";
import { motion } from "framer-motion";
import confetti from "canvas-confetti";
import type { GameReward } from "../../types/game";
import { playSound } from "../../services/gameService";
import { COIN_REWARDS } from "../../services/economyService";
import { Coins, Flame, PartyPopper, Star } from "lucide-react";
import { T } from "../common/T";

interface RewardModalProps {
  reward: GameReward;
  onClaim: () => void;
}

export function RewardModal({ reward, onClaim }: RewardModalProps) {
  // 播放慶祝動畫和音效
  useEffect(() => {
    // 先放一波煙火
    confetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 },
      colors: ["#ffd700", "#ff6b6b", "#4ecdc4", "#45b7d1", "#96ceb4"],
      disableForReducedMotion: true,
    });

    // 如果升級，放煙火雨並播放升級音效
    if (reward.newLevel) {
      playSound("levelup");
      const duration = 2000;
      const animationEnd = Date.now() + duration;
      const interval = setInterval(() => {
        if (Date.now() > animationEnd) {
          clearInterval(interval);
          return;
        }
        confetti({
          particleCount: 20,
          startVelocity: 30,
          spread: 360,
          origin: {
            x: Math.random(),
            y: Math.random() - 0.2,
          },
          disableForReducedMotion: true,
        });
      }, 150);

      return () => clearInterval(interval);
    }
  }, [reward]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", damping: 15 }}
        className="card glass rounded-2xl shadow-floating w-full max-w-md overflow-hidden"
      >
        {/* 頂部裝飾 */}
        <div className="h-24 bg-gradient-to-r from-primary via-secondary to-accent relative overflow-hidden">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
            className="absolute -top-10 -right-10 w-40 h-40 bg-white/10 rounded-full"
          />
          <motion.div
            animate={{ rotate: -360 }}
            transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
            className="absolute -bottom-10 -left-10 w-32 h-32 bg-white/10 rounded-full"
          />
          <div className="absolute inset-0 flex items-center justify-center">
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.2, type: "spring" }}
              className="text-6xl"
            >
              {reward.isBossVictory ? "👑" : "🎉"}
            </motion.span>
          </div>
        </div>

        <div className="card-body items-center text-center">
          {/* 標題 */}
          <motion.h2
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.3 }}
            className="text-2xl font-semibold tracking-tight"
          >
            <T
              k={
                reward.isBossVictory
                  ? "adventure.reward.bossTitle"
                  : "adventure.reward.stageTitle"
              }
            />
          </motion.h2>

          {/* 經驗值獎勵 */}
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.4 }}
            className="flex items-center gap-2 mt-4"
          >
            <Star className="h-9 w-9 fill-primary text-primary" strokeWidth={2} aria-hidden="true" />
            <span className="text-3xl font-bold text-primary">
              +{reward.expGained} EXP
            </span>
          </motion.div>

          {/* 扭蛋代幣獎勵 */}
          {reward.coinsGained ? (
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.5 }}
              className="flex flex-wrap items-center justify-center gap-2 mt-2"
            >
              <Coins className="h-8 w-8 text-warning" strokeWidth={2} aria-hidden="true" />
              <span className="text-2xl font-bold text-warning">
                <T
                  k="adventure.coinsGained"
                  params={{ coins: reward.coinsGained }}
                />
              </span>
              {reward.isReplay && (
                <span className="badge badge-soft badge-warning font-semibold">
                  <T k="adventure.reward.replay" />
                </span>
              )}
              {reward.defLanguage === "en" && (
                <span className="badge badge-soft badge-accent font-semibold">
                  <T
                    k="adventure.reward.englishBonus"
                    params={{ multiplier: COIN_REWARDS.englishModeMultiplier }}
                  />
                </span>
              )}
            </motion.div>
          ) : null}

          {reward.tokenSyncFailed ? (
            <div
              className="mt-3 w-full rounded-[10px] border border-error/25 bg-error/10 px-3 py-2 text-sm text-error"
              role="alert"
            >
              <T k="adventure.reward.syncFailed" />
            </div>
          ) : null}

          {/* 升級提示 */}
          {reward.newLevel && (
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.6, type: "spring" }}
              className="mt-4 p-4 bg-gradient-to-r from-warning/20 to-warning/10 rounded-xl"
            >
              <PartyPopper className="h-6 w-6" strokeWidth={2} aria-hidden="true" />
              <h3 className="text-xl font-bold text-warning mt-2">
                <T k="adventure.reward.levelUp" />
              </h3>
              <p className="text-lg font-medium">
                <T
                  k="adventure.reward.levelChange"
                  params={{ from: reward.newLevel - 1, to: reward.newLevel }}
                />
              </p>
            </motion.div>
          )}

          {/* 最高連擊紀錄 */}
          {reward.isNewHighScore && (
            <motion.div
              initial={{ x: -20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ delay: 1 }}
              className="mt-4 badge badge-warning badge-lg gap-2"
            >
              <Flame className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              <T k="adventure.reward.newCombo" />
            </motion.div>
          )}

          {/* 確認按鈕 */}
          <motion.button
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 1.2 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onClaim}
            className="btn btn-primary btn-lg w-full mt-6 shadow-elevated active:scale-[0.98]"
          >
            <T k="adventure.reward.continue" />
          </motion.button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default RewardModal;
