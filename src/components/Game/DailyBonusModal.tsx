import { motion } from "framer-motion";
import { Coins, Flame } from "lucide-react";
import type { DailyBonusResult } from "../../services/economyService";
import { T } from "../common/T";

interface DailyBonusModalProps {
  bonus: DailyBonusResult;
  onClaim: () => void;
  /** 這次先不領：關掉提示但不入帳，下次進遊戲會再問 */
  onDismiss: () => void;
  isClaiming?: boolean;
  error?: string | null;
}

export function DailyBonusModal({
  bonus,
  onClaim,
  onDismiss,
  isClaiming = false,
  error = null,
}: DailyBonusModalProps) {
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
        className="card glass rounded-2xl shadow-floating w-full max-w-sm text-center"
      >
        <div className="card-body items-center">
          <motion.span
            initial={{ scale: 0, rotate: -20 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: "spring", delay: 0.1 }}
            className="text-6xl"
          >
            🎁
          </motion.span>
          <h2 className="text-2xl font-semibold tracking-tight mt-2">
            <T k="adventure.daily.title" />
          </h2>
          {bonus.streakDays > 1 && (
            <div className="badge badge-error badge-lg gap-1 mt-1">
              <Flame className="mr-1 inline h-3.5 w-3.5 align-[-2px]" strokeWidth={2} aria-hidden="true" />
              <T k="adventure.daily.streak" params={{ days: bonus.streakDays }} />
            </div>
          )}
          <div className="flex items-center gap-2 mt-4">
            <Coins className="h-9 w-9 text-warning" strokeWidth={2} aria-hidden="true" />
            <span className="text-3xl font-bold text-warning">
              <T k="adventure.coinsGained" params={{ coins: bonus.coins }} />
            </span>
          </div>
          {error ? (
            <div
              className="mt-3 w-full rounded-[10px] border border-error/25 bg-error/10 px-3 py-2 text-sm text-error"
              role="alert"
            >
              {error}
            </div>
          ) : null}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onClaim}
            disabled={isClaiming}
            className="btn btn-primary btn-lg w-full mt-6 active:scale-[0.98] disabled:cursor-not-allowed"
          >
            <T
              k={
                isClaiming
                  ? "adventure.daily.claiming"
                  : error
                    ? "adventure.daily.retry"
                    : "adventure.daily.claim"
              }
            />
          </motion.button>
          {/* 離線時領取可能失敗或一直卡住：一定要有不領也能離開的路 */}
          <button
            type="button"
            onClick={onDismiss}
            className="btn btn-ghost w-full mt-2 min-h-11 active:scale-[0.98]"
          >
            <T k="adventure.daily.later" />
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default DailyBonusModal;
