import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CircleDollarSign,
  Cloud,
  Gamepad2,
  Info,
  LogIn,
  RefreshCw,
  RotateCw,
  Sparkles,
  Ticket,
  WifiOff,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { ConfirmModal } from "../../common/ConfirmModal";
import { useAuth } from "../../../hooks/useAuth";
import { useLanguage } from "../../../hooks/useLanguage";
import { msg, type MessageKey } from "../../../i18n/translate";
import { T } from "../../common/T";
import { HintText } from "../../common/HintText";
import { useGachaMissRate } from "../../../hooks/useGachaMissRate";
import { useShowAllGachaEntries } from "../../../hooks/useShowAllGachaEntries";
import { playSound } from "../../../services/gameService";
import { logger } from "../../../utils/logger";
import { getGameTabTargetName } from "../../../utils/gameTabs";
import { GACHA_CHARACTERS } from "./gachaData";
import {
  EMPTY_GACHA_SAVE,
  GACHA_DRAW_COST,
  applyGachaAttempt,
  canTransitionGachaPhase,
  pickGachaPull,
  transitionGachaPhase,
} from "./gachaLogic";
import {
  acknowledgeGachaPendingReveal,
  compareGachaSaveVersions,
  getGachaCacheKey,
  isGachaInsufficientCoinsError,
  isGachaPendingRevealConflictError,
  isGachaResetConflictError,
  loadGachaMachineState,
  loadPlayerCoins,
  parseGachaMachineCacheState,
  readGachaMachineCacheState,
  recordGachaAttempt,
  resetGachaCollection,
} from "./gachaStorage";
import {
  beginGachaRevealGuard,
  clearGachaRevealGuards,
  endGachaRevealGuard,
  GACHA_REVEAL_GUARD_HEARTBEAT_MS,
  getGachaRevealGuardKeyPrefix,
  getGachaSaveBeforeGuards,
  isGachaSaveGuarded,
  listActiveGachaRevealGuards,
  renewGachaRevealGuard,
  type GachaRevealGuard,
} from "./gachaRevealGuard";
import {
  beginGachaPendingReveal,
  clearGachaPendingReveal,
  commitGachaPendingReveal,
  GACHA_PENDING_REVEAL_COMMITTED_EVENT,
  readGachaPendingReveal,
  renewGachaPendingReveal,
  type GachaPendingReveal,
} from "./gachaPendingReveal";
import type {
  AppliedGachaAttempt,
  GachaCloudPendingReveal,
  GachaDrawResult,
  GachaMachineState,
  GachaPhase,
  GachaSaveV1,
  GachaView,
} from "./gachaTypes";
import { GachaCollection } from "./GachaCollection";
import { GachaRevealDialog } from "./GachaRevealDialog";

interface GachaMachineProps {
  onExit: () => void;
}

type GachaAuthState = ReturnType<typeof useAuth>;

interface GachaMachineSessionProps extends GachaMachineProps {
  auth: GachaAuthState;
}

type SyncStatus =
  | "loading"
  | "cache"
  | "cloud"
  | "offline"
  | "offlineEmpty"
  | "error";

const CAPSULE_STYLES = [
  "bg-gradient-to-br from-pink-200 to-rose-400",
  "bg-gradient-to-br from-sky-200 to-cyan-400",
  "bg-gradient-to-br from-amber-200 to-yellow-400",
  "bg-gradient-to-br from-violet-200 to-purple-400",
  "bg-gradient-to-br from-emerald-200 to-green-400",
  "bg-gradient-to-br from-fuchsia-200 to-pink-400",
  "bg-gradient-to-br from-blue-200 to-indigo-400",
  "bg-gradient-to-br from-orange-200 to-amber-400",
] as const;

const DISPENSED_CAPSULE_STYLES = [
  "bg-gradient-to-b from-pink-100 from-50% to-rose-400 to-50%",
  "bg-gradient-to-b from-sky-100 from-50% to-blue-400 to-50%",
  "bg-gradient-to-b from-amber-100 from-50% to-orange-400 to-50%",
  "bg-gradient-to-b from-violet-100 from-50% to-purple-400 to-50%",
  "bg-gradient-to-b from-emerald-100 from-50% to-teal-400 to-50%",
  "bg-gradient-to-b from-fuchsia-100 from-50% to-pink-400 to-50%",
  "bg-gradient-to-b from-cyan-100 from-50% to-indigo-400 to-50%",
  "bg-gradient-to-b from-lime-100 from-50% to-green-400 to-50%",
] as const;

const CAPSULE_POSITIONS = [
  "left-[8%] bottom-[8%] -rotate-12",
  "left-[27%] bottom-[3%] rotate-6",
  "left-[47%] bottom-[9%] -rotate-3",
  "right-[7%] bottom-[5%] rotate-12",
  "left-[15%] bottom-[29%] rotate-12",
  "left-[39%] bottom-[27%] -rotate-6",
  "right-[15%] bottom-[27%] rotate-3",
  "left-[36%] bottom-[48%] rotate-6",
] as const;

const GACHA_STEPS = [
  {
    number: "1",
    title: "gacha.insertCoins",
    description: "gacha.step.insert.desc",
  },
  {
    number: "3",
    title: "gacha.step.open.title",
    description: "gacha.step.open.desc",
  },
] as const satisfies ReadonlyArray<{
  number: string;
  title: MessageKey;
  description: MessageKey;
}>;

const REVEAL_GUARD_RENEWAL_ERROR: MessageKey = "gacha.error.guardRenewal";
const PENDING_REVEAL_RENEWAL_ERROR: MessageKey = "gacha.error.pendingRenewal";

function isKeyboardShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      "button, a, input, textarea, select, summary, dialog, [role='button'], [role='link'], [role='textbox'], [contenteditable]",
    ),
  );
}

function getStatusMessage(
  phase: GachaPhase,
  canDraw: boolean,
  isOffline: boolean,
  hasOfflineCache: boolean,
  syncFailed: boolean,
  hasExternalPendingReveal: boolean,
  coinBalance: number | null,
  coinLoadFailed: boolean,
): MessageKey {
  if (isOffline) {
    return hasOfflineCache
      ? "gacha.status.offlineWithCache"
      : "gacha.status.offlineNoCache";
  }
  if (phase === "idle" && syncFailed) {
    return "gacha.status.syncFailed";
  }
  if (phase === "idle" && hasExternalPendingReveal) {
    return "gacha.status.externalPending";
  }
  if (!canDraw && phase === "idle") return "gacha.status.checking";
  if (phase === "idle" && coinLoadFailed) {
    return "gacha.status.coinSyncFailed";
  }
  if (phase === "idle" && coinBalance === null) {
    return "gacha.status.coinSyncing";
  }
  if (
    phase === "idle" &&
    coinBalance !== null &&
    coinBalance < GACHA_DRAW_COST
  ) {
    return "gacha.status.notEnough";
  }

  switch (phase) {
    case "idle":
      return "gacha.status.idle";
    case "coinInserted":
      return "gacha.status.coinInserted";
    case "turning":
      return "gacha.status.turning";
    case "capsuleReady":
      return "gacha.status.capsuleReady";
    case "revealed":
      return "gacha.status.revealed";
  }
}

/**
 * A result recomputed against another tab's guarded baseline must still show
 * the refund the pull transaction actually paid, not a locally derived one.
 */
function withCommittedRefund(
  attempt: AppliedGachaAttempt,
  committedResult: GachaDrawResult,
): AppliedGachaAttempt {
  if (attempt.result.kind !== "character") return attempt;
  const { kind, characterId, isNew, ownedCount, totalDraws } = attempt.result;
  const refundedCoins =
    committedResult.kind === "character"
      ? committedResult.refundedCoins
      : undefined;
  return {
    ...attempt,
    result: {
      kind,
      characterId,
      isNew,
      ownedCount,
      totalDraws,
      ...(refundedCoins ? { refundedCoins } : {}),
    },
  };
}

export default function GachaMachine(props: GachaMachineProps) {
  const auth = useAuth();
  return (
    <GachaMachineSession
      key={auth.user?.uid ?? "signed-out"}
      {...props}
      auth={auth}
    />
  );
}

