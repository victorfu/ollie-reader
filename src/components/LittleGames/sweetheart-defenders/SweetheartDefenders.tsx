import { SHOP_CHALLENGE } from "./data/shopChallenge";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../../hooks/useAuth";
import { isLevelUnlocked } from "./data/unlocks";
import { LEVELS } from "./data/levels";
import { BattleScreen } from "./ui/BattleScreen";
import { SquadSelect } from "./ui/SquadSelect";
import { TitleScreen } from "./ui/TitleScreen";
import { useCampaignSave } from "./useCampaignSave";
import { useTowerRoster } from "./useTowerRoster";
import {
  readSquadCache,
  readAutoMode,
  writeAutoMode,
  sanitizeSquad,
  validateSquad,
  writeSquadCache,
} from "./squad";
import {
  readBattleSnapshot,
  readScreenSession,
  writeBattleSnapshot,
  writeScreenSession,
} from "./screenSession";
import type { BattleSnapshot } from "./engine/snapshot";
import { useAudioSettings } from "./useAudioSettings";
import { playMusic, playSfx, stopMusic } from "./audio";
import { SETTLEMENT_TIMEOUT_MS } from "./constants";
import type { MessageKey } from "../../../i18n/translate";
import { T } from "../../common/T";
import { levelNameKey } from "./ui/names";
import {
  describeRunReward,
  pendingGuestCoins,
  type RunRewardSummary,
} from "./ui/rewards";
import { useTutorialFlag } from "./ui/useTutorialFlag";

type Props = {
  onExit?: () => void;
};

type Screen =
  | { kind: "title" }
  | { kind: "squad"; levelId: string }
  | {
      kind: "battle";
      levelId: string;
      /** 這一場帶進來的隊伍；重試沿用，回路線頁重進才重選 */
      squadIds: string[];
      runId: number;
      elite?: boolean;
      /** 重新載入前存下的戰鬥快照；只有接回來的那一場有，重試就丟掉 */
      resume?: BattleSnapshot;
    };

/**
 * 甜心防衛隊 — 全螢幕塔防遊戲。
 *
 * 進度由 useCampaignSave 負責（本機 + Firestore），這裡只管畫面切換。
 */
export default function SweetheartDefenders({ onExit }: Props) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  // standalone 遊戲位於 App 的登入 gate 之前，auth 可在不卸載 route 的情況下改變。
  // 以 uid 切斷整個場次，避免 A 開始的戰鬥在切到 B 後才結算到 B，也重置選隊狀態。
  return (
    <SweetheartSession
      key={uid ? `user:${uid}` : "guest"}
      uid={uid}
      onExit={onExit}
    />
  );
}

