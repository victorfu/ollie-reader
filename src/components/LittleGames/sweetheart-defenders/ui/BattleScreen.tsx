import { Shield } from "lucide-react";
import { nearCounter, nextArrival, remainingCounts, sameCounts, type Counts } from "../engine/waveStatus";
import "./battle.css";
import { BattleIcon, DeviceIcon } from "./BattleIcon";
import { ChapterBar, ChapterStatus } from "./ChapterBar";
import { inDevice } from "../engine/encounter";
import { Popup } from "./Popup";
import { captainStats, CAPTAIN_RANKS } from "../engine/captain";
import { useLanguage } from "../../../../hooks/useLanguage";
import { CAPTAIN, inOvenRange, rallyAt, BASH_COOLDOWN_MS, BASH_MULTIPLIER, BASH_STUN_MS, titanPhase } from "../engine/patrol";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  HEIGHT,
  MAX_STEPS_PER_FRAME,
  SLOT_RADIUS,
  STEP_MS,
  WIDTH,
} from "../constants";
import { getCharacter } from "../data/characters";
import { playMusic, playSfx, stopMusic } from "../audio";
import { createBattleSoundTracker } from "../battleSounds";
import { ENEMIES, getEnemy } from "../data/enemies";
import { getEarlyStartBonus } from "../engine/economy";
import { previewWave } from "../engine/waves";
import { celebrateClear } from "../render/celebrate";
import type { RunOutcome } from "../engine/progress";
import {
  compileLevel,
  canCastTeamUltimate,
  canUseSyrup,
  createBattle,
  getUltimateStatus,
  stepSimulation,
  type CompiledLevel,
} from "../engine/simulation";
import {
  restoreBattle,
  snapshotBattle,
  type BattleSnapshot,
} from "../engine/snapshot";
import { getPathEntries } from "../render/pathMarkers";
import { battleArt, sceneUrl } from "../render/battleArt";
import { renderBattle, type ViewState } from "../render/renderer";
import { preloadSprites } from "../render/sprites";
import type {
  BattleState,
  EnemyKind,
  Command,
  LevelSpec,
  LiveTower,
  TowerCharacter,
} from "../types";
import type { AudioControls } from "../useAudioSettings";
import { ExitConfirmDialog } from "./ExitConfirmDialog";
import { WaveScout, type ScoutPlan } from "./WaveScout";
import { BattleGuide } from "./BattleGuide";
import { Hud } from "./Hud";
import { ResultDialog } from "./ResultDialog";
import { adjacentSlot } from "./slotNavigation";
import { RedeployBar } from "./RedeployBar";
import { TowerPanel } from "./TowerPanel";
import { UltimateBar } from "./UltimateBar";
import { T } from "../../../common/T";
import { levelNameKey } from "./names";
import { FOCUS_RING_SCOPE } from "./a11y";
import type { RunRewardSummary } from "./rewards";
import { RotateNotice } from "./RotateNotice";
import { PrepHint, TutorialSlotRings } from "./TutorialBanner";
import { useBattleTutorial } from "./useBattleTutorial";

type TowerSummary = Pick<
  LiveTower,
  "slotId" | "characterId" | "level" | "spec" | "paid" | "targeting" | "mastery"
>;

/**
 * React 這一層只看得到這份快照。
 *
 * 戰鬥狀態是被模擬迴圈就地改動的可變物件，直接在 render 裡讀它會讀到隨機時間
 * 點的中間值；所以每幀從它抽一份不可變快照出來，React 只依這份快照重繪。
 */
export type HudSnapshot = {
  remaining?: Counts;
  incoming?: ReturnType<typeof nextArrival>;
  danger?: number;
  targets?: number;
  deviceUsed?: boolean;
  castSeconds?: number;
  notice?: "interrupted" | "cast";
  oven?: "waiting" | "ready" | "used";
  regroup?: number;
  bashSeconds?: number;
  slamSeconds?: number;
  response?: "dodged" | "interrupted" | null;
  titanHp?: number;
  titanStage?: 1 | 2 | 3;
  phase: BattleState["phase"];
  waveNumber: number;
  waveCount: number;
  cakes: number;
  maxCakes: number;
  frosting: number;
  prepSeconds: number;
  earlyBonus: number;
  kills: number;
  speed: 1 | 2;
  towers: TowerSummary[];
  /** 每個上場角色的絕招充能（0–1）。畫面底下的絕招列直接讀這個。 */
  ultimateCharge: Record<string, number>;
  /** 隊伍大絕招充能（0–1） */
  teamCharge: number;
  /** 場上有沒有怪。需要對象的絕招在沒有怪時按不下去。 */
  hasEnemies: boolean;
  syrup: "waiting" | "ready" | "used";
};

function CaptainBadge({ kills, onOpen }: { kills: number; onOpen: () => void }) {
  const { t } = useLanguage();
  const rank = captainStats(kills);
  const info = t("defenders.hero.stats", {
    damage: rank.damage, time: rank.interval / 1000, n: rank.capacity,
  });
  return (
    <button type="button" aria-label={t("defenders.hero.title") + " · Lv." + rank.level} aria-haspopup="dialog" onClick={onOpen} className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-white/80 px-2 text-[11px] leading-tight shadow-sm hover:bg-white" title={t("defenders.hero.help") + " · " + info}>
      <img src={CAPTAIN} alt="" className="size-9 object-contain" />
      <span>
        <strong>Lv.{rank.level}</strong>
        <span className="block text-teal-800">{rank.next ? `${kills}/${rank.next} XP` : t("defenders.skill.cap")}</span>
        <span className="sr-only">{info}</span>
      </span>
    </button>
  );
}

