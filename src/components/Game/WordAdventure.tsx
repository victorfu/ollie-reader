import { useEffect, useRef, useState } from "react";
import { CircleAlert, Gamepad2 } from "lucide-react";
import { useAdventure } from "../../hooks/useAdventure";
import { useAdventureDefLanguage } from "../../hooks/useAdventureDefLanguage";
import { useVocabulary } from "../../hooks/useVocabulary";
import { useSpeechState } from "../../hooks/useSpeechState";
import { coinMultiplierForDefLanguage } from "../../services/economyService";
import { AdventureHome } from "./AdventureHome";
import { StageMap } from "./StageMap";
import { QuizGame } from "./QuizGame";
import { RewardModal } from "./RewardModal";
import { DailyBonusModal } from "./DailyBonusModal";
import { BossBattle } from "./BossBattle";
import { ConfirmModal } from "../common/ConfirmModal";
import { T } from "../common/T";

export function WordAdventure() {
  const {
    progress,
    isLoading,
    error,
    gameView,
    setGameView,
    stages,
    currentStage,
    isStageCompleted,
    isStagePlayable,
    quizState,
    quizTimeLimit,
    defLanguageFellBack,
    bossState,
    pendingReward,
    pendingDailyBonus,
    isClaimingDailyBonus,
    dailyBonusError,
    tokenSyncError,
    isSettling,
    canRetrySettlement,
    startQuiz,
    submitAnswer,
    advanceQuestion,
    tickTimer,
    claimReward,
    claimDailyBonus,
    dismissDailyBonus,
    retrySettlement,
    clearTokenSyncError,
    quitQuiz,
    goHome,
  } = useAdventure();

  const {
    words,
    loadVocabulary,
    error: vocabularyError,
  } = useVocabulary();
  const { speechSupported } = useSpeechState();
  const { defLanguage, updateDefLanguage } = useAdventureDefLanguage();

  // 載入詞彙用於遊戲。記下「哪一次載入已經結束」而不是單純的 boolean：
  // 換帳號（loadVocabulary 換新）或按重試時，不必在 effect 裡先把旗標清掉。
  const [vocabularyAttempt, setVocabularyAttempt] = useState(0);
  const [settledVocabularyLoad, setSettledVocabularyLoad] = useState<{
    loader: typeof loadVocabulary;
    attempt: number;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const settle = () => {
      if (cancelled) return;
      setSettledVocabularyLoad({
        loader: loadVocabulary,
        attempt: vocabularyAttempt,
      });
    };
    void loadVocabulary({ limit: 100 }).then(settle, settle);
    return () => {
      cancelled = true;
    };
  }, [loadVocabulary, vocabularyAttempt]);
  // 生字本還沒載完就開始的話，題目池會拿到空清單而默默換成備援單字
  const vocabularyReady =
    settledVocabularyLoad?.loader === loadVocabulary &&
    settledVocabularyLoad.attempt === vocabularyAttempt;

  // 處理關卡選擇。ref 擋掉連點：每點一次都會重新準備題目池（單字不足時還會呼叫 AI）
  const startingStageRef = useRef(false);
  const handleSelectStage = async (stageIndex: number) => {
    if (!vocabularyReady || startingStageRef.current) return;
    startingStageRef.current = true;
    try {
      await startQuiz(stageIndex, words, speechSupported, defLanguage);
    } finally {
      startingStageRef.current = false;
    }
  };

  // 結算失敗後離開會丟掉這一輪的獎勵：先問過再走
  const [isQuitConfirmOpen, setIsQuitConfirmOpen] = useState(false);
  const handleQuit = () => {
    if (canRetrySettlement) setIsQuitConfirmOpen(true);
    else quitQuiz();
  };
  const isPlaying = gameView === "quiz" || gameView === "boss";
  const needsQuitConfirm = canRetrySettlement && isPlaying;
  // 重試成功或這一輪已結束：把確認框的狀態一併收掉，免得下次結算失敗時自己跳出來
  if (isQuitConfirmOpen && !needsQuitConfirm) setIsQuitConfirmOpen(false);
  // 每日獎勵只在主畫面／關卡地圖出現；答題中跳出來會擋住題目，倒數卻還在跑
  const canOfferDailyBonus = gameView === "home" || gameView === "map";

  // 載入中
  if (isLoading && !progress) {
    return (
      <div className="min-h-[calc(100vh-8rem)] flex items-center justify-center">
        <div className="text-center">
          <span className="loading loading-spinner loading-lg text-primary" />
          <p className="mt-4 text-muted-foreground">
            <T k="adventure.loading" />
          </p>
        </div>
      </div>
    );
  }

  // 錯誤
  if (error) {
    return (
      <div className="min-h-[calc(100vh-8rem)] flex items-center justify-center p-4 sm:p-6">
        <div className="glass rounded-2xl shadow-floating p-6 text-center max-w-md">
          <CircleAlert
            className="mx-auto mb-4 h-10 w-10 text-error"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <h2 className="text-lg font-semibold text-error mb-2">
            <T k="adventure.loadFailed" />
          </h2>
          <p className="text-muted-foreground mb-4">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="btn btn-error btn-sm active:scale-[0.98]"
          >
            <T k="adventure.reload" />
          </button>
        </div>
      </div>
    );
  }

  // 未登入或無進度
  if (!progress) {
    return (
      <div className="min-h-[calc(100vh-8rem)] flex items-center justify-center">
        <div className="text-center">
          <Gamepad2
            className="mx-auto mb-4 h-14 w-14 text-muted-foreground"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <p className="text-muted-foreground">
            <T k="adventure.signInFirst" />
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      {tokenSyncError ? (
        <div
          className="mx-auto mb-4 flex max-w-3xl items-center justify-between gap-3 rounded-[10px] border border-error/25 bg-error/10 px-4 py-3 text-sm text-error"
          role="alert"
        >
          <span>{tokenSyncError}</span>
          {canRetrySettlement ? (
            <button
              type="button"
              onClick={() => void retrySettlement()}
              disabled={isSettling}
              className="btn btn-error btn-sm min-h-11 shrink-0"
            >
              {isSettling ? (
                <T k="adventure.settling" />
              ) : (
                <T k="adventure.retrySettlement" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={clearTokenSyncError}
              className="btn btn-ghost btn-sm min-h-11 shrink-0"
            >
              <T k="adventure.gotIt" />
            </button>
          )}
        </div>
      ) : null}

      {defLanguageFellBack ? (
        <div
          className="mx-auto mb-4 max-w-3xl rounded-[10px] border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning"
          role="status"
        >
          <T k="adventure.defFallback" />
        </div>
      ) : null}

      {/* 獎勵彈窗 */}
      {pendingReward && (
        <RewardModal reward={pendingReward} onClaim={claimReward} />
      )}

      {vocabularyReady && vocabularyError && !isPlaying ? (
        <div
          className="mx-auto mb-4 flex max-w-3xl items-center justify-between gap-3 rounded-[10px] border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning"
          role="alert"
        >
          <span>
            <T k="adventure.vocabularyFailed" />
          </span>
          <button
            type="button"
            onClick={() => setVocabularyAttempt((attempt) => attempt + 1)}
            className="btn btn-ghost btn-sm min-h-11 shrink-0"
          >
            <T k="adventure.vocabularyRetry" />
          </button>
        </div>
      ) : null}

      <ConfirmModal
        isOpen={isQuitConfirmOpen && needsQuitConfirm}
        title={<T k="adventure.quitUnsaved.title" />}
        message={<T k="adventure.quitUnsaved.message" />}
        confirmText={<T k="adventure.quitUnsaved.confirm" />}
        cancelText={<T k="adventure.quitUnsaved.cancel" />}
        onCancel={() => setIsQuitConfirmOpen(false)}
        onConfirm={() => {
          setIsQuitConfirmOpen(false);
          quitQuiz();
        }}
      />

      {/* 每日獎勵彈窗 */}
      {pendingDailyBonus && canOfferDailyBonus && (
        <DailyBonusModal
          bonus={pendingDailyBonus}
          onClaim={claimDailyBonus}
          onDismiss={dismissDailyBonus}
          isClaiming={isClaimingDailyBonus}
          error={dailyBonusError}
        />
      )}

      {/* 主要內容根據 gameView 切換 */}
      {gameView === "home" && (
        <AdventureHome
          progress={progress}
          defLanguage={defLanguage}
          onChangeDefLanguage={updateDefLanguage}
          onStartAdventure={() => setGameView("map")}
        />
      )}

      {gameView === "map" && (
        <StageMap
          stages={stages}
          progress={progress}
          isStageCompleted={isStageCompleted}
          isStagePlayable={isStagePlayable}
          coinMultiplier={coinMultiplierForDefLanguage(defLanguage)}
          isBusy={!vocabularyReady || isLoading}
          onSelectStage={handleSelectStage}
          onBack={goHome}
        />
      )}

      {gameView === "quiz" && quizState && currentStage && (
        <QuizGame
          stage={currentStage}
          quizState={quizState}
          timeLimit={quizTimeLimit}
          onSubmitAnswer={submitAnswer}
          onAdvanceQuestion={advanceQuestion}
          onTickTimer={tickTimer}
          onQuit={handleQuit}
          isSettling={isSettling}
        />
      )}

      {gameView === "boss" && quizState && bossState && currentStage && (
        <BossBattle
          stage={currentStage}
          quizState={quizState}
          bossState={bossState}
          timeLimit={quizTimeLimit}
          onSubmitAnswer={submitAnswer}
          onAdvanceQuestion={advanceQuestion}
          onTickTimer={tickTimer}
          onQuit={handleQuit}
          isSettling={isSettling}
        />
      )}

      {gameView === "reward" && (
        <div className="min-h-[calc(100vh-8rem)] flex items-center justify-center">
          <span className="loading loading-spinner loading-lg text-primary" />
        </div>
      )}
    </div>
  );
}

export default WordAdventure;
