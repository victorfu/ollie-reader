import { useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CakeSlice,
  Coins,
  GraduationCap,
  Lock,
  LogIn,
  Star,
  X,
} from "lucide-react";
import { LEVELS } from "../data/levels";
import { planSlots } from "../data/slotPlanner";
import { CHARACTERS } from "../data/characters";
import type { TowerCharacter } from "../types";
import { isLevelUnlocked, nextPlayableLevelId } from "../data/unlocks";
import { previewWave } from "../engine/waves";
import { playSfx } from "../audio";
import type { Stars } from "../engine/progress";
import type { SyncStatus } from "../storage";
import type { AudioControls } from "../useAudioSettings";
import { AudioButton } from "./AudioControls";
import { BattleGuide } from "./BattleGuide";
import { ENEMIES } from "../data/enemies";
import { CharacterDex } from "./CharacterDex";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import { HintText } from "../../../common/HintText";
import {
  msg,
  translate,
  type Language,
  type MessageKey,
} from "../../../../i18n/translate";
import { enemyNameKey, levelNameKey } from "./names";
import { FOCUS_RING_SCOPE } from "./a11y";
import type { EnemyKind } from "../types";

const ACTUAL_SLOT_COUNTS = new Map(
  LEVELS.map((level) => [
    level.id,
    planSlots(level.paths, level.slotPlan).length,
  ]),
);

type Props = {
  levelStars: Record<string, Stars>;
  /** 每關撐到過的最遠波次，還沒通關的關卡拿來顯示紀錄 */
  bestWave: Record<string, number>;
  availableCharacters: TowerCharacter[];
  syncStatus: SyncStatus;
  isSignedIn: boolean;
  audio: AudioControls;
  /** 訪客有多少代幣在等登入（星數達成但還沒入帳）。有登入時不顯示。 */
  guestCoinsPending?: number;
  /** 剛登入時，訪客進度換到的代幣數；0 或沒給就不顯示。 */
  guestCredit?: number;
  onDismissGuestCredit?: () => void;
  /** 新手教學看過了沒；看過才給「重看」 */
  tutorialDone?: boolean;
  /** 把教學重設成沒看過，下次進第一關會再教一次 */
  onReplayTutorial?: () => void;
  onStart: (levelId: string) => void;
  onExit?: () => void;
};

/**
 * 闖關路線。
 *
 * 版面分兩欄：左邊是不會動的控制欄（招牌、進度、難度），右邊只放路線。
 * 之前全部疊成一直欄置中，光招牌加難度就吃掉整個第一屏，要捲一下才看得到
 * 第一關；把它們挪到側欄之後，路線從畫面最上面就開始，也順便把寬螢幕左右
 * 兩片空白用掉。窄螢幕（md 以下）自動退回上下堆疊，側欄變成一條矮工具列。
 *
 * 關卡仍然刻意做成一條由上往下的線而不是一整片卡片牆——十二張圖攤開來讓人
 * 隨便挑，看起來就像十二個獨立的小遊戲；串成一條路才會讓人想「再過一關」。
 * 每張卡固定兩行（標題列 + 資訊列），節奏一致，捲起來也短很多。
 * 開放規則本身在 data/unlocks.ts，這裡只負責畫。
 */