function PatrolHint({ hud, elite }: { hud: HudSnapshot; elite?: boolean }) {
  if (hud.regroup) return <><T k="defenders.elite.down" /> {hud.regroup}s</>;
  if (hud.slamSeconds) {
    return (
      <strong className="text-rose-800">
        <T k="defenders.elite.dodge" /> {hud.slamSeconds}s
        {hud.syrup === "ready" && <T k="defenders.elite.interrupt" />}
      </strong>
    );
  }
  if (hud.response) {
    return <strong className="text-teal-800"><T k={`defenders.elite.${hud.response}`} /></strong>;
  }
  if (elite && hud.phase === "prep") {
    if (hud.waveNumber === 2) return <T k="defenders.elite.escort" />;
    if ([6, 8].includes(hud.waveNumber)) return <T k="defenders.elite.haste" />;
  }
  if (elite && hud.waveNumber === 10) return <T k="defenders.elite.counter" />;
  return <T k="defenders.elite.rally" params={{ n: captainStats(hud.kills).capacity }} />;
}

function snapshotOf(state: BattleState, level: LevelSpec): HudSnapshot {
  const event = state.encounter;
  let targets = 0;
  let danger = 0;
  for (const enemy of state.enemies) {
    if (event && !event.used && inDevice(event, enemy)) targets++;
    if (nearCounter(enemy)) danger++;
  }
  const titan = level.elite ? state.enemies.find((e) => e.kind === "cake-titan") : undefined;
  return {
    incoming: nextArrival(state),
    remaining: state.phase === "wave" ? remainingCounts(state) : undefined,
    targets,
    danger,
    bashSeconds: Math.ceil((state.patrol?.bashMs ?? 0) / 1000),
    deviceUsed: event?.used,
    castSeconds: Math.ceil((event?.remaining ?? 0) / 1000),
    notice: event?.noticeMs ? event.interrupted ? "interrupted" : "cast" : undefined,
    oven: !level.elite || !state.patrol ? undefined : state.patrol.ovenUsed ? "used"
      : state.enemies.some(inOvenRange) ? "ready" : "waiting",
    regroup: Math.ceil((state.patrol?.respawnMs ?? 0) / 1000),
    response: state.patrol?.response,
    slamSeconds: Math.ceil((state.patrol?.slam?.remaining ?? 0) / 1000),
    titanHp: titan && Math.ceil(titan.hp / titan.maxHp * 100),
    titanStage: titan && titanPhase(titan),
    phase: state.phase,
    waveNumber: state.waveIndex + 1,
    waveCount: level.waves.length,
    cakes: state.cakes,
    maxCakes: state.maxCakes,
    frosting: Math.floor(state.frosting),
    earlyBonus: getEarlyStartBonus(state.prepMs),
    prepSeconds: Math.max(0, Math.ceil(state.prepMs / 1000)),
    kills: state.kills,
    speed: state.speed,
    towers: state.towers.map((tower) => ({
      slotId: tower.slotId,
      characterId: tower.characterId,
      level: tower.level,
      spec: tower.spec,
      paid: tower.paid,
      mastery: tower.mastery,
      targeting: tower.targeting,
    })),
    ultimateCharge: { ...state.ultimateCharge },
    teamCharge: state.teamCharge,
    syrup: state.syrupUsed ? "used" : canUseSyrup(state) ? "ready" : "waiting",
    hasEnemies: state.enemies.length > 0,
  };
}

function sameSnapshot(a: HudSnapshot, b: HudSnapshot): boolean {
  return (
    sameCounts(a.remaining, b.remaining) &&
    a.incoming?.seconds === b.incoming?.seconds &&
    a.incoming?.entrance === b.incoming?.entrance &&
    a.incoming?.kind === b.incoming?.kind &&
    a.danger === b.danger &&
    a.bashSeconds === b.bashSeconds &&
    a.targets === b.targets &&
    a.deviceUsed === b.deviceUsed &&
    a.castSeconds === b.castSeconds &&
    a.notice === b.notice &&
    a.oven === b.oven &&
    a.regroup === b.regroup &&
    a.slamSeconds === b.slamSeconds &&
    a.response === b.response &&
    a.titanHp === b.titanHp &&
    a.titanStage === b.titanStage &&
    a.phase === b.phase &&
    a.syrup === b.syrup &&
    a.waveNumber === b.waveNumber &&
    a.cakes === b.cakes &&
    a.frosting === b.frosting &&
    a.earlyBonus === b.earlyBonus &&
    a.prepSeconds === b.prepSeconds &&
    a.kills === b.kills &&
    a.speed === b.speed &&
    a.hasEnemies === b.hasEnemies &&
    a.towers.length === b.towers.length &&
    // 充能每幀都在動，但畫面只需要更新到能看出進度就好——切成 20 段比對，
    // 不然這條快照比對永遠不相等，等於每幀都重繪整個 React 樹。
    sameCharge(a.ultimateCharge, b.ultimateCharge) &&
    // 隊伍充能只在放絕招的瞬間跳一格，理論上不需要分段；照 20 段切齊只是保險。
    Math.floor(a.teamCharge * 20) === Math.floor(b.teamCharge * 20) &&
    a.towers.every((tower, index) => {
      const other = b.towers[index];
      return (
        tower.slotId === other.slotId &&
        tower.characterId === other.characterId &&
        tower.level === other.level &&
        tower.spec === other.spec &&
        tower.paid === other.paid &&
        tower.mastery === other.mastery &&
        tower.targeting === other.targeting
      );
    })
  );
}

function sameCharge(
  a: Record<string, number>,
  b: Record<string, number>,
): boolean {
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  const step = (value: number) => Math.floor((value ?? 0) * 20);
  return [...ids].every((id) => step(a[id]) === step(b[id]));
}