function GachaMachineSession({ onExit, auth }: GachaMachineSessionProps) {
  const reduceMotion = useReducedMotion();
  const { gachaMissRatePercent: missRatePercent } = useGachaMissRate();
  const { showAllGachaEntries } = useShowAllGachaEntries();
  const { user, loading: authLoading, authError, signInWithGoogle } = auth;
  const { t, tZh, showHints } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const view: GachaView =
    searchParams.get("view") === "collection" ? "collection" : "machine";

  const [save, setSave] = useState<GachaSaveV1>(EMPTY_GACHA_SAVE);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("loading");
  const [syncError, setSyncError] = useState<MessageKey | null>(null);
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  const [actionNotice, setActionNotice] = useState<MessageKey | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [phase, setPhase] = useState<GachaPhase>("idle");
  const [drawResult, setDrawResult] = useState<GachaDrawResult | null>(null);
  const [hasPendingCapsule, setHasPendingCapsule] = useState(false);
  const [cloudPendingReveal, setCloudPendingRevealState] =
    useState<GachaCloudPendingReveal | null>(null);
  const [hasExternalPendingReveal, setHasExternalPendingReveal] =
    useState(false);
  const [dispensedCapsuleStyleIndex, setDispensedCapsuleStyleIndex] = useState(0);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isResettingCollection, setIsResettingCollection] = useState(false);
  const [resetError, setResetError] = useState<MessageKey | null>(null);
  // 代幣餘額（null = 尚未載入/載入失敗）；由單字大冒險的雲端進度提供
  const [coinBalance, setCoinBalance] = useState<number | null>(null);
  const [coinLoadError, setCoinLoadError] = useState<MessageKey | null>(null);
  const phaseRef = useRef<GachaPhase>("idle");
  const saveRef = useRef<GachaSaveV1>(EMPTY_GACHA_SAVE);
  const pendingAttemptRef = useRef<AppliedGachaAttempt | null>(null);
  const pendingRevealRecordRef = useRef<GachaPendingReveal | null>(null);
  const cloudPendingRevealRef = useRef<GachaCloudPendingReveal | null>(null);
  const revealAcksInFlightRef = useRef(new Set<string>());
  const bufferedSaveRef = useRef<GachaSaveV1 | null>(null);
  const ownRevealGuardRef = useRef<GachaRevealGuard | null>(null);
  const ownRevealGuardHeartbeatTimerRef = useRef<number | null>(null);
  const activeRevealGuardsRef = useRef<GachaRevealGuard[]>([]);
  const revealGuardExpiryTimerRef = useRef<number | null>(null);
  const applyBufferedSaveRef = useRef<() => void>(() => undefined);
  const resetSubmissionStartedRef = useRef(false);
  const drawInFlightRef = useRef(false);
  const drawAttemptTokenRef = useRef(0);
  const loadSequenceRef = useRef(0);
  const coinLoadSequenceRef = useRef(0);
  const loadedUidRef = useRef<string | undefined>(undefined);
  const activeUidRef = useRef(user?.uid);
  const coinButtonRef = useRef<HTMLButtonElement>(null);
  const turnButtonRef = useRef<HTMLButtonElement>(null);
  const capsuleButtonRef = useRef<HTMLButtonElement>(null);
  const collectionTabRef = useRef<HTMLButtonElement>(null);
  const keyboardActionRef = useRef<() => boolean>(() => false);
  activeUidRef.current = user?.uid;

  const setVisibleSave = useCallback((nextSave: GachaSaveV1) => {
    saveRef.current = nextSave;
    setSave(nextSave);
  }, []);

  const setVisibleSaveIfNewer = useCallback((incoming: GachaSaveV1) => {
    if (compareGachaSaveVersions(saveRef.current, incoming) > 0) return;
    saveRef.current = incoming;
    setSave(incoming);
  }, []);

  const setCloudPendingReveal = useCallback(
    (pendingReveal: GachaCloudPendingReveal | null) => {
      cloudPendingRevealRef.current = pendingReveal;
      setCloudPendingRevealState(pendingReveal);
    },
    [],
  );

  const clearPendingAttempt = useCallback((preserveBufferedSave = false) => {
    pendingAttemptRef.current = null;
    const pendingRecord = pendingRevealRecordRef.current;
    if (pendingRecord) {
      clearGachaPendingReveal(pendingRecord.uid, pendingRecord.guardToken);
      pendingRevealRecordRef.current = null;
    }
    if (!preserveBufferedSave) bufferedSaveRef.current = null;
    setHasPendingCapsule(false);
  }, []);

  const refreshRevealGuards = useCallback((uid: string) => {
    const refresh = () => {
      if (activeUidRef.current !== uid) return;
      if (revealGuardExpiryTimerRef.current !== null) {
        window.clearTimeout(revealGuardExpiryTimerRef.current);
        revealGuardExpiryTimerRef.current = null;
      }

      const guards = listActiveGachaRevealGuards(uid);
      activeRevealGuardsRef.current = guards;
      setHasExternalPendingReveal(
        guards.some((guard) => guard.token !== ownRevealGuardRef.current?.token),
      );
      const nextExpiry = guards.reduce(
        (earliest, guard) => Math.min(earliest, guard.expiresAt),
        Number.POSITIVE_INFINITY,
      );
      if (!Number.isFinite(nextExpiry)) return;

      revealGuardExpiryTimerRef.current = window.setTimeout(() => {
        refresh();
        applyBufferedSaveRef.current();
      }, Math.max(0, nextExpiry - Date.now() + 1));
    };

    refresh();
  }, []);

  const stopOwnRevealGuardHeartbeat = useCallback(() => {
    if (ownRevealGuardHeartbeatTimerRef.current === null) return;
    window.clearInterval(ownRevealGuardHeartbeatTimerRef.current);
    ownRevealGuardHeartbeatTimerRef.current = null;
  }, []);

  const startOwnRevealGuardHeartbeat = useCallback(() => {
    stopOwnRevealGuardHeartbeat();
    ownRevealGuardHeartbeatTimerRef.current = window.setInterval(() => {
      const current = ownRevealGuardRef.current;
      if (!current) {
        stopOwnRevealGuardHeartbeat();
        return;
      }
      const renewed = renewGachaRevealGuard(current);
      if (!renewed) {
        setActionError(REVEAL_GUARD_RENEWAL_ERROR);
        return;
      }
      ownRevealGuardRef.current = renewed;
      const pendingRecord = pendingRevealRecordRef.current;
      let pendingRecordRenewed = true;
      if (pendingRecord) {
        const renewedPending = renewGachaPendingReveal(pendingRecord, renewed);
        if (renewedPending) {
          pendingRevealRecordRef.current = renewedPending;
        } else {
          pendingRecordRenewed = false;
          setActionError(PENDING_REVEAL_RENEWAL_ERROR);
        }
      }
      setActionError((error) =>
        error === REVEAL_GUARD_RENEWAL_ERROR ||
        (pendingRecordRenewed && error === PENDING_REVEAL_RENEWAL_ERROR)
          ? null
          : error,
      );
      refreshRevealGuards(renewed.uid);
    }, GACHA_REVEAL_GUARD_HEARTBEAT_MS);
  }, [refreshRevealGuards, stopOwnRevealGuardHeartbeat]);

  const clearOwnRevealGuard = useCallback(() => {
    stopOwnRevealGuardHeartbeat();
    const guard = ownRevealGuardRef.current;
    const pendingRecord = pendingRevealRecordRef.current;
    if (pendingRecord) {
      clearGachaPendingReveal(pendingRecord.uid, pendingRecord.guardToken);
      pendingRevealRecordRef.current = null;
    }
    endGachaRevealGuard(guard);
    ownRevealGuardRef.current = null;
    setActionError((error) =>
      error === REVEAL_GUARD_RENEWAL_ERROR ||
      error === PENDING_REVEAL_RENEWAL_ERROR
        ? null
        : error,
    );
    const uid = activeUidRef.current;
    if (uid) refreshRevealGuards(uid);
  }, [refreshRevealGuards, stopOwnRevealGuardHeartbeat]);

  const reconcileAuthoritativeRevealArtifacts = useCallback(
    (uid: string, pendingAttemptId: string | null): boolean => {
      if (activeUidRef.current !== uid) return false;

      const ownAttemptId = ownRevealGuardRef.current?.token ?? null;
      if (
        drawInFlightRef.current &&
        ownAttemptId !== null &&
        ownAttemptId !== pendingAttemptId
      ) {
        // A transaction that was already submitted may still commit after this
        // read. Keep its guard until the transaction resolves or conflicts.
        return false;
      }

      for (const guard of listActiveGachaRevealGuards(uid)) {
        if (guard.token !== pendingAttemptId) endGachaRevealGuard(guard);
      }
      const storedPending = readGachaPendingReveal(uid);
      if (storedPending?.guardToken !== pendingAttemptId) {
        clearGachaPendingReveal(uid, storedPending?.guardToken);
      }
      if (
        pendingRevealRecordRef.current?.guardToken !== pendingAttemptId
      ) {
        pendingRevealRecordRef.current = null;
      }
      if (ownAttemptId !== pendingAttemptId) {
        stopOwnRevealGuardHeartbeat();
        ownRevealGuardRef.current = null;
      }
      refreshRevealGuards(uid);
      return true;
    },
    [refreshRevealGuards, stopOwnRevealGuardHeartbeat],
  );

  const restoreOwnPendingReveal = useCallback(
    (uid: string): boolean => {
      const pendingRecord = readGachaPendingReveal(uid);
      if (!pendingRecord) return false;
      const guard = activeRevealGuardsRef.current.find(
        (candidate) => candidate.token === pendingRecord.guardToken,
      );
      if (
        !guard ||
        guard.baselineSave.resetVersion !==
          pendingRecord.baselineSave.resetVersion ||
        guard.baselineSave.totalDraws !== pendingRecord.baselineSave.totalDraws ||
        saveRef.current.resetVersion > pendingRecord.baselineSave.resetVersion
      ) {
        clearGachaPendingReveal(uid, pendingRecord.guardToken);
        if (guard) endGachaRevealGuard(guard);
        refreshRevealGuards(uid);
        return false;
      }

      // A submitting marker deliberately remains a cross-tab guard only. The
      // native beforeunload protection prevents routine navigation mid-write;
      // after an actual crash, the existing lease TTL safely releases it.
      if (
        pendingRecord.status !== "committed" ||
        !pendingRecord.committedAttempt
      ) {
        return false;
      }

      // This effect also re-runs on a connectivity flip. A capsule the player
      // already opened must stay open instead of snapping back to the tray.
      if (
        phaseRef.current === "revealed" &&
        (pendingRevealRecordRef.current?.guardToken ===
          pendingRecord.guardToken ||
          ownRevealGuardRef.current?.token === pendingRecord.guardToken)
      ) {
        return true;
      }

      ownRevealGuardRef.current = guard;
      pendingRevealRecordRef.current = pendingRecord;
      pendingAttemptRef.current = pendingRecord.committedAttempt;
      drawInFlightRef.current = false;
      setHasPendingCapsule(true);
      setDrawResult(null);
      phaseRef.current = "capsuleReady";
      setPhase("capsuleReady");
      setActionNotice("gacha.notice.recovered");
      startOwnRevealGuardHeartbeat();
      refreshRevealGuards(uid);
      return true;
    },
    [refreshRevealGuards, startOwnRevealGuardHeartbeat],
  );

  const refreshCoinBalance = useCallback((uid: string) => {
    const sequence = ++coinLoadSequenceRef.current;
    setCoinLoadError(null);
    void loadPlayerCoins(uid)
      .then((coins) => {
        if (coinLoadSequenceRef.current !== sequence) return;
        if (activeUidRef.current !== uid) return;
        setCoinBalance(coins);
        setCoinLoadError(null);
        if (coins >= GACHA_DRAW_COST) {
          setActionError((current) =>
            current === "gacha.error.insufficient" ? null : current,
          );
        }
      })
      .catch((error: unknown) => {
        if (coinLoadSequenceRef.current !== sequence) return;
        logger.error("Failed to load coin balance", error);
        setCoinBalance(null);
        setCoinLoadError("gacha.error.coinLoad");
      });
  }, []);

  const restoreCloudPendingReveal = useCallback(
    (uid: string, pendingReveal: GachaCloudPendingReveal): void => {
      if (
        uid.length === 0 ||
        activeUidRef.current !== uid ||
        compareGachaSaveVersions(
          saveRef.current,
          pendingReveal.committedAttempt.save,
        ) > 0 ||
        pendingReveal.resetVersion !== pendingReveal.baselineSave.resetVersion ||
        pendingReveal.committedAttempt.save.resetVersion !==
          pendingReveal.resetVersion
      ) {
        return;
      }

      const preserveRevealedUi =
        phaseRef.current === "revealed" &&
        cloudPendingRevealRef.current?.attemptId === pendingReveal.attemptId;

      if (
        ownRevealGuardRef.current &&
        ownRevealGuardRef.current.token !== pendingReveal.attemptId
      ) {
        clearOwnRevealGuard();
      }
      let guard = activeRevealGuardsRef.current.find(
        (candidate) => candidate.token === pendingReveal.attemptId,
      );
      guard ??= beginGachaRevealGuard(
        uid,
        pendingReveal.baselineSave,
        undefined,
        Date.now(),
        pendingReveal.attemptId,
      ) ?? undefined;
      ownRevealGuardRef.current = guard ?? null;

      if (guard) {
        const outcome =
          pendingReveal.committedAttempt.result.kind === "miss"
            ? ({ kind: "miss" } as const)
            : ({
                kind: "character",
                characterId:
                  pendingReveal.committedAttempt.result.characterId,
              } as const);
        let localPending = readGachaPendingReveal(uid);
        if (localPending?.guardToken !== pendingReveal.attemptId) {
          localPending = beginGachaPendingReveal(uid, guard, outcome);
        }
        if (localPending?.status === "submitting") {
          localPending = commitGachaPendingReveal(
            localPending,
            pendingReveal.committedAttempt,
          );
        }
        pendingRevealRecordRef.current = localPending;
        startOwnRevealGuardHeartbeat();
      }

      const isNewReceipt =
        cloudPendingRevealRef.current?.attemptId !== pendingReveal.attemptId;
      setCloudPendingReveal(pendingReveal);
      if (isNewReceipt) {
        // Another tab may have committed after our last focus refresh. Do not
        // enable another draw until a fresh read confirms the current balance.
        setCoinBalance(null);
        refreshCoinBalance(uid);
      }
      pendingAttemptRef.current = pendingReveal.committedAttempt;
      bufferedSaveRef.current = pendingReveal.committedAttempt.save;
      // A recovered receipt records a historical balance; the independent
      // coin refresh owns the current balance, even while this capsule waits.
      drawInFlightRef.current = false;
      if (preserveRevealedUi) {
        refreshRevealGuards(uid);
        return;
      }
      setVisibleSave(pendingReveal.baselineSave);
      setHasPendingCapsule(true);
      setDrawResult(null);
      phaseRef.current = "capsuleReady";
      setPhase("capsuleReady");
      setActionNotice("gacha.notice.recovered");
      refreshRevealGuards(uid);
    },
    [
      clearOwnRevealGuard,
      refreshCoinBalance,
      refreshRevealGuards,
      setCloudPendingReveal,
      setVisibleSave,
      startOwnRevealGuardHeartbeat,
    ],
  );

  const applyBufferedSave = useCallback(() => {
    const buffered = bufferedSaveRef.current;
    if (!buffered || drawInFlightRef.current || pendingAttemptRef.current) return;

    const uid = activeUidRef.current;
    if (uid) refreshRevealGuards(uid);
    if (isGachaSaveGuarded(buffered, activeRevealGuardsRef.current)) return;

    bufferedSaveRef.current = null;
    setVisibleSaveIfNewer(buffered);
  }, [refreshRevealGuards, setVisibleSaveIfNewer]);
  applyBufferedSaveRef.current = applyBufferedSave;

  const applyIncomingSave = useCallback(
    (incoming: GachaSaveV1) => {
      const current = saveRef.current;
      if (incoming.resetVersion < current.resetVersion) return;

      const pending = pendingAttemptRef.current;
      const protectsActiveDraw =
        drawInFlightRef.current &&
        incoming.resetVersion === current.resetVersion;
      const uid = activeUidRef.current;
      if (uid) refreshRevealGuards(uid);
      const protectsUnrevealedCrossTabDraw =
        incoming.resetVersion === current.resetVersion &&
        isGachaSaveGuarded(incoming, activeRevealGuardsRef.current);
      if (
        protectsActiveDraw ||
        protectsUnrevealedCrossTabDraw ||
        (pending && incoming.resetVersion <= pending.save.resetVersion)
      ) {
        const buffered = bufferedSaveRef.current;
        if (
          !buffered ||
          compareGachaSaveVersions(buffered, incoming) <= 0
        ) {
          bufferedSaveRef.current = incoming;
        }
        return;
      }

      if (incoming.resetVersion > current.resetVersion) {
        const canceledInFlightDraw = drawInFlightRef.current;
        if (uid) {
          clearGachaRevealGuards(uid);
          stopOwnRevealGuardHeartbeat();
          ownRevealGuardRef.current = null;
          refreshRevealGuards(uid);
        }
        drawAttemptTokenRef.current += 1;
        drawInFlightRef.current = false;
        clearPendingAttempt();
        setDrawResult(null);
        phaseRef.current = "idle";
        setPhase("idle");
        setActionError(null);
        setActionNotice(
          canceledInFlightDraw
            ? "gacha.notice.resetElsewhereInFlight"
            : "gacha.notice.resetElsewhere",
        );
      }

      setVisibleSaveIfNewer(incoming);
    },
    [
      clearPendingAttempt,
      refreshRevealGuards,
      setVisibleSaveIfNewer,
      stopOwnRevealGuardHeartbeat,
    ],
  );

  const applyIncomingMachineState = useCallback(
    (incoming: GachaMachineState) => {
      const uid = activeUidRef.current;
      if (!uid) return;

      if (incoming.pendingReveal) {
        if (
          !reconcileAuthoritativeRevealArtifacts(
            uid,
            incoming.pendingReveal.attemptId,
          )
        ) {
          applyIncomingSave(incoming.pendingReveal.baselineSave);
          return;
        }
        restoreCloudPendingReveal(uid, incoming.pendingReveal);
        return;
      }

      if (!reconcileAuthoritativeRevealArtifacts(uid, null)) {
        applyIncomingSave(incoming.save);
        return;
      }

      const previousPending = cloudPendingRevealRef.current;
      if (previousPending) {
        clearPendingAttempt();
        setCloudPendingReveal(null);
        clearOwnRevealGuard();
        if (phaseRef.current === "capsuleReady") {
          phaseRef.current = "idle";
          setPhase("idle");
          setActionNotice("gacha.notice.revealedElsewhere");
        }
      }
      bufferedSaveRef.current = null;
      applyIncomingSave(incoming.save);
    },
    [
      applyIncomingSave,
      clearOwnRevealGuard,
      clearPendingAttempt,
      reconcileAuthoritativeRevealArtifacts,
      restoreCloudPendingReveal,
      setCloudPendingReveal,
    ],
  );

  const applyPendingSave = useCallback(
    (preservePendingReveal = false): AppliedGachaAttempt | null => {
      const pending = pendingAttemptRef.current;
      if (!pending) return null;

      const uid = activeUidRef.current;
      if (uid) refreshRevealGuards(uid);
      const externalGuards = activeRevealGuardsRef.current.filter(
        (guard) => guard.token !== ownRevealGuardRef.current?.token,
      );
      const buffered = bufferedSaveRef.current;
      let newestCommitted = pending.save;
      if (
        buffered &&
        compareGachaSaveVersions(newestCommitted, buffered) <= 0
      ) {
        newestCommitted = buffered;
      }

      const guardedBaseline = getGachaSaveBeforeGuards(
        pending.save,
        externalGuards,
      );
      const ownVisibleAttempt = guardedBaseline
        ? withCommittedRefund(
            applyGachaAttempt(
              guardedBaseline,
              pending.result.kind === "miss"
                ? { kind: "miss" }
                : {
                    kind: "character",
                    characterId: pending.result.characterId,
                  },
            ),
            pending.result,
          )
        : pending;
      const retainCommittedSave = isGachaSaveGuarded(
        newestCommitted,
        externalGuards,
      );
      setVisibleSaveIfNewer(
        retainCommittedSave ? ownVisibleAttempt.save : newestCommitted,
      );
      bufferedSaveRef.current = retainCommittedSave ? newestCommitted : null;
      if (!preservePendingReveal) {
        clearPendingAttempt(retainCommittedSave);
      }
      return ownVisibleAttempt;
    },
    [clearPendingAttempt, refreshRevealGuards, setVisibleSaveIfNewer],
  );

  const moveToPhase = (next: GachaPhase): boolean => {
    const current = phaseRef.current;
    if (!canTransitionGachaPhase(current, next)) return false;
    const transitioned = transitionGachaPhase(current, next);
    phaseRef.current = transitioned;
    setPhase(transitioned);
    return true;
  };

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (
        phaseRef.current !== "turning" ||
        !drawInFlightRef.current
      ) {
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  useEffect(
    () => () => {
      const guard = ownRevealGuardRef.current;
      const hasRecoverableReveal =
        drawInFlightRef.current ||
        cloudPendingRevealRef.current?.attemptId === guard?.token ||
        pendingRevealRecordRef.current?.guardToken === guard?.token;
      if (!hasRecoverableReveal) endGachaRevealGuard(guard);
      ownRevealGuardRef.current = null;
      if (ownRevealGuardHeartbeatTimerRef.current !== null) {
        window.clearInterval(ownRevealGuardHeartbeatTimerRef.current);
        ownRevealGuardHeartbeatTimerRef.current = null;
      }
      if (revealGuardExpiryTimerRef.current !== null) {
        window.clearTimeout(revealGuardExpiryTimerRef.current);
        revealGuardExpiryTimerRef.current = null;
      }
      activeUidRef.current = undefined;
      drawAttemptTokenRef.current += 1;
      loadSequenceRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (!user?.uid) {
      clearOwnRevealGuard();
      loadSequenceRef.current += 1;
      loadedUidRef.current = undefined;
      setVisibleSave(EMPTY_GACHA_SAVE);
      setSyncStatus("loading");
      setSyncError(null);
      setActionError(null);
      setActionNotice(null);
      drawAttemptTokenRef.current += 1;
      drawInFlightRef.current = false;
      phaseRef.current = "idle";
      setPhase("idle");
      setDrawResult(null);
      clearPendingAttempt();
      setCloudPendingReveal(null);
      setIsResetConfirmOpen(false);
      setIsResettingCollection(false);
      setResetError(null);
      resetSubmissionStartedRef.current = false;
      return;
    }

    const uidChanged = loadedUidRef.current !== user.uid;
    if (uidChanged) {
      clearOwnRevealGuard();
      loadedUidRef.current = user.uid;
      drawAttemptTokenRef.current += 1;
      drawInFlightRef.current = false;
      phaseRef.current = "idle";
      setPhase("idle");
      setDrawResult(null);
      clearPendingAttempt();
      setCloudPendingReveal(null);
      setActionError(null);
      setActionNotice(null);
      setIsResetConfirmOpen(false);
      setIsResettingCollection(false);
      setResetError(null);
      resetSubmissionStartedRef.current = false;
    }

    const sequence = ++loadSequenceRef.current;
    const cachedState = readGachaMachineCacheState(user.uid);
    const cached = cachedState?.save ?? null;
    refreshRevealGuards(user.uid);
    if (uidChanged) {
      if (cached && isGachaSaveGuarded(cached, activeRevealGuardsRef.current)) {
        bufferedSaveRef.current = cached;
        setVisibleSave(
          getGachaSaveBeforeGuards(cached, activeRevealGuardsRef.current) ??
            EMPTY_GACHA_SAVE,
        );
      } else {
        setVisibleSave(cached ?? EMPTY_GACHA_SAVE);
      }
    } else if (cached) {
      applyIncomingSave(cached);
    }
    restoreOwnPendingReveal(user.uid);
    if (cachedState?.pendingReveal) {
      applyIncomingMachineState(cachedState);
    }
    setSyncError(null);

    if (!isOnline) {
      setSyncStatus(cached ? "offline" : "offlineEmpty");
      return;
    }

    setSyncStatus(cached ? "cache" : "loading");
    void loadGachaMachineState(user.uid)
      .then((cloudState) => {
        if (loadSequenceRef.current !== sequence) return;
        applyIncomingMachineState(cloudState);
        setSyncStatus("cloud");
      })
      .catch((error: unknown) => {
        if (loadSequenceRef.current !== sequence) return;
        logger.error("Failed to load gacha collection", error);
        setSyncStatus("error");
        setSyncError(
          cached
            ? "gacha.error.syncStale"
            : "gacha.error.syncLoad",
        );
      });
  }, [
    applyIncomingMachineState,
    applyIncomingSave,
    clearPendingAttempt,
    clearOwnRevealGuard,
    isOnline,
    refreshRevealGuards,
    restoreOwnPendingReveal,
    restoreCloudPendingReveal,
    setVisibleSave,
    setCloudPendingReveal,
    user?.uid,
  ]);

  useEffect(() => {
    if (!user?.uid) return;
    const cacheKey = getGachaCacheKey(user.uid);
    const revealGuardKeyPrefix = getGachaRevealGuardKeyPrefix(user.uid);
    const handleStorage = (event: StorageEvent) => {
      if (event.key?.startsWith(revealGuardKeyPrefix)) {
        refreshRevealGuards(user.uid);
        applyBufferedSaveRef.current();
        return;
      }
      if (event.key !== cacheKey || !event.newValue) return;
      const incoming = parseGachaMachineCacheState(event.newValue);
      if (incoming) applyIncomingMachineState(incoming);
    };
    const handlePendingRevealCommitted = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          uid?: unknown;
          pendingReveal?: GachaCloudPendingReveal;
        }>
      ).detail;
      if (detail?.uid !== user.uid || !detail.pendingReveal) return;
      const cachedState = readGachaMachineCacheState(user.uid);
      if (
        !cachedState ||
        cachedState.pendingReveal?.attemptId !==
          detail.pendingReveal.attemptId ||
        (cloudPendingRevealRef.current !== null &&
          cloudPendingRevealRef.current.attemptId !==
            detail.pendingReveal.attemptId) ||
        compareGachaSaveVersions(saveRef.current, cachedState.save) > 0
      ) {
        return;
      }
      applyIncomingMachineState(cachedState);
    };

    refreshRevealGuards(user.uid);
    window.addEventListener("storage", handleStorage);
    window.addEventListener(
      GACHA_PENDING_REVEAL_COMMITTED_EVENT,
      handlePendingRevealCommitted,
    );
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(
        GACHA_PENDING_REVEAL_COMMITTED_EVENT,
        handlePendingRevealCommitted,
      );
    };
  }, [
    applyIncomingMachineState,
    refreshRevealGuards,
    user?.uid,
  ]);

  // 載入代幣餘額（登入/回到線上時）
  useEffect(() => {
    if (!user?.uid) {
      coinLoadSequenceRef.current += 1;
      setCoinBalance(null);
      setCoinLoadError(null);
      return;
    }
    if (!isOnline) return;
    refreshCoinBalance(user.uid);
  }, [isOnline, refreshCoinBalance, user?.uid]);

  // 從冒險分頁切回來時重新讀取伺服器餘額，避免顯示舊代幣數量
  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;

    const refreshWhenVisible = () => {
      if (navigator.onLine) refreshCoinBalance(uid);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshWhenVisible();
    };

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [refreshCoinBalance, user?.uid]);

  useEffect(() => {
    if (isOnline) return;

    if (phaseRef.current === "coinInserted") {
      const next = transitionGachaPhase(phaseRef.current, "idle");
      phaseRef.current = next;
      setPhase(next);
      setActionError("gacha.error.offlineNoCharge");
    }

    if (isResetConfirmOpen && !resetSubmissionStartedRef.current) {
      setIsResetConfirmOpen(false);
      setResetError(null);
      setActionNotice("gacha.notice.offlineResetCanceled");
    }
  }, [isOnline, isResetConfirmOpen, isResettingCollection]);

  useEffect(() => {
    if (
      view !== "machine" ||
      phase !== "capsuleReady" ||
      !hasPendingCapsule
    ) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      if (!document.querySelector("dialog[open]")) {
        capsuleButtonRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [hasPendingCapsule, phase, view]);

  const setView = (nextView: GachaView) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextView === "collection") {
      nextParams.set("view", "collection");
    } else {
      nextParams.delete("view");
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleExit = () => {
    if (phaseRef.current === "turning" && drawInFlightRef.current) {
      setActionError(null);
      setActionNotice("gacha.notice.waitForCapsule");
      return;
    }
    onExit();
  };

  const handleSignIn = () => {
    void signInWithGoogle().catch((error: unknown) => {
      logger.error("Gacha sign-in failed", error);
    });
  };

  const handleInsertCoin = () => {
    if (user?.uid) refreshRevealGuards(user.uid);
    if (
      phaseRef.current !== "idle" ||
      !user ||
      !isOnline ||
      syncStatus !== "cloud" ||
      activeRevealGuardsRef.current.some(
        (guard) => guard.token !== ownRevealGuardRef.current?.token,
      ) ||
      cloudPendingRevealRef.current !== null ||
      drawInFlightRef.current ||
      isResettingCollection ||
      coinBalance === null ||
      coinBalance < GACHA_DRAW_COST
    ) {
      return;
    }
    setActionError(null);
    setActionNotice(null);
    if (!moveToPhase("coinInserted")) return;
    playSound("click");
    window.requestAnimationFrame(() => turnButtonRef.current?.focus());
  };

  const handleTurn = async () => {
    if (user?.uid) {
      refreshRevealGuards(user.uid);
      if (
        activeRevealGuardsRef.current.some(
          (guard) => guard.token !== ownRevealGuardRef.current?.token,
        )
      ) {
        if (phaseRef.current === "coinInserted") moveToPhase("idle");
        setActionNotice("gacha.notice.otherTabPending");
        return;
      }
    }
    if (
      phaseRef.current !== "coinInserted" ||
      drawInFlightRef.current ||
      !user ||
      !isOnline
    ) {
      return;
    }

    const uid = user.uid;
    // A miss carries its pity fallback; the transaction decides whether the
    // stored empty streak turns it into that character.
    const outcome = pickGachaPull(Math.random, missRatePercent / 100);
    const expectedResetVersion = saveRef.current.resetVersion;
    const attemptToken = ++drawAttemptTokenRef.current;
    drawInFlightRef.current = true;
    bufferedSaveRef.current = null;
    setActionError(null);
    setActionNotice(null);
    if (!moveToPhase("turning")) {
      drawInFlightRef.current = false;
      return;
    }
    clearOwnRevealGuard();
    const drawGuard = beginGachaRevealGuard(
      uid,
      saveRef.current,
    );
    ownRevealGuardRef.current = drawGuard;
    if (!drawGuard) {
      drawInFlightRef.current = false;
      moveToPhase("idle");
      setActionError("gacha.error.guardUnavailable");
      playSound("wrong");
      return;
    }
    const pendingRevealRecord = beginGachaPendingReveal(
      uid,
      drawGuard,
      outcome,
    );
    if (pendingRevealRecord) {
      pendingRevealRecordRef.current = pendingRevealRecord;
    }
    startOwnRevealGuardHeartbeat();
    refreshRevealGuards(uid);
    playSound("click");

    try {
      const committed = await recordGachaAttempt(
        uid,
        outcome,
        expectedResetVersion,
        drawGuard.token,
      );
      const committedPendingReveal = pendingRevealRecord
        ? commitGachaPendingReveal(pendingRevealRecord, committed)
        : null;
      const committedCloudPendingReveal: GachaCloudPendingReveal = {
        schemaVersion: 1,
        attemptId: drawGuard.token,
        resetVersion: committed.save.resetVersion,
        baselineSave: drawGuard.baselineSave,
        committedAttempt: committed,
        createdAt: Date.now(),
      };
      if (activeUidRef.current !== uid) {
        window.dispatchEvent(
          new CustomEvent(GACHA_PENDING_REVEAL_COMMITTED_EVENT, {
            detail: { uid, pendingReveal: committedCloudPendingReveal },
          }),
        );
        return;
      }
      if (drawAttemptTokenRef.current !== attemptToken) {
        // A newer collection reset can invalidate the local attempt after its
        // Firestore transaction already committed. Do not trust the late
        // snapshot: reload the authoritative balance, guarded by uid/sequence.
        if (saveRef.current.resetVersion > expectedResetVersion) {
          refreshCoinBalance(uid);
        }
        return;
      }
      // 交易結果是最新的伺服器餘額；使先前尚未完成的 refresh 失效
      coinLoadSequenceRef.current += 1;
      setCoinLoadError(null);
      setCoinBalance(committed.coinsAfter);
      if (committedPendingReveal) {
        pendingRevealRecordRef.current = committedPendingReveal;
      }
      setCloudPendingReveal(committedCloudPendingReveal);
      const phaseAfterCommit = phaseRef.current as GachaPhase;
      if (
        phaseAfterCommit !== "turning" ||
        committed.save.resetVersion !== saveRef.current.resetVersion
      ) {
        clearOwnRevealGuard();
        if (phaseAfterCommit === "turning") moveToPhase("idle");
        setActionError("gacha.error.resetAfterCommit");
        return;
      }
      pendingAttemptRef.current = committed;
      setDispensedCapsuleStyleIndex(
        (current) => (current + 1) % DISPENSED_CAPSULE_STYLES.length,
      );
      setHasPendingCapsule(true);
      setSyncStatus(navigator.onLine ? "cloud" : "offline");
      moveToPhase("capsuleReady");
    } catch (error) {
      if (
        activeUidRef.current !== uid ||
        drawAttemptTokenRef.current !== attemptToken
      ) {
        return;
      }
      logger.error("Failed to record gacha draw", error);
      clearOwnRevealGuard();
      playSound("wrong");
      moveToPhase("idle");
      if (isGachaPendingRevealConflictError(error)) {
        try {
          const cloudState = await loadGachaMachineState(uid);
          if (
            activeUidRef.current !== uid ||
            drawAttemptTokenRef.current !== attemptToken
          ) {
            return;
          }
          applyIncomingMachineState(cloudState);
          setSyncStatus("cloud");
          setActionError(null);
          setActionNotice("gacha.notice.paidCapsuleWaiting");
        } catch (syncFailure) {
          logger.error("Failed to recover pending gacha reveal", syncFailure);
          setSyncStatus("error");
          setSyncError("gacha.error.pendingLoad");
        }
      } else if (isGachaResetConflictError(error)) {
        try {
          const cloudState = await loadGachaMachineState(uid);
          if (
            activeUidRef.current !== uid ||
            drawAttemptTokenRef.current !== attemptToken
          ) {
            return;
          }
          applyIncomingMachineState(cloudState);
          setSyncStatus("cloud");
        } catch (syncFailure) {
          if (
            activeUidRef.current !== uid ||
            drawAttemptTokenRef.current !== attemptToken
          ) {
            return;
          }
          logger.error("Failed to reload gacha after reset conflict", syncFailure);
          setSyncStatus("error");
          setSyncError("gacha.error.resetResync");
        }
        setActionNotice(null);
        setActionError("gacha.error.resetConflict");
      } else if (isGachaInsufficientCoinsError(error)) {
        coinLoadSequenceRef.current += 1;
        setCoinLoadError(null);
        setCoinBalance(error.availableCoins);
        setActionError("gacha.error.insufficient");
      } else {
        setActionError(
          navigator.onLine
            ? "gacha.error.drawFailed"
            : "gacha.error.drawOffline",
        );
        if (navigator.onLine) {
          // The transaction may have committed even though its reply was
          // lost. Re-read the server so a paid capsule and the real balance
          // surface instead of an idle machine showing the old tokens.
          refreshCoinBalance(uid);
          try {
            const cloudState = await loadGachaMachineState(uid);
            if (
              activeUidRef.current !== uid ||
              drawAttemptTokenRef.current !== attemptToken
            ) {
              return;
            }
            // Keep a newer save another tab published during this attempt.
            const bufferedBeforeReload = bufferedSaveRef.current;
            applyIncomingMachineState(cloudState);
            if (bufferedBeforeReload && !cloudState.pendingReveal) {
              applyIncomingSave(bufferedBeforeReload);
            }
            setSyncStatus("cloud");
            if (cloudState.pendingReveal?.attemptId === drawGuard.token) {
              setActionError(null);
            }
          } catch (syncFailure) {
            logger.error(
              "Failed to reload gacha after an unconfirmed draw",
              syncFailure,
            );
          }
        }
      }
    } finally {
      if (
        activeUidRef.current === uid &&
        drawAttemptTokenRef.current === attemptToken
      ) {
        drawInFlightRef.current = false;
        if (!pendingAttemptRef.current) {
          clearOwnRevealGuard();
          applyBufferedSave();
        }
      }
    }
  };

  const acknowledgeRevealedCapsule = async (
    uid: string,
    attemptId: string,
  ) => {
    const ackKey = `${uid}:${attemptId}`;
    if (revealAcksInFlightRef.current.has(ackKey)) return;
    revealAcksInFlightRef.current.add(ackKey);
    try {
      const acknowledged = await acknowledgeGachaPendingReveal(uid, attemptId);
      if (activeUidRef.current !== uid) return;
      if (!acknowledged) {
        const cloudState = await loadGachaMachineState(uid);
        if (activeUidRef.current !== uid) return;
        applyIncomingMachineState(cloudState);
        if (cloudState.pendingReveal) {
          setActionError("gacha.error.ackPending");
          return;
        }
      }
      if (cloudPendingRevealRef.current?.attemptId === attemptId) {
        clearPendingAttempt(true);
        setCloudPendingReveal(null);
        clearOwnRevealGuard();
        applyBufferedSave();
        // The dialog may have been closed back to the tray before this
        // acknowledge landed. Nothing is left to open, so free the machine.
        if (phaseRef.current === "capsuleReady") {
          phaseRef.current = "idle";
          setPhase("idle");
          setActionNotice((notice) =>
            notice === "gacha.notice.reopen" ? null : notice,
          );
        }
      }
      setActionError(null);
    } catch (error) {
      logger.error("Failed to acknowledge gacha reveal", error);
      if (
        activeUidRef.current === uid &&
        cloudPendingRevealRef.current?.attemptId === attemptId
      ) {
        setActionError("gacha.error.ackFailed");
        setHasPendingCapsule(true);
        if (phaseRef.current === "idle") {
          phaseRef.current = "capsuleReady";
          setPhase("capsuleReady");
        }
      }
    } finally {
      revealAcksInFlightRef.current.delete(ackKey);
    }
  };

  const handleOpenCapsule = () => {
    const pending = pendingAttemptRef.current;
    if (!pending || !moveToPhase("revealed")) return;
    const committed = applyPendingSave(true);
    if (!committed) return;
    setDrawResult(committed.result);
    const uid = activeUidRef.current;
    const attemptId = cloudPendingRevealRef.current?.attemptId;
    if (uid && attemptId) {
      window.setTimeout(() => {
        void acknowledgeRevealedCapsule(uid, attemptId);
      }, 0);
    } else {
      clearPendingAttempt();
      clearOwnRevealGuard();
    }
  };

  const handleCloseReveal = () => {
    const pendingReveal = cloudPendingRevealRef.current;
    const activeUid = activeUidRef.current;
    const ackKey =
      pendingReveal && activeUid
        ? `${activeUid}:${pendingReveal.attemptId}`
        : null;
    if (
      pendingReveal &&
      (!ackKey || !revealAcksInFlightRef.current.has(ackKey))
    ) {
      phaseRef.current = "capsuleReady";
      setPhase("capsuleReady");
      setActionNotice("gacha.notice.reopen");
    } else if (phaseRef.current === "revealed") {
      moveToPhase("idle");
    }
    setDrawResult(null);
  };

  // Resetting would throw away a capsule that was already paid for.
  const hasUnopenedCapsule = hasPendingCapsule || cloudPendingReveal !== null;

  const handleRetrySync = () => {
    if (!user?.uid || !isOnline) return;
    refreshCoinBalance(user.uid);
    const sequence = ++loadSequenceRef.current;
    setSyncStatus("loading");
    setSyncError(null);
    void loadGachaMachineState(user.uid)
      .then((cloudState) => {
        if (loadSequenceRef.current !== sequence) return;
        applyIncomingMachineState(cloudState);
        setSyncStatus("cloud");
      })
      .catch((error: unknown) => {
        if (loadSequenceRef.current !== sequence) return;
        logger.error("Failed to retry gacha sync", error);
        setSyncStatus("error");
        setSyncError("gacha.error.retrySync");
      });
  };

  const handleRequestCollectionReset = () => {
    if (
      !user?.uid ||
      !isOnline ||
      syncStatus !== "cloud" ||
      hasUnopenedCapsule
    ) {
      return;
    }
    resetSubmissionStartedRef.current = false;
    setResetError(null);
    setIsResetConfirmOpen(true);
  };

  const handleConfirmCollectionReset = async () => {
    if (
      !user?.uid ||
      !isOnline ||
      syncStatus !== "cloud" ||
      isResettingCollection ||
      hasUnopenedCapsule
    ) {
      return;
    }

    const uid = user.uid;
    resetSubmissionStartedRef.current = true;
    setIsResettingCollection(true);
    setResetError(null);
    try {
      const resetSave = await resetGachaCollection(uid);
      if (activeUidRef.current !== uid) return;
      clearGachaRevealGuards(uid);
      stopOwnRevealGuardHeartbeat();
      ownRevealGuardRef.current = null;
      refreshRevealGuards(uid);
      drawAttemptTokenRef.current += 1;
      drawInFlightRef.current = false;
      clearPendingAttempt();
      setCloudPendingReveal(null);
      setDrawResult(null);
      phaseRef.current = "idle";
      setPhase("idle");
      setVisibleSaveIfNewer(resetSave);
      setSyncStatus("cloud");
      setActionError(null);
      setActionNotice("gacha.notice.resetDone");
      resetSubmissionStartedRef.current = false;
      setIsResetConfirmOpen(false);
      window.requestAnimationFrame(() => collectionTabRef.current?.focus());
    } catch (error) {
      logger.error("Failed to reset gacha collection", error);
      if (isGachaPendingRevealConflictError(error)) {
        // A paid capsule is still unopened (possibly on another device); the
        // collection was left untouched. Bring the capsule here to be opened.
        if (activeUidRef.current !== uid) return;
        resetSubmissionStartedRef.current = false;
        setIsResetConfirmOpen(false);
        setResetError(null);
        setActionError("gacha.error.resetPendingCapsule");
        try {
          const cloudState = await loadGachaMachineState(uid);
          if (activeUidRef.current !== uid) return;
          applyIncomingMachineState(cloudState);
          setSyncStatus("cloud");
        } catch (syncFailure) {
          logger.error(
            "Failed to load the unopened gacha capsule after a refused reset",
            syncFailure,
          );
        }
        return;
      }
      setResetError(
        navigator.onLine
          ? "gacha.error.resetFailed"
          : "gacha.error.resetOffline",
      );
    } finally {
      setIsResettingCollection(false);
    }
  };

  const canDraw =
    isOnline &&
    syncStatus === "cloud" &&
    !isResettingCollection &&
    !hasExternalPendingReveal &&
    cloudPendingReveal === null;
  const canResetCollection =
    isOnline &&
    syncStatus === "cloud" &&
    !isResettingCollection &&
    !hasUnopenedCapsule;
  const hasEnoughCoins =
    coinBalance !== null && coinBalance >= GACHA_DRAW_COST;
  const hitRatePercent = 100 - missRatePercent;

  keyboardActionRef.current = () => {
    if (view !== "machine" || authLoading || !user) return false;

    const current = phaseRef.current;
    if (current === "idle") {
      if (!canDraw || !hasEnoughCoins) return false;
      handleInsertCoin();
      return true;
    }
    if (current === "coinInserted") {
      if (!isOnline || drawInFlightRef.current) return false;
      void handleTurn();
      return true;
    }
    if (current === "capsuleReady") {
      if (!pendingAttemptRef.current) return false;
      handleOpenCapsule();
      return true;
    }
    return false;
  };

  useEffect(() => {
    const handleKeyboardShortcut = (event: KeyboardEvent) => {
      const isPrimaryKey = event.code === "Space" || event.key === "Enter";
      if (
        !isPrimaryKey ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        document.querySelector("dialog[open]") ||
        isKeyboardShortcutTarget(event.target)
      ) {
        return;
      }

      if (keyboardActionRef.current()) event.preventDefault();
    };

    window.addEventListener("keydown", handleKeyboardShortcut);
    return () => window.removeEventListener("keydown", handleKeyboardShortcut);
  }, []);

  const unlockedCount = GACHA_CHARACTERS.filter(
    (character) => (save.ownedCounts[character.id] ?? 0) > 0,
  ).length;
  const statusMessage = getStatusMessage(
    phase,
    canDraw,
    !isOnline,
    syncStatus !== "offlineEmpty",
    syncStatus === "error",
    hasExternalPendingReveal,
    coinBalance,
    coinLoadError !== null,
  );
  const syncLabel: MessageKey =
    syncStatus === "cloud"
      ? "gacha.sync.cloud"
      : syncStatus === "cache"
        ? "gacha.sync.cache"
      : syncStatus === "offline"
          ? "gacha.sync.offline"
          : syncStatus === "offlineEmpty"
            ? "gacha.sync.offlineEmpty"
          : syncStatus === "error"
            ? "gacha.sync.error"
            : "gacha.sync.loading";
  // Every message may mention the draw cost; unused params are ignored.
  const messageParams = { cost: GACHA_DRAW_COST };
  const keyboardHint = tZh("gacha.keyboard.body", {
    space: msg("gacha.keyboard.space"),
    enter: "Enter",
  });
  const keyboardBody = t("gacha.keyboard.body", {
    space: "{space}",
    enter: "{enter}",
  })
    .split(/(\{space\}|\{enter\})/)
    .map((part, index) =>
      part === "{space}" || part === "{enter}" ? (
        <kbd
          key={index}
          className="mx-1 rounded-[5px] border border-border-hairline bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground shadow-sm"
        >
          {part === "{space}" ? t("gacha.keyboard.space") : "Enter"}
        </kbd>
      ) : (
        part
      ),
    );

  return (
    <div className="relative flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 top-20 size-96 rounded-full bg-pink-300/15 blur-3xl dark:bg-pink-500/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-28 bottom-0 size-[28rem] rounded-full bg-sky-300/15 blur-3xl dark:bg-sky-500/10"
      />

      <header className="relative z-40 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border-hairline bg-background/80 px-3 backdrop-blur-xl sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={handleExit}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-border-hairline bg-card text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-label={t("gacha.back")}
            title={t("gacha.back")}
          >
            <ArrowLeft className="size-5" strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <p className="hidden text-[10px] font-bold uppercase tracking-[0.22em] text-muted-foreground sm:block">
              Ollie Little Games
            </p>
            <h1 className="truncate text-base font-bold tracking-tight sm:text-xl">
              <T k="gacha.title" />
            </h1>
          </div>
        </div>

        <nav
          aria-label={t("gacha.nav.label")}
          className="flex shrink-0 rounded-[11px] border border-border-hairline bg-muted/70 p-1 shadow-inner"
        >
          <button
            type="button"
            onClick={() => setView("machine")}
            aria-current={view === "machine" ? "page" : undefined}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[8px] px-3 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-4 ${
              view === "machine"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Gamepad2 className="size-4" strokeWidth={1.8} aria-hidden="true" />
            <span className="hidden sm:inline">
              <T k="gacha.nav.machine" />
            </span>
            <span className="sm:hidden">
              <T k="gacha.nav.machineShort" />
            </span>
          </button>
          <button
            ref={collectionTabRef}
            type="button"
            onClick={() => setView("collection")}
            aria-current={view === "collection" ? "page" : undefined}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[8px] px-3 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-4 ${
              view === "collection"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BookOpen className="size-4" strokeWidth={1.8} aria-hidden="true" />
            <T k="gacha.nav.collection" />
            {unlockedCount > 0 ? (
              <span className="rounded-full bg-accent-tint px-1.5 py-0.5 text-[10px] font-bold text-accent">
                {unlockedCount}
              </span>
            ) : null}
          </button>
        </nav>
      </header>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {authLoading
          ? t("gacha.sr.preparing")
          : !user
            ? t("gacha.sr.signIn")
            : t(actionError ?? actionNotice ?? statusMessage, messageParams)}
      </p>

      <main className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {authLoading ? (
          <div className="flex min-h-full items-center justify-center p-6" role="status">
            <div className="text-center">
              <span className="loading loading-spinner loading-lg text-accent" />
              <p className="mt-3 text-sm font-medium text-muted-foreground">
                <T k="gacha.preparing" />
              </p>
            </div>
          </div>
        ) : !user ? (
          <div className="flex min-h-full items-center justify-center p-5 sm:p-8">
            <section className="glass-panel w-full max-w-md text-center">
              <div className="mx-auto flex size-20 items-center justify-center rounded-full bg-gradient-to-br from-pink-200 to-sky-200 text-4xl shadow-elevated dark:from-pink-500/25 dark:to-sky-500/25">
                <span aria-hidden="true">🎁</span>
              </div>
              <h2 className="mt-5 text-2xl font-bold tracking-tight">
                <T k="gacha.signIn.title" />
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                <T k="gacha.signIn.body" params={messageParams} />
              </p>
              {authError ? (
                <p className="mt-4 rounded-[10px] bg-error/10 px-3 py-2 text-sm text-error" role="alert">
                  {t(authError)}
                </p>
              ) : null}
              <button
                type="button"
                onClick={handleSignIn}
                className="btn btn-primary mt-6 min-h-11 w-full rounded-[10px]"
              >
                <LogIn className="size-4" strokeWidth={1.8} aria-hidden="true" />
                <T k="gacha.signIn.google" />
              </button>
            </section>
          </div>
        ) : view === "collection" ? (
          <div className="px-3 py-5 sm:px-6 sm:py-7 lg:px-8">
            {actionNotice ? (
              <div className="mx-auto mb-4 flex max-w-6xl items-start gap-2 rounded-[12px] border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200" role="status">
                <Check className="mt-0.5 size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                <T k={actionNotice} params={messageParams} />
              </div>
            ) : null}
            {actionError ? (
              <div className="mx-auto mb-4 flex max-w-6xl items-start gap-2 rounded-[12px] border border-error/25 bg-error/10 px-4 py-3 text-sm text-error" role="alert">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                <T k={actionError} params={messageParams} />
              </div>
            ) : null}
            {syncError ? (
              <div className="mx-auto mb-4 flex max-w-6xl flex-col gap-3 rounded-[12px] border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-800 sm:flex-row sm:items-center sm:justify-between dark:text-amber-200" role="alert">
                <span className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <T k={syncError} params={messageParams} />
                </span>
                {isOnline ? (
                  <button
                    type="button"
                    onClick={handleRetrySync}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-background/80 px-3 font-semibold text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <RefreshCw className="size-4" strokeWidth={1.8} aria-hidden="true" />
                    <T k="gacha.resync" />
                  </button>
                ) : null}
              </div>
            ) : null}
            {syncStatus === "offlineEmpty" && !showAllGachaEntries ? (
              <section className="mx-auto flex min-h-[55dvh] w-full max-w-xl items-center justify-center text-center">
                <div className="rounded-[18px] border border-amber-400/30 bg-card p-6 shadow-sm sm:p-8">
                  <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-400/10 text-amber-700 dark:text-amber-300">
                    <WifiOff className="size-7" strokeWidth={1.7} aria-hidden="true" />
                  </div>
                  <h2 className="mt-4 text-xl font-bold tracking-tight">
                    <T k="gacha.offlineEmpty.title" />
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    <T k="gacha.offlineEmpty.body" />
                  </p>
                </div>
              </section>
            ) : (
              <GachaCollection
                save={save}
                isLoading={syncStatus === "loading" || syncStatus === "cache"}
                isOffline={!isOnline}
                syncLabel={syncLabel}
                hasPendingCapsule={hasPendingCapsule}
                canResetCollection={canResetCollection}
                resetBlockedByCapsule={hasUnopenedCapsule}
                showAllEntries={showAllGachaEntries}
                onOpenPendingCapsule={() => setView("machine")}
                onRequestReset={handleRequestCollectionReset}
              />
            )}
          </div>
        ) : (
          <div className="mx-auto grid min-h-full w-full max-w-6xl items-center gap-5 px-3 py-5 sm:px-6 sm:py-7 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)] lg:gap-8 lg:px-8">
            <section aria-label={t("gacha.nav.machine")} className="min-w-0">
              <div className="mb-3 flex items-center justify-between gap-2 px-1">
                <span
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 text-sm font-bold tabular-nums text-amber-700 dark:text-amber-300"
                  aria-label={t("gacha.coins.balanceLabel", {
                    n: coinBalance ?? msg("gacha.coins.syncing"),
                  })}
                  aria-live="polite"
                >
                  <span aria-hidden="true">🪙</span>
                  <T k="gacha.coins.balance" params={{ n: coinBalance ?? "…" }} />
                </span>
                {!isOnline && (
                  <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 text-xs font-semibold text-amber-700 dark:text-amber-300">
                    <WifiOff className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    <T k="gacha.offlineMode" />
                  </span>
                )}
              </div>

              <motion.div
                animate={
                  phase === "turning" && !reduceMotion
                    ? {
                        x: [0, -5, 5, -4, 4, -2, 2, 0],
                        rotate: [0, -0.8, 0.8, -0.5, 0.5, 0],
                      }
                    : { x: 0, rotate: 0 }
                }
                transition={{ duration: reduceMotion ? 0 : 0.7, ease: "easeInOut" }}
                className="relative mx-auto w-full max-w-[570px] select-none"
              >
                <div className="relative z-20 mx-auto h-6 w-[72%] rounded-t-[32px] border border-white/60 bg-gradient-to-b from-pink-300 to-pink-500 shadow-[inset_0_2px_0_rgba(255,255,255,0.55),0_8px_20px_rgba(190,68,119,0.18)] dark:border-white/15 dark:from-pink-500 dark:to-pink-700" />

                <div className="relative z-10 mx-auto -mt-1 aspect-[1.22/1] w-[76%] overflow-hidden rounded-t-[42%] border-[6px] border-pink-400/75 bg-white/35 shadow-[inset_0_0_45px_rgba(255,255,255,0.65),0_16px_30px_rgba(68,50,88,0.12)] backdrop-blur-[2px] dark:border-pink-600/70 dark:bg-white/10 dark:shadow-[inset_0_0_35px_rgba(255,255,255,0.08),0_16px_30px_rgba(0,0,0,0.22)]">
                  <div aria-hidden="true" className="absolute left-[18%] top-[8%] h-[48%] w-[13%] -rotate-[24deg] rounded-full bg-white/55 blur-sm dark:bg-white/10" />
                  <div aria-hidden="true" className="absolute right-[10%] top-[12%] size-3 rounded-full bg-white/90 shadow-[0_0_18px_rgba(255,255,255,0.85)] dark:bg-white/30" />
                  {CAPSULE_STYLES.map((capsuleStyle, index) => (
                    <motion.div
                      key={capsuleStyle}
                      aria-hidden="true"
                      animate={
                        phase === "turning" && !reduceMotion
                          ? { y: [0, -12, 5, -7, 0], rotate: [0, 12, -8, 0] }
                          : { y: 0, rotate: 0 }
                      }
                      transition={{
                        duration: reduceMotion ? 0 : 0.62,
                        delay: reduceMotion ? 0 : index * 0.025,
                      }}
                      className={`absolute size-[26%] overflow-hidden rounded-full border-2 border-white/80 shadow-[0_8px_14px_rgba(65,45,84,0.22),inset_0_2px_0_rgba(255,255,255,0.7)] ${CAPSULE_POSITIONS[index]} ${capsuleStyle}`}
                    >
                      <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-white/80 shadow-sm" />
                      <span className="absolute left-[24%] top-[14%] h-[27%] w-[13%] -rotate-[28deg] rounded-full bg-white/65 blur-[1px]" />
                    </motion.div>
                  ))}
                  <div className="absolute inset-x-0 bottom-0 h-[18%] bg-gradient-to-t from-pink-200/90 to-transparent dark:from-pink-900/60" />
                </div>

                <div className="relative z-20 mx-auto -mt-2 w-[88%] rounded-b-[28px] rounded-t-[18px] border border-pink-500/35 bg-gradient-to-b from-pink-400 via-pink-500 to-rose-500 px-5 pb-5 pt-6 shadow-[inset_0_2px_0_rgba(255,255,255,0.38),0_22px_45px_rgba(161,50,96,0.22)] dark:from-pink-600 dark:via-pink-700 dark:to-rose-800">
                  <div className="grid grid-cols-[1fr_112px] items-center gap-4 sm:grid-cols-[1fr_132px] sm:gap-6">
                    <div className="relative flex min-h-32 flex-col items-center justify-center rounded-[18px] border border-white/45 bg-white/88 px-3 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_8px_18px_rgba(103,42,73,0.16)] dark:border-white/10 dark:bg-slate-900/80">
                      <div className="relative mb-2 flex h-12 w-20 items-center justify-center rounded-[10px] border border-slate-300 bg-slate-800 shadow-inner dark:border-slate-600">
                        <div className="h-8 w-2 rounded-full bg-black shadow-[inset_0_0_4px_rgba(255,255,255,0.25)]" />
                        <AnimatePresence>
                          {phase === "coinInserted" ? (
                            <motion.div
                              initial={reduceMotion ? false : { y: -35, opacity: 0, rotateY: 0 }}
                              animate={{ y: 8, opacity: 1, rotateY: reduceMotion ? 0 : 360 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: reduceMotion ? 0 : 0.5, ease: "easeIn" }}
                              className="absolute -top-4 flex size-8 items-center justify-center rounded-full border-2 border-amber-300 bg-gradient-to-br from-yellow-200 to-amber-500 text-[10px] font-black text-amber-900 shadow-md"
                            >
                              O
                            </motion.div>
                          ) : null}
                        </AnimatePresence>
                      </div>
                      <button
                        ref={coinButtonRef}
                        type="button"
                        onClick={handleInsertCoin}
                        disabled={phase !== "idle" || !canDraw || !hasEnoughCoins}
                        aria-keyshortcuts="Space Enter"
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[9px] bg-gradient-to-b from-amber-300 to-amber-500 px-3 text-sm font-black text-amber-950 shadow-[0_4px_0_rgb(180,83,9),0_8px_15px_rgba(146,64,14,0.2)] transition-all hover:brightness-105 active:translate-y-1 active:shadow-none disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-pink-500"
                      >
                        <CircleDollarSign className="size-4" strokeWidth={2} aria-hidden="true" />
                        {syncStatus === "loading" || syncStatus === "cache" ? (
                          <T k="gacha.syncingButton" />
                        ) : (
                          <T
                            k="gacha.insertCoins"
                            params={messageParams}
                          />
                        )}
                      </button>
                    </div>

                    <button
                      ref={turnButtonRef}
                      type="button"
                      onClick={() => void handleTurn()}
                      disabled={phase !== "coinInserted"}
                      aria-keyshortcuts="Space Enter"
                      aria-label={
                        phase === "coinInserted"
                          ? t("gacha.turnHandle")
                          : t("gacha.insertFirst")
                      }
                      className="group relative mx-auto flex size-28 items-center justify-center rounded-full border-[6px] border-pink-200/90 bg-gradient-to-br from-white to-pink-100 shadow-[0_8px_0_rgb(190,65,113),0_15px_24px_rgba(111,39,73,0.22),inset_0_2px_0_rgba(255,255,255,0.8)] transition-all hover:brightness-105 active:translate-y-1 active:shadow-[0_3px_0_rgb(190,65,113)] disabled:cursor-not-allowed disabled:grayscale disabled:opacity-55 dark:border-pink-400/30 dark:from-slate-700 dark:to-slate-800 sm:size-32"
                    >
                      <motion.span
                        animate={{
                          rotate:
                            phase === "turning" && !reduceMotion
                              ? 360
                              : phase === "coinInserted"
                                ? 12
                                : 0,
                        }}
                        transition={{
                          duration: reduceMotion ? 0 : phase === "turning" ? 0.65 : 0.2,
                          ease: "easeInOut",
                        }}
                        className="flex size-[70%] items-center justify-center rounded-full border-4 border-slate-300 bg-gradient-to-br from-slate-100 to-slate-300 text-pink-600 shadow-inner dark:border-slate-500 dark:from-slate-600 dark:to-slate-800 dark:text-pink-300"
                      >
                        <RotateCw className="size-10 sm:size-12" strokeWidth={2.4} aria-hidden="true" />
                      </motion.span>
                    </button>
                  </div>

                  <div className="relative mx-auto mt-5 flex h-24 w-[78%] items-center justify-center overflow-hidden rounded-b-[18px] rounded-t-[8px] border-4 border-rose-900/45 bg-gradient-to-b from-rose-950 to-slate-950 shadow-[inset_0_10px_18px_rgba(0,0,0,0.65),0_2px_0_rgba(255,255,255,0.25)]">
                    <div className="absolute inset-x-3 top-3 h-1 rounded-full bg-white/10" />
                    <AnimatePresence>
                      {phase === "capsuleReady" && hasPendingCapsule ? (
                        <motion.button
                          ref={capsuleButtonRef}
                          type="button"
                          onClick={handleOpenCapsule}
                          aria-keyshortcuts="Space Enter"
                          initial={reduceMotion ? false : { y: -125, rotate: -24, scale: 0.78 }}
                          animate={{ y: 0, rotate: 0, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          transition={{
                            duration: reduceMotion ? 0 : 0.58,
                            type: reduceMotion ? "tween" : "spring",
                            bounce: reduceMotion ? 0 : 0.42,
                          }}
                          data-capsule-variant={dispensedCapsuleStyleIndex}
                          className={`relative flex size-20 items-center justify-center overflow-hidden rounded-full border-2 border-white/80 shadow-[0_8px_16px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.9)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 ${DISPENSED_CAPSULE_STYLES[dispensedCapsuleStyleIndex]}`}
                          aria-label={t("gacha.capsuleReady")}
                        >
                          <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-white/90 shadow-sm" />
                          <span aria-hidden="true" className="absolute left-4 top-3 h-5 w-2 -rotate-[28deg] rounded-full bg-white/70 blur-[1px]" />
                          {!reduceMotion ? (
                            <span aria-hidden="true" className="absolute -right-0.5 top-0 text-base text-amber-300">
                              ✦
                            </span>
                          ) : null}
                        </motion.button>
                      ) : phase === "turning" ? (
                        <motion.div
                          key="dispensing"
                          className="flex items-center gap-2 text-xs font-semibold text-white/65"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                        >
                          <span className="loading loading-dots loading-sm" />
                          <T k="gacha.savingToCloud" />
                        </motion.div>
                      ) : (
                        <div className="h-3 w-28 rounded-full bg-black/50 shadow-inner" aria-hidden="true" />
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                <div className="mx-auto flex w-[78%] justify-between px-2">
                  <div className="h-4 w-16 rounded-b-[9px] bg-rose-700 shadow-md dark:bg-rose-900" />
                  <div className="h-4 w-16 rounded-b-[9px] bg-rose-700 shadow-md dark:bg-rose-900" />
                </div>
              </motion.div>

              <div className="mx-auto mt-4 flex min-h-12 max-w-[570px] items-center justify-center gap-2 rounded-[12px] border border-border-hairline bg-card px-4 py-2 text-center text-sm font-semibold shadow-sm">
                {phase === "capsuleReady" ? (
                  <Sparkles className="size-4 shrink-0 text-amber-500" strokeWidth={1.8} aria-hidden="true" />
                ) : phase === "turning" ? (
                  <span className="loading loading-spinner loading-sm shrink-0 text-accent" />
                ) : (
                  <Ticket className="size-4 shrink-0 text-pink-500" strokeWidth={1.8} aria-hidden="true" />
                )}
                <T k={statusMessage} params={messageParams} />
              </div>

              {actionError ? (
                <div className="mx-auto mt-3 flex max-w-[570px] flex-col gap-3 rounded-[12px] border border-error/25 bg-error/10 px-4 py-3 text-sm text-error sm:flex-row sm:items-center sm:justify-between" role="alert">
                  <span className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    <T k={actionError} params={messageParams} />
                  </span>
                  <button
                    type="button"
                    onClick={handleInsertCoin}
                    disabled={!canDraw || !hasEnoughCoins}
                    className="min-h-11 shrink-0 rounded-[8px] bg-background/80 px-3 font-semibold text-foreground shadow-sm disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <T k="gacha.reinsert" />
                  </button>
                </div>
              ) : null}

              {isOnline && coinBalance !== null && !hasEnoughCoins ? (
                <div className="mx-auto mt-3 flex max-w-[570px] flex-col gap-3 rounded-[12px] border border-sky-400/30 bg-sky-400/10 px-4 py-3 text-sm text-sky-800 sm:flex-row sm:items-center sm:justify-between dark:text-sky-200">
                  <span className="flex items-start gap-2">
                    <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    <T k="gacha.needCoins" params={messageParams} />
                  </span>
                  <a
                    href="/games/spirit"
                    target={getGameTabTargetName("/games/spirit")}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-background/80 px-3 font-semibold text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span aria-hidden="true">🗺️</span>
                    <T k="gacha.earnCoins" />
                  </a>
                </div>
              ) : null}

              {isOnline && coinLoadError ? (
                <div
                  className="mx-auto mt-3 flex max-w-[570px] flex-col gap-3 rounded-[12px] border border-error/30 bg-error/10 px-4 py-3 text-sm text-error sm:flex-row sm:items-center sm:justify-between"
                  role="alert"
                >
                  <span className="flex items-start gap-2">
                    <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    <T k={coinLoadError} params={messageParams} />
                  </span>
                  <button
                    type="button"
                    onClick={() => user && refreshCoinBalance(user.uid)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[8px] bg-background/80 px-3 font-semibold text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <T k="gacha.retry" />
                  </button>
                </div>
              ) : null}

              {actionNotice ? (
                <div className="mx-auto mt-3 flex max-w-[570px] items-start gap-2 rounded-[12px] border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200" role="status">
                  <Check className="mt-0.5 size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                  <T k={actionNotice} params={messageParams} />
                </div>
              ) : null}
            </section>

            <aside className="space-y-4 lg:sticky lg:top-5" aria-label={t("gacha.aside.label")}>
              <section className="rounded-[18px] border border-border-hairline bg-card p-5 shadow-sm">
                <div className="flex items-center gap-2">
                  <Info className="size-5 text-accent" strokeWidth={1.8} aria-hidden="true" />
                  <h2 className="text-lg font-bold tracking-tight">
                    <T k="gacha.howTo.title" />
                  </h2>
                </div>
                <ol className="mt-4 space-y-3">
                  {[
                    GACHA_STEPS[0],
                    {
                      number: "2",
                      title: "gacha.step.turn.title",
                      description: "gacha.step.turn.desc",
                    } as const,
                    GACHA_STEPS[1],
                  ].map(({ number, title, description }, index) => {
                    const completed =
                      (index === 0 && phase !== "idle") ||
                      (index === 1 && ["turning", "capsuleReady", "revealed"].includes(phase)) ||
                      (index === 2 && phase === "revealed");
                    const active =
                      (index === 0 && phase === "idle") ||
                      (index === 1 && phase === "coinInserted") ||
                      (index === 2 && phase === "capsuleReady");
                    return (
                      <li key={number} className="flex items-start gap-3">
                        <span
                          className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                            completed
                              ? "bg-emerald-500 text-white"
                              : active
                                ? "bg-accent text-white shadow-sm"
                                : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {completed ? (
                            <Check className="size-4" strokeWidth={2.4} aria-hidden="true" />
                          ) : (
                            number
                          )}
                        </span>
                        <span className="min-w-0 pt-0.5">
                          <strong className="block text-sm font-bold text-foreground">
                            <T k={title} params={messageParams} />
                          </strong>
                          <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                            <T
                              k={description}
                              params={{ hit: hitRatePercent, miss: missRatePercent }}
                            />
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <div className="mt-5 border-t border-border-hairline pt-4">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    <T k="gacha.keyboard.title" />
                  </p>
                  <p className="mt-2 text-xs leading-6 text-muted-foreground">
                    {showHints ? (
                      <HintText hint={keyboardHint}>{keyboardBody}</HintText>
                    ) : (
                      keyboardBody
                    )}
                  </p>
                </div>
              </section>

              <section className="rounded-[18px] border border-border-hairline bg-card p-5 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      <T k="gacha.progress.title" />
                    </p>
                    <p className="mt-1 text-2xl font-black tracking-tight">
                      {unlockedCount}
                      <span className="ml-1 text-sm font-semibold text-muted-foreground">
                        / {GACHA_CHARACTERS.length}
                      </span>
                    </p>
                  </div>
                  <div className="flex size-12 items-center justify-center rounded-[14px] bg-accent-tint text-accent">
                    <BookOpen className="size-6" strokeWidth={1.7} aria-hidden="true" />
                  </div>
                </div>
                <progress
                  className="progress progress-primary mt-4 h-2 w-full"
                  value={unlockedCount}
                  max={GACHA_CHARACTERS.length}
                  aria-label={t("gacha.progress.label")}
                />
                <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>
                    <T k="gacha.progress.totalDraws" params={{ n: save.totalDraws }} />
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {syncStatus === "cloud" ? (
                      <Cloud className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    ) : (
                      <RefreshCw className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    )}
                    <T k={syncLabel} />
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setView("collection")}
                  className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[9px] border border-border-hairline bg-background px-4 text-sm font-semibold shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <BookOpen className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  <T k="gacha.viewCollection" />
                </button>
              </section>

              {!isOnline || syncError ? (
                <div className="rounded-[14px] border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-800 dark:text-amber-200" role="alert">
                  <div className="flex items-start gap-2">
                    {!isOnline ? (
                      <WifiOff className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    )}
                    <p>
                      {!isOnline ? (
                        syncStatus === "offlineEmpty" ? (
                          <T k="gacha.offline.noCache" />
                        ) : (
                          <T k="gacha.offline.cacheOnly" />
                        )
                      ) : syncError ? (
                        <T k={syncError} params={messageParams} />
                      ) : null}
                    </p>
                  </div>
                  {isOnline && syncError ? (
                    <button
                      type="button"
                      onClick={handleRetrySync}
                      className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[8px] bg-background/80 px-3 font-semibold text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <RefreshCw className="size-4" strokeWidth={1.8} aria-hidden="true" />
                      <T k="gacha.resync" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </aside>
          </div>
        )}
      </main>

      <GachaRevealDialog
        isOpen={phase === "revealed"}
        result={drawResult}
        reduceMotion={Boolean(reduceMotion)}
        onClose={handleCloseReveal}
        onOpenCollection={() => setView("collection")}
        onRestoreFocus={() => {
          const collectionTab = collectionTabRef.current;
          if (collectionTab?.getAttribute("aria-current") === "page") {
            collectionTab.focus();
          } else {
            coinButtonRef.current?.focus();
          }
        }}
      />
      <ConfirmModal
        isOpen={isResetConfirmOpen}
        title={<T k="gacha.reset.title" />}
        message={
          <T
            k="gacha.reset.message"
            params={{ count: GACHA_CHARACTERS.length }}
          />
        }
        confirmText={<T k="gacha.reset.confirm" />}
        cancelText={<T k="gacha.reset.cancel" />}
        confirmVariant="error"
        isLoading={isResettingCollection}
        confirmDisabled={!isOnline}
        errorMessage={resetError ? t(resetError) : null}
        onConfirm={() => void handleConfirmCollectionReset()}
        onCancel={() => {
          if (isResettingCollection) return;
          resetSubmissionStartedRef.current = false;
          setIsResetConfirmOpen(false);
          setResetError(null);
        }}
      />
    </div>
  );
}