export function TitleScreen({
  levelStars,
  bestWave,
  availableCharacters,
  syncStatus,
  isSignedIn,
  audio,
  guestCoinsPending = 0,
  guestCredit = 0,
  onDismissGuestCredit,
  tutorialDone = false,
  onReplayTutorial,
  onStart,
  onExit,
}: Props) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [dexOpen, setDexOpen] = useState(false);
  // 按下「重看」之後按鈕會消失，留一句話說明教學會在哪裡出現。
  const [tutorialArmed, setTutorialArmed] = useState(false);
  const { t, tZh, language, showHints } = useLanguage();
  const nextLevelId = nextPlayableLevelId(levelStars);
  const clearedCount = LEVELS.filter(
    (level) => (levelStars[level.id] ?? 0) > 0,
  ).length;
  const availableIds = useMemo(
    () => availableCharacters.map((character) => character.id),
    [availableCharacters],
  );

  return (
    <div
      className={`relative flex h-screen w-full flex-col overflow-y-auto md:flex-row md:overflow-hidden ${FOCUS_RING_SCOPE}`}
      style={{
        background:
          "radial-gradient(circle at 18% 18%, rgba(255,200,224,0.55), transparent 42%), radial-gradient(circle at 82% 12%, rgba(198,222,255,0.5), transparent 38%), radial-gradient(circle at 50% 100%, rgba(255,232,196,0.6), transparent 45%), #fff7fb",
      }}
    >
      <aside className="flex shrink-0 flex-col gap-2.5 px-4 pb-1.5 pt-3 md:h-screen md:w-[17rem] md:gap-4 md:overflow-y-auto md:border-r md:border-black/5 md:bg-white/40 md:px-5 md:py-5 md:backdrop-blur-xl lg:w-[19rem]">
        {/* 離開、圖鑑、聲音收成同一列。之前三顆都是絕對定位，行動版還得留一段上緣空白閃開它們。 */}
        <div
          className={`flex items-center gap-2 ${onExit ? "justify-between" : "justify-end"}`}
        >
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-white/90 px-3.5 text-sm font-semibold text-slate-900 shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
              <T k="defenders.title.backToGames" />
            </button>
          )}
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playSfx("select");
                setDexOpen(true);
              }}
              aria-haspopup="dialog"
              aria-expanded={dexOpen}
              aria-label={t("defenders.title.dexLabel", {
                collected: availableIds.length,
                total: CHARACTERS.length,
              })}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-[10px] border border-black/5 bg-white px-3 text-[#ff6f9f] shadow-sm transition hover:bg-slate-50"
            >
              <BookOpen size={18} strokeWidth={2} aria-hidden="true" />
            </button>
            <AudioButton {...audio} align="right" />
          </span>
        </div>

        <div>
          {/* 英文介面的標題本身就是英文名，這行小字只在中文介面出現，免得重複。 */}
          {language === "zh-TW" && (
            <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-slate-500">
              Sweetheart Defenders
            </p>
          )}
          <h1 className="mt-0.5 flex items-center gap-1.5 text-2xl font-semibold tracking-tight text-slate-900 lg:text-[1.75rem]">
            <CakeSlice
              size={26}
              strokeWidth={1.5}
              className="shrink-0 text-[#ff6f9f]"
              aria-hidden="true"
            />
            <T k="defenders.title" />
          </h1>
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">
              <T k="defenders.title.progress" />
            </span>
            <span className="text-xs font-semibold tabular-nums text-slate-700">
              {clearedCount} / {LEVELS.length}
            </span>
          </div>
          {/* 同一份進度多給一個一眼可讀的長度，沒有多佔一列。 */}
          <div
            aria-hidden="true"
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/75"
          >
            <div
              className="h-full rounded-full bg-[#ff6f9f] transition-[width] duration-500"
              style={{ width: `${(clearedCount / LEVELS.length) * 100}%` }}
            />
          </div>
          <SyncBadge status={syncStatus} isSignedIn={isSignedIn} />
        </div>

        {/* 訪客拿不到扭蛋代幣，以前完全沒講；登入後才會一次補發。 */}
        {!isSignedIn && (
          <p className="flex items-start gap-1.5 rounded-[10px] border border-black/5 bg-sky-50/80 px-2.5 py-2 text-xs font-medium leading-snug text-sky-800">
            <LogIn
              size={14}
              strokeWidth={2}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <span>
              {guestCoinsPending > 0 ? (
                <T
                  k="defenders.guest.titlePending"
                  params={{ coins: guestCoinsPending }}
                />
              ) : (
                <T k="defenders.guest.titleHint" />
              )}
            </span>
          </p>
        )}

        {guestCredit > 0 && (
          <div
            role="status"
            data-testid="guest-credit"
            className="flex items-center gap-1.5 rounded-[10px] border border-black/5 bg-emerald-50/90 py-1 pl-2.5 pr-1 text-xs font-medium leading-snug text-emerald-800"
          >
            <Coins
              size={14}
              strokeWidth={2}
              aria-hidden="true"
              className="shrink-0"
            />
            <span className="flex-1">
              <T k="defenders.guest.credited" params={{ coins: guestCredit }} />
            </span>
            {onDismissGuestCredit && (
              <button
                type="button"
                onClick={onDismissGuestCredit}
                aria-label={t("defenders.guest.creditedDismiss")}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[8px] text-emerald-700 transition hover:bg-black/5 active:scale-[0.98]"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setGuideOpen(true)}
          className="flex min-h-11 items-center gap-3 rounded-xl border border-violet-100 bg-violet-50 px-3 py-1 text-sm font-bold text-violet-800 shadow-sm transition hover:bg-violet-100"
        >
          <BookOpen size={17} aria-hidden="true" />
          <T k="defenders.guide.title" />
          <span className="ml-auto flex -space-x-1">
            {[ENEMIES.gumdrop, ENEMIES.marshmallow, ENEMIES["pudding-king"]].map((enemy) => (
              <img key={enemy.id} src={enemy.sprite} alt="" className="size-9 object-contain" />
            ))}
          </span>
        </button>

        {onReplayTutorial && tutorialDone && (
          <button
            type="button"
            onClick={() => {
              playSfx("select");
              setTutorialArmed(true);
              onReplayTutorial();
            }}
            className="flex min-h-11 items-center gap-1.5 self-start rounded-[10px] border border-black/5 bg-white/80 px-3 text-xs font-medium text-slate-600 shadow-sm transition hover:bg-white"
          >
            <GraduationCap size={15} strokeWidth={2} aria-hidden="true" />
            <T k="defenders.tutorial.replay" />
          </button>
        )}
        {tutorialArmed && !tutorialDone && (
          <p role="status" className="text-xs font-medium text-slate-500">
            <T k="defenders.tutorial.replayReady" />
          </p>
        )}


      </aside>

      <main className="flex-1 px-4 pb-8 pt-2 md:h-screen md:overflow-y-auto md:px-6 md:py-5">
        <div className="mx-auto w-full max-w-2xl">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            <T k="defenders.title.route" />
          </p>

          <ol>
            {LEVELS.map((level, index) => {
              const stars = levelStars[level.id] ?? 0;
              const unlocked = isLevelUnlocked(level.id, levelStars);
              const isNext = level.id === nextLevelId && unlocked;
              const isLast = index === LEVELS.length - 1;
              const newEnemies = newEnemyKinds(index);
              const record = bestWave[level.id] ?? 0;

              return (
                <li key={level.id} className="relative flex gap-3 pb-2.5 last:pb-0">
                  {/* 把關卡串成一條線；已通關的線是實心的，還沒到的是虛線。 */}
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className={`absolute left-5 bottom-0 w-0.5 -translate-x-1/2 ${
                        stars > 0
                          ? "top-[3.375rem] bg-[#ff6f9f]/45"
                          : "top-11 border-l-2 border-dashed border-slate-300"
                      }`}
                    />
                  )}

                  <StageBadge index={index} stars={stars} unlocked={unlocked} />

                  <button
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onStart(level.id)}
                    className={`flex min-w-0 flex-1 flex-col gap-1 rounded-[14px] border p-2.5 text-left shadow-sm transition sm:p-3 ${
                      !unlocked
                        ? "cursor-not-allowed border-black/5 bg-white/45"
                        : isNext
                          ? "border-[#ff6f9f] bg-white ring-2 ring-[#ff6f9f]/25 hover:-translate-y-0.5 hover:shadow-lg"
                          : "border-black/5 bg-white/85 hover:-translate-y-0.5 hover:shadow-lg"
                    }`}
                  >
                    <span className="flex w-full items-center gap-2">
                      <span
                        className={`min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight sm:text-base ${
                          unlocked ? "text-slate-900" : "text-slate-400"
                        }`}
                      >
                        {/* 鎖定關也顯示真名 —— 下一張卡的「先通關「…」」本來就會
                            講出這一關的名字，藏了等於沒藏，只是讓地圖更難讀 */}
                        <T k={levelNameKey(level.id)} />
                      </span>

                      {unlocked ? (
                        <span className="shrink-0 rounded-full bg-[#ff6f9f] px-3 py-1 text-xs font-semibold text-white">
                          <T
                            k={stars > 0 ? "defenders.title.replay" : "defenders.title.start"}
                          />
                        </span>
                      ) : (
                        <Lock
                          size={16}
                          strokeWidth={2}
                          className="shrink-0 text-slate-400"
                          role="img"
                          aria-label={t("defenders.title.locked")}
                        />
                      )}
                    </span>

                    {/* 資訊全部收在同一列，卡片就固定兩行高，一屏能多看好幾關。 */}
                    <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1">
                      {unlocked ? (
                        <>
                          <span className="text-xs text-slate-500">
                            <T
                              k={
                                level.paths.length > 1
                                  ? "defenders.title.levelInfoPaths"
                                  : "defenders.title.levelInfo"
                              }
                              params={{
                                waves: level.waves.length,
                                slots: ACTUAL_SLOT_COUNTS.get(level.id) ?? 0,
                                paths: level.paths.length,
                              }}
                            />
                          </span>

                          {newEnemies.length > 0 && (
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-600">
                              {/* 一串名字沒辦法當成單一字典參數，所以顯示與提示各組一次：
                                  英文介面看英文名，提示裡是整句中文。 */}
                              {showHints ? (
                                <HintText
                                  hint={tZh("defenders.title.newEnemies", {
                                    names: enemyNames(newEnemies, "zh-TW"),
                                  })}
                                >
                                  {t("defenders.title.newEnemies", {
                                    names: enemyNames(newEnemies, language),
                                  })}
                                </HintText>
                              ) : (
                                t("defenders.title.newEnemies", {
                                  names: enemyNames(newEnemies, language),
                                })
                              )}
                            </span>
                          )}

                          {stars > 0 && (
                            <span className="text-[11px] font-medium text-amber-600">
                              <T
                                k="defenders.title.bestStars"
                                params={{ stars }}
                              />
                            </span>
                          )}

                          {stars === 0 && record > 0 && (
                            <span className="text-[11px] font-medium text-slate-400">
                              <T
                                k="defenders.title.bestRecord"
                                params={{ wave: record }}
                              />
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">
                          <T
                            k="defenders.title.clearFirst"
                            params={{
                              name: msg(levelNameKey(LEVELS[index - 1].id)),
                            }}
                          />
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </main>

      {guideOpen && (
        <BattleGuide initial="basics" squad={[]} onClose={() => setGuideOpen(false)} />
      )}
      {dexOpen && (
        <CharacterDex
          availableCharacterIds={availableIds}
          onClose={() => setDexOpen(false)}
        />
      )}
    </div>
  );
}

/** 存檔狀態。沒登入時講清楚進度只留在這台裝置。 */
function SyncBadge({
  status,
  isSignedIn,
}: {
  status: SyncStatus;
  isSignedIn: boolean;
}) {
  if (!isSignedIn) {
    return (
      <span className="mt-2 inline-block rounded-full bg-amber-100/80 px-2.5 py-1 text-[11px] font-medium text-amber-700">
        <T k="defenders.sync.local" />
      </span>
    );
  }

  const label: Record<SyncStatus, MessageKey | null> = {
    idle: null,
    loading: "defenders.sync.loading",
    saving: "defenders.sync.saving",
    saved: "defenders.sync.saved",
    offline: "defenders.sync.offline",
  };
  const labelKey = label[status];

  if (!labelKey) return null;

  return (
    <span
      className={`mt-2 inline-block rounded-full px-2.5 py-1 text-[11px] font-medium ${
        status === "offline"
          ? "bg-amber-100/80 text-amber-700"
          : "bg-white/70 text-slate-500"
      }`}
    >
      <T k={labelKey} />
    </span>
  );
}

/** 路線上的關卡節點：通關顯示星數，還沒開放顯示鎖頭。 */
function StageBadge({
  index,
  stars,
  unlocked,
}: {
  index: number;
  stars: Stars;
  unlocked: boolean;
}) {
  const cleared = stars > 0;
  const { t } = useLanguage();

  return (
    <div className="z-10 flex w-10 shrink-0 flex-col items-center">
      <span
        className={`flex size-10 items-center justify-center rounded-full text-sm font-bold shadow-sm ${
          cleared
            ? "bg-[#ff6f9f] text-white"
            : unlocked
              ? "border-2 border-[#ff6f9f] bg-white text-[#ff6f9f]"
              : "border border-black/5 bg-white/60 text-slate-300"
        }`}
      >
        {index + 1}
      </span>

      {cleared && (
        <span
          className="mt-0.5 flex gap-px"
          role="img"
          aria-label={t("defenders.title.stars", { stars })}
        >
          {[0, 1, 2].map((index) => (
            <Star
              key={index}
              size={9}
              strokeWidth={0}
              aria-hidden="true"
              className={index < stars ? "fill-amber-400" : "fill-slate-200"}
            />
          ))}
        </span>
      )}
    </div>
  );
}

/** 這一關比前面幾關多出哪些怪，讓玩家知道要準備什麼。 */
function newEnemyKinds(levelIndex: number): EnemyKind[] {
  const seenBefore = new Set(
    LEVELS.slice(0, levelIndex).flatMap((level) =>
      level.waves.flatMap((wave) => previewWave(wave).map((entry) => entry.kind)),
    ),
  );

  const introduced = new Set(
    LEVELS[levelIndex].waves
      .flatMap((wave) => previewWave(wave).map((entry) => entry.kind))
      .filter((kind) => !seenBefore.has(kind)),
  );

  return [...introduced];
}

/** 怪物名照語言串成一句；分隔符號也跟著語言。 */
function enemyNames(kinds: EnemyKind[], language: Language): string {
  return kinds
    .map((kind) => translate(language, enemyNameKey(kind)))
    .join(language === "zh-TW" ? "、" : ", ");
}