/** 這一波有沒有 Boss；用來決定要放哪一首曲子。 */
function isBossWave(level: LevelSpec, waveIndex: number): boolean {
  const wave = level.waves[waveIndex];
  if (!wave) return false;
  return previewWave(wave).some((entry) => getEnemy(entry.kind).boss === true);
}

type Props = {
  level: LevelSpec;
  availableCharacters: TowerCharacter[];
  audio: AudioControls;
  /** 這一場賺到的扭蛋代幣，結算頁顯示用 */
  coinsEarned: number;
  isSettling: boolean;
  settlementError: ReactNode;
  /** 兩份獎勵在這一場之後的狀態，結算頁的明細用 */
  reward?: RunRewardSummary;
  /** 這一場要不要帶新手教學（第一關、還沒看過的人） */
  showTutorial?: boolean;
  /** 教學看完或跳過 */
  onTutorialDone?: () => void;
  /** 重新載入前存下的快照；有的話從那一波的準備階段接著打（先暫停） */
  resumeFrom?: BattleSnapshot | null;
  /**
   * 存檔點：每一波開打前（以及準備階段動過塔之後）給一份快照，
   * 打完那一刻給 null 表示「這一場沒有東西可以接了」。
   */
  onCheckpoint?: (snapshot: BattleSnapshot | null) => void;
  onExit: () => void;
  onRetry: () => void;
  onFinished: (outcome: RunOutcome) => void;
};

/**
 * 一場戰鬥。呼叫端用 key 綁定「關卡 + 難度 + 第幾次重試」，換一場就整個重建，
 * 所以這裡不需要處理 props 中途變動的情況。
 */