function SweetheartSession({
  uid,
  onExit,
}: Props & { uid: string | null }) {
  // 整頁 reload(部署自動更新、iPad 回收分頁、錯誤重試)後,回到上次
  // 所在關卡的選隊畫面,而不是把打到一半的人丟回標題頁。
  const [screen, setScreen] = useState<Screen>(() => {
    // 有打到一半的戰鬥(每一波開打前存的快照)就直接接回去。讀的時候已經
    // 驗過版本與內容,壞掉或套不上現在地圖的快照會被丟掉,走下面的老路。
    const resume = readBattleSnapshot(uid);
    if (resume) {
      return {
        kind: "battle",
        levelId: resume.levelId,
        elite: resume.rally !== undefined,
        squadIds: resume.squadIds,
        runId: 0,
        resume,
      };
    }
    const levelId = readScreenSession(uid);
    return levelId ? { kind: "squad", levelId } : { kind: "title" };
  });
  const {
    save,
    status,
    isSignedIn,
    lastRecovery,
    guestCredit,
    dismissGuestCredit,
    recordResult,
  } = useCampaignSave();
  // 能放上塔位的角色來自扭蛋機的收藏，不是這個遊戲自己的解鎖表。
  const roster = useTowerRoster();
  const [autoMode, setAutoMode] = useState(() => readAutoMode(uid));
  const audio = useAudioSettings();
  // 新手教學只在第一關、只教一次；「看過了」記在這台裝置。
  const tutorial = useTutorialFlag(uid);
  const [lastCoinsEarned, setLastCoinsEarned] = useState(0);
  // 這一場兩份獎勵的狀態，用**結算前**的進度算好存起來：結算後領獎紀錄就
  // 寫進存檔了，再算只會全部變成「已領過」。
  const [runReward, setRunReward] = useState<RunRewardSummary | null>(null);
  const [isSettling, setIsSettling] = useState(false);
  const [settlementError, setSettlementError] = useState<MessageKey | null>(null);
  const [deferredRecoveryRequestId, setDeferredRecoveryRequestId] = useState<
    number | null
  >(null);
  const settlementIdRef = useRef(0);
  const settlementPendingRef = useRef(false);
  const settlementTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSettlementTimer = useCallback(() => {
    if (settlementTimerRef.current === null) return;
    clearTimeout(settlementTimerRef.current);
    settlementTimerRef.current = null;
  }, []);

  useEffect(
    () => () => {
      settlementIdRef.current += 1;
      settlementPendingRef.current = false;
      clearSettlementTimer();
    },
    [clearSettlementTimer],
  );

  const backToTitle = useCallback(() => {
    if (settlementPendingRef.current) return;
    settlementIdRef.current += 1;
    clearSettlementTimer();
    setDeferredRecoveryRequestId(null);
    // 自己決定離開的戰鬥不留存檔點,下次進來不會被拉回去。
    writeBattleSnapshot(uid, null);
    setScreen({ kind: "title" });
  }, [clearSettlementTimer, uid]);

  useEffect(() => {
    writeScreenSession(uid, screen.kind === "title" ? null : screen.levelId);
  }, [screen, uid]);

  // 不在戰鬥裡就放選單音樂；戰鬥的曲子由 BattleScreen 自己接手。
  const inBattle = screen.kind === "battle";
  useEffect(() => {
    if (inBattle) return;
    playMusic("menu");
    return () => stopMusic();
  }, [inBattle]);

  // 點關卡不再直接開戰，先進選隊畫面挑這一場要帶誰。
  const openSquadSelect = useCallback((levelId: string) => {
    if (!isLevelUnlocked(levelId, save.levelStars)) return;
    playSfx("select");
    setScreen({ kind: "squad", levelId });
  }, [save.levelStars]);

  const startBattle = useCallback(
    (levelId: string, squadIds: string[], elite = false) => {
      if (!isLevelUnlocked(levelId, save.levelStars)) return;
      // 全員應援的隊伍一滴血都打不掉;選隊畫面已經擋了,這裡再守一次。
      const validation = validateSquad(squadIds);
      if (!validation.ok && validation.reason === "noAttacker") return;
      settlementIdRef.current += 1;
      settlementPendingRef.current = false;
      clearSettlementTimer();
      setIsSettling(false);
      setSettlementError(null);
      setDeferredRecoveryRequestId(null);
      setLastCoinsEarned(0);
      setRunReward(null);
      playSfx("place");
      // 記住這次的隊伍，下次進關直接帶入，不用每場重挑。
      if (!autoMode) writeSquadCache(uid, squadIds);
      // 新的一場從頭開始;舊的存檔點(如果有)不再有效。
      writeBattleSnapshot(uid, null);
      setScreen({ kind: "battle", levelId, squadIds, elite, runId: 0 });
    },
    [uid, save.levelStars, clearSettlementTimer, autoMode],
  );

  // runId 換掉會讓 BattleScreen 整個重建，戰鬥狀態自然歸零。
  const retry = useCallback(() => {
    if (settlementPendingRef.current) return;
    settlementIdRef.current += 1;
    clearSettlementTimer();
    setLastCoinsEarned(0);
    setRunReward(null);
    setSettlementError(null);
    setDeferredRecoveryRequestId(null);
    // 重來是全新的一場:存檔點清掉,也不再帶著舊快照。
    writeBattleSnapshot(uid, null);
    setScreen((current) =>
      current.kind === "battle"
        ? { ...current, runId: current.runId + 1, resume: undefined }
        : current,
    );
  }, [clearSettlementTimer, uid]);

  const level =
    screen.kind === "battle" || screen.kind === "squad"
      ? LEVELS.find((candidate) => candidate.id === screen.levelId)
      : undefined;

  // 找不到關卡（例如舊存檔指到已移除的圖）就退回路線頁，不要卡在空畫面。
  if (screen.kind === "title" || !level || !isLevelUnlocked(level.id, save.levelStars)) {
    return (
      <TitleScreen
        levelStars={save.levelStars}
        bestWave={save.bestWave}
        availableCharacters={roster.available}
        syncStatus={status}
        isSignedIn={isSignedIn}
        audio={audio}
        guestCoinsPending={isSignedIn ? 0 : pendingGuestCoins(save)}
        guestCredit={guestCredit?.coins ?? 0}
        onDismissGuestCredit={dismissGuestCredit}
        tutorialDone={tutorial.done}
        onReplayTutorial={tutorial.reset}
        onStart={openSquadSelect}
        onExit={onExit}
      />
    );
  }

  if (screen.kind === "squad") {
    return (
      <SquadSelect
        level={level}
        autoMode={autoMode}
        onAutoModeChange={(enabled) => {
          setAutoMode(enabled);
          writeAutoMode(uid, enabled);
        }}
        levelName={<T k={levelNameKey(level.id)} />}
        availableCharacters={roster.available}
        // 上次的隊伍過一遍 sanitize：換帳號或收藏變動後，沒擁有的角色要拿掉。
        initialSquadIds={sanitizeSquad(readSquadCache(uid), roster.available)}
        onChallenge={level.id === SHOP_CHALLENGE.id
          ? (ids) => startBattle(level.id, ids, true)
          : undefined}
        onStart={(squadIds) =>
          startBattle(screen.levelId, squadIds)
        }
        onBack={backToTitle}
      />
    );
  }

  // 只有被選進隊伍的角色能上場。萬一過濾完是空的（快取被改、收藏縮水），
  // 退回整個 roster——遊戲不可以變成無塔可放。
  // 保留選隊畫面的順序，讓試打順序、建塔面板和 1–5 熱鍵一致。
  const squadCharacters = screen.squadIds.flatMap((id) =>
    roster.available.filter((character) => character.id === id),
  );
  const battleCharacters =
    squadCharacters.length > 0 ? squadCharacters : roster.available;
  const recoveredSettlement =
    deferredRecoveryRequestId !== null
    && lastRecovery
    && lastRecovery.requestIds.includes(deferredRecoveryRequestId)
      ? lastRecovery
      : null;
  const displayedCoinsEarned = recoveredSettlement?.coinsEarned
    ?? lastCoinsEarned;
  const displayedSettlementErrorKey: MessageKey | null = recoveredSettlement
    ? recoveredSettlement.coinsEarned > 0
      ? "defenders.settle.recovered"
      : "defenders.settle.recoveredClaimed"
    : settlementError;
  const displayedSettlementError = displayedSettlementErrorKey ? (
    <T k={displayedSettlementErrorKey} />
  ) : null;

  return (
    <div
      className="h-screen w-full overflow-hidden"
      style={{
        background:
          "radial-gradient(circle at 18% 18%, rgba(255,200,224,0.5), transparent 42%), radial-gradient(circle at 82% 12%, rgba(198,222,255,0.45), transparent 38%), #fff7fb",
      }}
    >
      <BattleScreen
        key={`${screen.levelId}-${screen.runId}`}
        level={screen.elite ? SHOP_CHALLENGE : level}
        availableCharacters={battleCharacters}
        audio={audio}
        coinsEarned={displayedCoinsEarned}
        isSettling={isSettling}
        settlementError={displayedSettlementError}
        reward={runReward ?? undefined}
        showTutorial={!screen.elite && level.id === LEVELS[0].id && !tutorial.done}
        onTutorialDone={tutorial.markDone}
        resumeFrom={screen.resume ?? null}
        onCheckpoint={(snapshot) => writeBattleSnapshot(uid, snapshot)}
        onExit={backToTitle}
        onRetry={retry}
        onFinished={(outcome) => {
          if (screen.elite) return; // 練習不寫入故事星數、獎勵與雲端進度。
          if (settlementPendingRef.current) return;
          const settlementId = settlementIdRef.current + 1;
          settlementIdRef.current = settlementId;
          settlementPendingRef.current = true;
          setIsSettling(true);
          setSettlementError(null);
          setDeferredRecoveryRequestId(null);
          setLastCoinsEarned(0);
          setRunReward(
            describeRunReward({ progress: save, level, outcome, isSignedIn }),
          );

          // 雲端寫入沒有上限，連線卡住時這個 promise 可能永遠不回來。時間到就
          // 放開畫面：recordResult 在送雲端之前已經把星數寫進本機，所以進度
          // 不會掉；代幣交給之後的同步。這裡**不重送**結算——同一筆結果只交給
          // recordResult 一次，領獎紀錄與代幣又在同一筆 transaction 裡，所以
          // 晚到的寫入最多入帳一次，不會重複發幣。
          clearSettlementTimer();
          settlementTimerRef.current = setTimeout(() => {
            settlementTimerRef.current = null;
            if (settlementIdRef.current !== settlementId) return;
            settlementPendingRef.current = false;
            setIsSettling(false);
            setSettlementError("defenders.settle.deferred");
          }, SETTLEMENT_TIMEOUT_MS);

          void recordResult(level.id, outcome)
            .then(({ coinsEarned, deferred, recoveryRequestId }) => {
              if (settlementIdRef.current !== settlementId) return;
              // 逾時之後才回來、而玩家還停在結算視窗：照實補上結果，
              // 並收掉逾時那句「稍後同步」。
              setLastCoinsEarned(coinsEarned);
              setSettlementError(deferred ? "defenders.settle.deferred" : null);
              setDeferredRecoveryRequestId(
                deferred ? (recoveryRequestId ?? null) : null,
              );
            })
            .catch(() => {
              if (settlementIdRef.current !== settlementId) return;
              setSettlementError("defenders.settle.failed");
            })
            .finally(() => {
              if (settlementIdRef.current !== settlementId) return;
              clearSettlementTimer();
              settlementPendingRef.current = false;
              setIsSettling(false);
            });
        }}
      />
    </div>
  );
}