export function BattleScreen({
  level,
  availableCharacters,
  audio,
  coinsEarned,
  isSettling,
  settlementError,
  reward,
  showTutorial = false,
  onTutorialDone,
  resumeFrom = null,
  onCheckpoint,
  onExit,
  onRetry,
  onFinished,
}: Props) {
  const { t } = useLanguage();
  const arenaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const compiled = useMemo<CompiledLevel>(() => compileLevel(level), [level]);

  // 可變的模擬狀態。放在 state 而不是 ref，是為了能在初始化時算出第一份快照；
  // 之後的變動一律由迴圈搬進 hud，不靠 React 重繪。
  // 快照套不上這張地圖（restoreBattle 回 null）就當作沒有，照常開新的一場。
  const [resumed] = useState<BattleState | null>(() =>
    resumeFrom ? restoreBattle(resumeFrom, compiled) : null,
  );
  const [battle] = useState<BattleState>(
    () => resumed ?? createBattle(compiled, 1),
  );
  const [hud, setHud] = useState<HudSnapshot>(() =>
    snapshotOf(battle, level),
  );
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  // 接回來的戰鬥先停著：小孩可能還沒回到螢幕前，不能一載入就開始倒數。
  const [heroOpen, setHeroOpen] = useState(false);
  const [guide, setGuide] = useState<EnemyKind | "basics" | "scout" | null>(null);
  const [paused, setPaused] = useState(resumed !== null);
  const [resumeNotice, setResumeNotice] = useState(resumed !== null);
  // 戰鬥中按返回鍵先問一句；問的期間模擬停住。
  const [confirmingExit, setConfirmingExit] = useState(false);
  const [plan, setPlan] = useState<ScoutPlan | null>(null);
  const [movingFrom, setMovingFrom] = useState<string | null>(null);
  const moving = hud.phase === "prep" && hud.towers.find(tower => tower.slotId === movingFrom);
  const [cursorId, setCursorId] = useState<string | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [previewCharacterId, setPreviewPetId] = useState<string | null>(null);
  // 畫布實際的縮放倍率；直放的手機上小到塔位點不到時，用它決定要不要請玩家轉橫。
  const [stageScale, setStageScale] = useState(0);

  const commandQueue = useRef<Command[]>([]);
  const teachingPrep = useRef(showTutorial);
  const pausedRef = useRef(false);
  const onFinishedRef = useRef(onFinished);
  const onCheckpointRef = useRef(onCheckpoint);
  const squadIdsRef = useRef<string[]>([]);
  useEffect(() => {
    onCheckpointRef.current = onCheckpoint;
    squadIdsRef.current = availableCharacters.map((character) => character.id);
  }, [onCheckpoint, availableCharacters]);
  // 結算是每場只能發生一次的事件。即使 React 因為 props 變動重建 rAF effect，
  // 也不能重新發獎勵、音效或彩帶；這個 ref 的生命週期跟整場 BattleScreen 一致。
  const reportedRef = useRef(false);
  // 迴圈在結算、特效淡完之後會停；畫布被重設大小（內容會被清空）時用它補畫一幀。
  const wakeLoopRef = useRef<() => void>(() => {});
  const viewRef = useRef<ViewState>({
    selectedSlotId: null,
    hoveredSlotId: null,
    previewCharacterId: null,
  });

  // 這一關會用到的角色圖先排進載入佇列，免得放塔的當下才開始抓圖。
  useEffect(() => {
    preloadSprites([
      ...battleArt(level),
      ...availableCharacters.map((character) => character.sprite),
      ...Object.values(ENEMIES).flatMap((enemy) => enemy.sprite ?? []),
    ]);
  }, [availableCharacters, level]);

  useEffect(() => {
    viewRef.current.movingFrom = movingFrom;
    viewRef.current.scoutRoute = plan?.route;
    viewRef.current.selectedSlotId = selectedSlotId;
    viewRef.current.previewCharacterId = previewCharacterId;
  }, [selectedSlotId, previewCharacterId, plan, movingFrom]);

  useEffect(() => {
    if (plan) {
      stageRef.current?.querySelector<HTMLButtonElement>(".td-candidate[aria-pressed=true]")?.focus({ preventScroll: true });
    }
  }, [plan]);

  // 迴圈跑在 rAF 裡，不能靠 props 重新綁定；用 ref 把暫停狀態遞進去。
  // 離開確認視窗開著也算暫停——怪不能趁小孩在想的時候繼續偷蛋糕。
  useEffect(() => {
    pausedRef.current = paused || confirmingExit || heroOpen || guide !== null || !!moving;
  }, [paused, confirmingExit, guide, heroOpen, moving]);

  // 使用者要求減少動態時，畫布裡的閃白與大範圍閃光也要收斂（見 ViewState）。
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;

    const apply = () => {
      viewRef.current.reducedMotion = query.matches;
    };
    apply();
    query.addEventListener?.("change", apply);
    return () => query.removeEventListener?.("change", apply);
  }, []);

  // rAF 迴圈不應因呼叫端換了一個 inline callback 就拆掉重建；迴圈只在真正結算
  // 時讀最新版本即可。
  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);

  // 哪些角色已經站上塔位；沒上場的角色在絕招列裡是灰的。
  const placedCharacterIds = useMemo(
    () => new Set(hud.towers.map((tower) => tower.characterId)),
    [hud.towers],
  );

  const enqueue = useCallback((command: Command) => {
    commandQueue.current.push(command);
  }, []);

  // 進關卡就放戰鬥音樂，離開畫面停掉；波次之間的換曲在主迴圈裡處理。
  useEffect(() => {
    playMusic(isBossWave(level, 0) ? "boss" : "battle");
    return () => stopMusic();
  }, [level]);

  // 依容器大小等比縮放 canvas（letterbox）；模擬與繪製維持 WIDTH×HEIGHT 邏輯座標。
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const resize = () => {
      const available = stage.getBoundingClientRect();
      const scale = Math.min(available.width / WIDTH, available.height / HEIGHT);
      setStageScale(scale);
      const displayW = Math.max(1, WIDTH * scale);
      const displayH = Math.max(1, HEIGHT * scale);
      const dpr = window.devicePixelRatio || 1;

      canvas.style.width = `${displayW}px`;
      canvas.style.height = `${displayH}px`;
      canvas.width = Math.round(displayW * dpr);
      canvas.height = Math.round(displayH * dpr);

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
      }
      // 改寬高會清空畫布；迴圈如果已經停了，叫它補畫一幀。
      wakeLoopRef.current();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    window.addEventListener("resize", resize);

    // devicePixelRatio 變了（把視窗拖到另一個螢幕、瀏覽器縮放）不會觸發 resize。
    // 這種 media query 只對「現在這個倍率」成立，所以每變一次就要重新註冊。
    let dprQuery: MediaQueryList | null = null;
    const onDprChange = () => {
      resize();
      watchDpr();
    };
    const watchDpr = () => {
      dprQuery?.removeEventListener?.("change", onDprChange);
      dprQuery =
        window.matchMedia?.(
          `(resolution: ${window.devicePixelRatio || 1}dppx)`,
        ) ?? null;
      dprQuery?.addEventListener?.("change", onDprChange);
    };
    watchDpr();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      dprQuery?.removeEventListener?.("change", onDprChange);
    };
  }, []);

  // 主迴圈：固定 timestep 前進模擬，rAF 只決定要補幾步 + 畫圖。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // loop 是函式宣告，TypeScript 不會把上面的 null 檢查帶進去。
    const surface: HTMLCanvasElement = canvas;
    let frame = 0;
    let previous = performance.now();
    let accumulator = 0;
    // 音效靠比對前後幀的狀態觸發——模擬層不知道有喇叭這回事，也不該知道。
    let lastPhase = battle.phase;
    let lastCakes = battle.cakes;
    // 存檔點只在「進入準備階段」與「準備階段動過塔」時寫，不是每幀。
    // 一開場（或接回來）先寫一次，這樣第一波還沒打就重新載入也接得回來。
    let checkpointDue = true;
    // 塔開火、怪被打倒、Boss 登場的聲音：每幀比對狀態觸發（見 battleSounds.ts）。
    const sounds = createBattleSoundTracker();
    let running = false;

    const schedule = () => {
      running = true;
      frame = requestAnimationFrame(loop);
    };

    function loop(now: number) {
      running = false;

      // 分頁切回來時 elapsed 會很大，夾住避免一次補上千步。
      const elapsed = Math.min(250, now - previous);
      previous = now;

      // 第一波教學讓玩家自己開戰。暫停倒數時仍然處理佈塔指令。
      if (pausedRef.current || (teachingPrep.current && battle.waveIndex === 0 && battle.phase === "prep")) {
        // 暫停時時間不走，但指令照樣生效——塔防暫停中還能佈塔是標準做法，
        // 對還在想的小孩尤其重要。dtMs 傳 0 就是「只處理指令，不推進世界」。
        accumulator = 0;
        if (commandQueue.current.length > 0) {
          const commands = commandQueue.current;
          commandQueue.current = [];
          stepSimulation(battle, compiled, commands, 0);
          checkpointDue = true;
        }
      } else {
        accumulator += elapsed * battle.speed;

        let steps = 0;
        while (accumulator >= STEP_MS && steps < MAX_STEPS_PER_FRAME) {
          const commands = commandQueue.current;
          commandQueue.current = [];
          if (commands.length > 0) checkpointDue = true;
          stepSimulation(battle, compiled, commands, STEP_MS);
          accumulator -= STEP_MS;
          steps += 1;
        }
        if (steps === MAX_STEPS_PER_FRAME) accumulator = 0;
      }

      const ctx = surface.getContext("2d");
      if (ctx) {
        renderBattle(ctx, battle, compiled, viewRef.current);
      }
      sounds.update(battle);

      if (battle.cakes < lastCakes) playSfx("cakeLost");
      lastCakes = battle.cakes;

      if (battle.phase === "prep" && (checkpointDue || lastPhase !== "prep")) {
        onCheckpointRef.current?.(
          snapshotBattle(battle, compiled, squadIdsRef.current),
        );
      }
      checkpointDue = false;

      if (battle.phase !== lastPhase) {
        if (battle.phase === "wave") {
          playSfx("waveStart");
          // Boss 波換成比較緊張的曲子。
          playMusic(isBossWave(level, battle.waveIndex) ? "boss" : "battle");
        }
        lastPhase = battle.phase;
      }

      const next = snapshotOf(battle, level);
      setHud((current) => (sameSnapshot(current, next) ? current : next));

      if (
        !reportedRef.current &&
        (battle.phase === "cleared" || battle.phase === "lost")
      ) {
        reportedRef.current = true;
        const result: RunOutcome = {
          phase: battle.phase,
          cakes: battle.cakes,
          maxCakes: battle.maxCakes,
          kills: battle.kills,
          waveIndex: battle.waveIndex,
        };
        setOutcome(result);
        // 先清存檔點再結算：結算之後重新載入不能再接回這一場。
        onCheckpointRef.current?.(null);
        onFinishedRef.current(result);

        stopMusic();
        if (battle.phase === "cleared") {
          playSfx("cleared");
          celebrateClear();
        } else {
          playSfx("lost");
        }
      }

      // 結算完、最後的特效也淡完之後就不必再畫了：結算視窗可以開很久，
      // 不該在它後面每秒空轉 60 幀。
      const settled =
        reportedRef.current &&
        battle.effects.length === 0 &&
        battle.projectiles.length === 0 &&
        battle.beams.length === 0;
      if (!settled) schedule();
    }

    wakeLoopRef.current = () => {
      if (running) return;
      // 停了一陣子才被叫醒：不要把中間那段時間當成要補的模擬時間。
      previous = performance.now();
      schedule();
    };
    schedule();
    return () => {
      wakeLoopRef.current = () => {};
      cancelAnimationFrame(frame);
    };
    // level 是整個 prop 而不是 level.waves.length：迴圈現在也要靠它判斷這一波
    // 是不是 Boss 波。呼叫端用 key 綁定關卡，所以它在元件的生命週期內不會變。
  }, [battle, compiled, level]);

  const toLogicalPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;

    return {
      x: ((clientX - rect.left) / rect.width) * WIDTH,
      y: ((clientY - rect.top) / rect.height) * HEIGHT,
    };
  }, []);

  const slotAt = useCallback(
    (clientX: number, clientY: number): string | null => {
      const point = toLogicalPoint(clientX, clientY);
      if (!point) return null;

      // 觸控時手指比較粗，判定半徑放寬一點。
      let nearest = Math.max(SLOT_RADIUS + 10, 22 / (stageScale || 1));
      let hit: string | null = null;
      for (const slot of compiled.slots) {
        const distance = Math.hypot(slot.x - point.x, slot.y - point.y);
        if (distance <= nearest) {
          nearest = distance;
          hit = slot.id;
        }
      }
      return hit;
    },
    [compiled.slots, toLogicalPoint, stageScale],
  );

  const dragStart = useRef<{ x: number; y: number; id: number } | null>(null);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      event.currentTarget.focus({ preventScroll: true });
      setPlan(null);
      const point = toLogicalPoint(event.clientX, event.clientY);
      const hero = battle.patrol;
      if (hero && point && hero.hp > 0 && !selectedSlotId &&
          Math.hypot(point.x - hero.position.x, point.y - hero.position.y + 15) <= Math.max(40, 22 / (stageScale || 1))) {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragStart.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
        return;
      }
      const slotId = slotAt(event.clientX, event.clientY);
      if (slotId) playSfx("select");
      else if (hero && !selectedSlotId && point) {
        enqueue({ kind: "rally", point });
        playSfx("select");
      }
      if (moving) {
        if (!slotId) setMovingFrom(null);
        setSelectedSlotId(slotId);
      } else {
        setSelectedSlotId(slotId === selectedSlotId ? null : slotId);
      }
      setPreviewPetId(null);
    },
    [slotAt, battle, stageScale, selectedSlotId, toLogicalPoint, enqueue, moving],
  );

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragStart.current;
    if (!start || start.id !== event.pointerId) return;
    dragStart.current = null;
    viewRef.current.dragTarget = null;
    if (Math.hypot(start.x - event.clientX, start.y - event.clientY) < 5) {
      const slot = slotAt(start.x, start.y);
      // 點騎士腳邊也允許短距離微調；保留塔位點擊，詳情由角色頭像開啟。
      if (slot) {
        setSelectedSlotId(slot);
        return;
      }
    }
    const point = toLogicalPoint(event.clientX, event.clientY);
    if (point) {
      enqueue({ kind: "rally", point });
      playSfx("select");
    }
  };

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragStart.current?.id === event.pointerId) {
        const point = toLogicalPoint(event.clientX, event.clientY);
        viewRef.current.dragTarget = point && rallyAt(point);
        viewRef.current.hoveredSlotId = null;
        return;
      }
      viewRef.current.hoveredSlotId = slotAt(event.clientX, event.clientY);
    },
    [slotAt, toLogicalPoint],
  );

  const closePanel = useCallback(() => {
    setMovingFrom(null);
    setSelectedSlotId(null);
    setPlan(null);
    setPreviewPetId(null);
    if (arenaRef.current?.querySelector(".td-panel :focus-visible, .td-move-bar :focus-visible")) {
      canvasRef.current?.focus({ preventScroll: true });
    }
  }, []);

  // 還在打的時候按返回鍵要先確認；已經結算了就直接走，沒有東西會被丟掉。
  const requestExit = useCallback(() => {
    if (outcome || battle.phase === "cleared" || battle.phase === "lost") {
      onExit();
      return;
    }
    setConfirmingExit(true);
  }, [battle, onExit, outcome]);

  const stayInBattle = useCallback(() => setConfirmingExit(false), []);

  const bashInfo = t("defenders.hero.bashInfo", {
    damage: captainStats(hud.kills).damage * BASH_MULTIPLIER,
    stun: BASH_STUN_MS / 1000,
    cooldown: BASH_COOLDOWN_MS / 1000,
  });
  const selectedSlot = selectedSlotId ? compiled.slotById.get(selectedSlotId) : undefined;
  const togglePause = useCallback(() => {
    setResumeNotice(false);
    setPaused((current) => !current);
  }, []);

  useEffect(() => {
    if (outcome || guide || heroOpen || confirmingExit || resumeNotice) return;
    const shortcuts = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.repeat || event.isComposing || event.defaultPrevented) return;
      const arena = arenaRef.current;
      if (!arena || arena.querySelector('[role="dialog"], [aria-expanded="true"]')) return;
      const key = event.key.toLowerCase();
      if (key === "escape" && selectedSlotId) {
        closePanel();
        canvasRef.current?.focus({ preventScroll: true });
        setCursorId(selectedSlotId);
      } else if (key === "v") {
        setGuide("scout");
      } else if (key === " " && !(event.target instanceof HTMLButtonElement && event.target.matches(":focus-visible"))) {
        togglePause();
      } else {
        const buttons = arena.querySelectorAll<HTMLButtonElement>(".td-portraits button");
        const action = key === "q" ? ".td-ice" : key === "w" ? ".td-device" : key === "n" ? ".td-go" : "";
        const target = action ? arena.querySelector<HTMLButtonElement>(action)
          : /^[1-5]$/.test(key) ? buttons[Number(key)] : key === "r" ? buttons[0] : null;
        if (!target || target.disabled) return;
        target.click();
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [closePanel, confirmingExit, guide, heroOpen, outcome, resumeNotice, selectedSlotId, togglePause]);

  const incomingEntry = hud.incoming && !hud.danger && !plan && compiled.paths.length > 1
    ? getPathEntries(compiled)[hud.incoming.entrance - 1]
    : undefined;
  const cursor = cursorId ? compiled.slotById.get(cursorId) : undefined;
  const selectedTower = hud.towers.find(
    (tower) => tower.slotId === selectedSlotId,
  );
  const selectedCharacter = selectedTower ? getCharacter(selectedTower.characterId) : undefined;

  // 新手教學只讀快照、不送指令；步驟與提示圈都在 hook 裡算。
  const tutorial = useBattleTutorial({
    enabled: showTutorial,
    hud,
    selectedSlotId,
    slots: compiled.slots,
    onDone: onTutorialDone,
  });
  const tutorialStep = outcome ? null : tutorial.step;

  useEffect(() => {
    teachingPrep.current = tutorialStep !== null;
  }, [tutorialStep]);

  return (
    <div
      ref={arenaRef}
      onPointerDownCapture={() => setCursorId(null)}
      className={`td-battle group/tutorial relative flex h-full w-full flex-col ${FOCUS_RING_SCOPE}`}
      data-tutorial-step={tutorialStep ?? undefined}
    >
      <Hud
        hud={hud}
        levelName={<T k={level.elite ? "defenders.elite.title" : levelNameKey(level.id)} />}
        nextWave={level.waves[hud.waveNumber - 1]}
        paused={paused}
        audio={audio}
        holdCountdown={!!tutorialStep && hud.waveNumber === 1}
        onGuide={setGuide}
        onScout={() => setGuide("scout")}
        onStartWave={() => {
          if (moving) closePanel();
          enqueue({ kind: "startWave" });
        }}
        onToggleSpeed={() =>
          enqueue({ kind: "setSpeed", multiplier: hud.speed === 1 ? 2 : 1 })
        }
        onTogglePause={togglePause}
        onExit={requestExit}
        exitDisabled={isSettling}
      />

      {resumeNotice && paused && !outcome && (
        <div
          role="status"
          data-testid="resume-notice"
          className="pointer-events-none absolute inset-x-0 top-16 z-30 flex justify-center px-3"
        >
          <div className="td-sheet pointer-events-auto flex max-w-md items-center gap-3 px-4 py-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">
                <T
                  k="defenders.resume.notice"
                  params={{ wave: hud.waveNumber }}
                />
              </p>
              <p className="text-xs leading-snug text-slate-500">
                <T k="defenders.resume.detail" />
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setResumeNotice(false);
                setPaused(false);
              }}
              className="td-primary min-h-11 shrink-0 px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.98]"
            >
              <T k="defenders.resume.continue" />
            </button>
          </div>
        </div>
      )}

      <div className="td-arena" style={{ backgroundImage: `url(${sceneUrl(level)})` }}>
        <div ref={stageRef} className="td-stage">
          {/* 包一層跟畫布一樣大的定位容器，教學的提示圈才能用百分比對到塔位。 */}
          <div className="td-board relative">
            <canvas
              ref={canvasRef}
              tabIndex={0}
              aria-label={t("defenders.field.keyboard")}
              onFocus={event => {
                if (event.currentTarget.matches(":focus-visible")) {
                  setCursorId(selectedSlotId ?? cursorId ?? compiled.slots[0]?.id);
                }
              }}
              onKeyDown={event => {
                if (event.altKey || event.ctrlKey || event.metaKey) return;
                const from = selectedSlot ?? cursor ?? compiled.slots[0];
                if (!from) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (moving) {
                    arenaRef.current?.querySelector<HTMLButtonElement>(".td-move-confirm")?.focus();
                  } else if (selectedSlot) {
                    const panel = stageRef.current?.querySelector(".td-panel");
                    const action = panel?.querySelector<HTMLButtonElement>(
                      ".td-candidate, .td-purchase:not(:disabled):not(.hidden), .td-targets [aria-pressed=true]",
                    );
                    (action ?? panel?.querySelector("button"))?.focus();
                  } else {
                    setCursorId(from.id);
                    setSelectedSlotId(from.id);
                  }
                  return;
                }
                if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
                event.preventDefault();
                const next = cursor || selectedSlot ? adjacentSlot(compiled.slots, from, event.key) : from;
                viewRef.current.hoveredSlotId = null;
                setPlan(null);
                setCursorId(next.id);
                setSelectedSlotId(next.id);
                setPreviewPetId(null);
              }}
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              onLostPointerCapture={(event) => {
                if (dragStart.current?.id !== event.pointerId) return;
                dragStart.current = null;
                viewRef.current.dragTarget = null;
              }}
              onPointerMove={handlePointerMove}
              onPointerLeave={() => { viewRef.current.hoveredSlotId = null; }}
              className="block touch-none"
            />
            {incomingEntry && hud.incoming && (
              <span className="td-entry-flag" aria-hidden="true" style={{
                left: `${incomingEntry.x / WIDTH * 100}%`,
                top: `${Math.max(30, incomingEntry.y - 39) / HEIGHT * 100}%`,
              }}>{hud.incoming.entrance}</span>
            )}
            {moving && [moving.slotId, selectedSlotId].map((id, index) => {
              const spot = id && compiled.slotById.get(id);
              if (!spot || (index === 1 && id === moving.slotId)) return null;
              return <span key={id} className="td-move-spot" data-source={index === 0} aria-hidden="true"
                style={{ left: `${spot.x / WIDTH * 100}%`, top: `${spot.y / HEIGHT * 100}%` }} />;
            })}
            {!moving && cursor && (
              <span
                className="td-slot-cursor"
                data-slot={cursor.id}
                aria-hidden="true"
                style={{ left: `${cursor.x / WIDTH * 100}%`, top: `${cursor.y / HEIGHT * 100}%` }}
              />
            )}
            <span className="sr-only" role="status">
              {cursor && t("defenders.field.slot", { n: compiled.slots.indexOf(cursor) + 1 })}
            </span>
            {tutorialStep && (
              <TutorialSlotRings tutorial={tutorial} slots={compiled.slots} />
            )}
          </div>
          {selectedSlotId && !outcome && !moving && (
            <TowerPanel
              key={selectedSlotId}
              scoutWave={plan?.wave}
              threats={plan ? [plan.kind] : hud.remaining
                ? (Object.keys(hud.remaining) as EnemyKind[]).filter(kind => hud.remaining?.[kind])
                : previewWave(level.waves[hud.waveNumber - 1]).map((entry) => entry.kind)}
              offset={selectedSlot && {
                x: (selectedSlot.x - WIDTH / 2) * stageScale,
                y: (selectedSlot.y - HEIGHT / 2) * stageScale,
                clearance: SLOT_RADIUS * stageScale + 16,
              }}
              rangeBonus={compiled.rangeBonusBySlot.get(selectedSlotId)}
              tower={selectedTower}
              pet={selectedCharacter}
              frosting={hud.frosting}
              availableCharacters={availableCharacters}
              fieldTowers={hud.towers}
              previewCharacterId={previewCharacterId}
              onPreviewCharacter={setPreviewPetId}
              onPlace={(characterId) => {
                playSfx("place");
                enqueue({ kind: "placeTower", slotId: selectedSlotId, characterId });
                closePanel();
              }}
              onLearn={(track) => {
                playSfx("upgrade");
                enqueue({ kind: "learn", slotId: selectedSlotId, track });
              }}
              onUpgrade={(spec) => {
                playSfx("upgrade");
                enqueue({ kind: "upgradeTower", slotId: selectedSlotId, spec });
              }}
              onRedeploy={hud.phase === "prep" ? () => {
                setMovingFrom(selectedSlotId);
                setPlan(null);
                canvasRef.current?.focus({ preventScroll: true });
              } : undefined}
              onSell={() => {
                playSfx("sell");
                enqueue({ kind: "sellTower", slotId: selectedSlotId });
                closePanel();
              }}
              onSetTargeting={(mode) =>
                enqueue({ kind: "setTargeting", slotId: selectedSlotId, mode })
              }
              onClose={closePanel}
            />
          )}
        </div>

        {moving && selectedSlotId && (
          <RedeployBar level={compiled} source={moving} target={selectedTower}
            destination={selectedSlotId} frosting={hud.frosting} onCancel={closePanel}
            onConfirm={() => {
              enqueue({ kind: "redeploy", from: moving.slotId, to: selectedSlotId });
              playSfx("place");
              closePanel();
            }} />
        )}
        <footer className="td-dock" hidden={!!moving}>
          <h3 className="td-dock-title"><T k="defenders.field.powers" /></h3>
          <div className="td-ice-slot">
            <button type="button" className={`td-power td-ice ${tutorialStep ? "invisible" : ""}`}
              disabled={hud.syrup !== "ready" || !!outcome}
              title={t("defenders.guide.syrup")} onClick={() => {
                if (canUseSyrup(battle)) playSfx("ultimate");
                enqueue({ kind: "syrup" });
              }}>
              <BattleIcon icon="ice" />
              <span><T k="defenders.guide.cast" /><small>{hud.syrup === "used" ? t("defenders.guide.used") : "−50% · 3s"}</small></span>
              <kbd>Q</kbd>
            </button>
            {tutorialStep && <PrepHint tutorial={tutorial} />}
          </div>
          {level.chapter && <ChapterBar chapter={level.chapter} hud={hud} trigger={() => {
            enqueue({ kind: "triggerDevice" });
            playSfx("ultimate");
          }} />}
          {level.elite && (
            <button type="button" className="td-power td-device td-oven" title={t("defenders.elite.oven")} disabled={hud.oven !== "ready"}
              onClick={() => { enqueue({ kind: "oven" }); playSfx("ultimate"); }}>
              <DeviceIcon id="oven" />
              <span><T k="defenders.elite.oven" /><small><T k={hud.oven === "used" ? "defenders.elite.used" : "defenders.elite.ready"} /></small></span>
              <kbd>W</kbd>
            </button>
          )}
          {level.captainStart && (
            <div className="td-readout td-hero" data-event={!!(hud.notice || hud.regroup || hud.titanStage || hud.response)} data-warning={!!hud.slamSeconds || !!hud.castSeconds}>
              <div className="td-hero-tools">
                <CaptainBadge kills={hud.kills} onOpen={() => setHeroOpen(true)} />
                <div className="td-bash" data-ready={!hud.regroup && !hud.bashSeconds} title={bashInfo}>
                  <Shield size={18} fill="currentColor" aria-hidden="true" />
                  <span><T k="defenders.hero.bash" /></span>
                  <small>{hud.regroup || hud.bashSeconds ? `${hud.regroup || hud.bashSeconds}s` : t("defenders.hero.auto")}</small>
                </div>
              </div>
              <div role="status">
                {hud.titanStage && <div className="text-amber-200">
                  <T k={`defenders.elite.phase${hud.titanStage}`} /> {hud.titanHp}%
                  <progress className="block h-1.5 w-full accent-rose-500" value={hud.titanHp} max={100} />
                </div>}
                {level.chapter && (!hud.regroup || hud.castSeconds || hud.notice) ? (
                  <ChapterStatus chapter={level.chapter} hud={hud} />
                ) : <PatrolHint hud={hud} elite={level.elite} />}
              </div>
            </div>
          )}
          <h3 className="td-dock-title td-team-title"><T k="defenders.field.team" /></h3>
          {!outcome && (
            <UltimateBar
              squad={availableCharacters}
              placed={placedCharacterIds}
              charge={hud.ultimateCharge}
              teamCharge={hud.teamCharge}
              hasEnemies={hud.hasEnemies}
              onCast={(characterId) => {
                // 按鈕亮不亮看的是上一幀的畫面；真的放得出去才出聲。
                if (getUltimateStatus(battle, characterId) === "ready") {
                  playSfx("ultimate");
                }
                enqueue({ kind: "castUltimate", characterId });
              }}
              onCastTeam={() => {
                if (canCastTeamUltimate(battle)) playSfx("teamUltimate");
                enqueue({ kind: "castTeamUltimate" });
              }}
            />
          )}
        </footer>
      </div>

      {heroOpen && !outcome && (
        <Popup titleKey="defenders.hero.title" subtitle={<T k="defenders.hero.help" />}
          panelClassName="max-w-md" onClose={() => setHeroOpen(false)}>
          <div className="flex items-center gap-3">
            <img src={CAPTAIN} className="size-16 object-contain" alt="" />
            <strong><T k="defenders.hero.xp" /> · {hud.kills} XP</strong>
          </div>
          <div className="mt-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">
            <strong><T k="defenders.hero.bash" /> · <T k="defenders.hero.auto" /></strong>
            <p>{bashInfo}</p>
            <p className="mt-2"><T k="defenders.hero.move" /></p>
          </div>
          <ol className="mt-3 space-y-2">
            {CAPTAIN_RANKS.map((rank, i) => (
              <li key={rank.level} className={`rounded-xl p-3 text-sm ${rank.level === captainStats(hud.kills).level ? "bg-teal-100 text-teal-900" : "bg-[#fff7e0] text-slate-700"}`}>
                <strong>Lv.{rank.level} · {CAPTAIN_RANKS[i - 1]?.next ?? 0} XP</strong>
                <p><T k="defenders.hero.stats" params={{ damage: rank.damage, time: rank.interval / 1000, n: rank.capacity }} /></p>
              </li>
            ))}
          </ol>
        </Popup>
      )}

      {guide === "scout" && !outcome && (
        <WaveScout level={compiled} hud={hud} squad={availableCharacters}
          onClose={() => setGuide(null)}
          onPreview={(slotId, petId, plan) => {
            setMovingFrom(null);
            setPlan(plan);
            setGuide(null);
            setSelectedSlotId(slotId);
            setPreviewPetId(petId);
            setCursorId(slotId);
          }}
        />
      )}

      {guide && guide !== "scout" && !outcome && (
        <BattleGuide initial={guide} squad={availableCharacters} onClose={() => setGuide(null)} />
      )}

      {!heroOpen && !guide && !outcome && !confirmingExit && <RotateNotice scale={stageScale} />}

      {confirmingExit && !outcome && (
        <ExitConfirmDialog onStay={stayInBattle} onLeave={onExit} />
      )}

      {outcome && (
        <ResultDialog
          outcome={outcome}
          finalBreach={battle.finalBreach}
          report={level.elite ? { towers: battle.towers, frosting: hud.frosting } : undefined}
          coinsEarned={coinsEarned}
          reward={reward}
          isSettling={isSettling}
          settlementError={settlementError}
          totalWaves={level.waves.length}
          onRetry={onRetry}
          onExit={onExit}
        />
      )}
    </div>
  );
}
