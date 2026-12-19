import { StagePreview } from "./StagePreview";
import "./campaign.css";
import { BattleIcon, DeviceIcon } from "./BattleIcon";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Coins,
  GraduationCap,
  Lock,
  Map as MapIcon,
  List,
  Swords,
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
import { msg, translate, type Language, type MessageKey } from "../../../../i18n/translate";
import { enemyNameKey, levelNameKey } from "./names";
import { FOCUS_RING_SCOPE } from "./a11y";
import type { EnemyKind } from "../types";

const ACTUAL_SLOT_COUNTS = new Map(
  LEVELS.map((level) => [level.id, planSlots(level.paths, level.slotPlan).length]),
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

// 以 3:2 原圖的百分比定位，沿著餅乾村到蛋糕城堡的道路。
const STOPS = [
  [20, 81],
  [39, 82],
  [63, 81],
  [80, 64],
  [71, 51],
  [51, 56],
  [32, 62],
  [29, 43],
  [20, 24],
  [38, 22],
  [59, 21],
  [77, 20],
];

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
  const [mapView, setMapView] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [dexOpen, setDexOpen] = useState(false);
  // 按下「重看」之後按鈕會消失，留一句話說明教學會在哪裡出現。
  const [tutorialArmed, setTutorialArmed] = useState(false);
  const { t, tZh, language, showHints } = useLanguage();
  const nextLevelId = nextPlayableLevelId(levelStars);
  const clearedCount = LEVELS.filter((level) => (levelStars[level.id] ?? 0) > 0).length;
  const availableIds = useMemo(
    () => availableCharacters.map((character) => character.id),
    [availableCharacters],
  );

  return (
    <div className={`td-menu td-world ${FOCUS_RING_SCOPE}`}>
      <header className="td-menu-bar">
        {onExit && (
          <button
            type="button"
            className="td-brass"
            onClick={onExit}
            aria-label={t("defenders.title.backToGames")}
          >
            <ArrowLeft size={18} />
            <span>
              <T k="defenders.title.backToGames" />
            </span>
          </button>
        )}
        <h1>
          <BattleIcon icon="cake" />
          <T k="defenders.title" />
        </h1>
        <div className="td-tools">
          <button
            type="button"
            className="td-brass"
            aria-haspopup="dialog"
            aria-expanded={dexOpen}
            aria-label={t("defenders.title.dexLabel", {
              collected: availableIds.length,
              total: CHARACTERS.length,
            })}
            onClick={() => {
              playSfx("select");
              setDexOpen(true);
            }}
          >
            <BookOpen size={18} />
            <span>
              <T k="defenders.dex.title" /> · {availableIds.length}/{CHARACTERS.length}
            </span>
          </button>
          <button
            type="button"
            className="td-brass"
            aria-haspopup="dialog"
            onClick={() => setGuideOpen(true)}
            aria-label={t("defenders.guide.title")}
          >
            <BattleIcon icon="book" />
            <span>
              <T k="defenders.guide.title" />
            </span>
          </button>
          <AudioButton {...audio} align="right" />
        </div>
      </header>
      <main className="td-expedition">
        <div className="td-route-bar">
          <h2>
            <T k={mapView ? "defenders.map.name" : "defenders.title.route"} />
          </h2>
          <span className="td-route-count">
            <T k="defenders.title.progress" /> {clearedCount} / {LEVELS.length}
          </span>
          <strong>
            <Star size={18} fill="currentColor" />
            {LEVELS.reduce((sum, l) => sum + (levelStars[l.id] ?? 0), 0)} / {LEVELS.length * 3}
          </strong>
          <button type="button" className="td-brass" onClick={() => setMapView(!mapView)}>
            {mapView ? <List size={17} /> : <MapIcon size={17} />}
            <T k={mapView ? "defenders.map.list" : "defenders.map.view"} />
          </button>
        </div>
        <div className={mapView ? "td-route" : "td-itinerary"}>
          {mapView ? (
            <CampaignMap levelStars={levelStars} bestWave={bestWave} onStart={onStart} />
          ) : (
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
                            <T k={stars > 0 ? "defenders.title.replay" : "defenders.title.start"} />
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
                                <T k="defenders.title.bestStars" params={{ stars }} />
                              </span>
                            )}

                            {stars === 0 && record > 0 && (
                              <span className="text-[11px] font-medium text-slate-400">
                                <T k="defenders.title.bestRecord" params={{ wave: record }} />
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
          )}
        </div>
      </main>

      <footer className="td-menu-notes">
        <SyncBadge status={syncStatus} isSignedIn={isSignedIn} />
        {/* 訪客拿不到扭蛋代幣，以前完全沒講；登入後才會一次補發。 */}
        {!isSignedIn && (
          <p className="flex items-start gap-1.5 rounded-[10px] border border-black/5 bg-sky-50/80 px-2.5 py-2 text-xs font-medium leading-snug text-sky-800">
            <LogIn size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              {guestCoinsPending > 0 ? (
                <T k="defenders.guest.titlePending" params={{ coins: guestCoinsPending }} />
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
            <Coins size={14} strokeWidth={2} aria-hidden="true" className="shrink-0" />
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
      </footer>

      {guideOpen && <BattleGuide initial="basics" squad={[]} onClose={() => setGuideOpen(false)} />}
      {dexOpen && <CharacterDex availableCharacterIds={availableIds} onClose={() => setDexOpen(false)} />}
    </div>
  );
}

/** 存檔狀態。沒登入時講清楚進度只留在這台裝置。 */
function SyncBadge({ status, isSignedIn }: { status: SyncStatus; isSignedIn: boolean }) {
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
        status === "offline" ? "bg-amber-100/80 text-amber-700" : "bg-white/70 text-slate-500"
      }`}
    >
      <T k={labelKey} />
    </span>
  );
}

/** 路線上的關卡節點：通關顯示星數，還沒開放顯示鎖頭。 */
function StageBadge({ index, stars, unlocked }: { index: number; stars: Stars; unlocked: boolean }) {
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
        <span className="mt-0.5 flex gap-px" role="img" aria-label={t("defenders.title.stars", { stars })}>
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

function CampaignMap({ levelStars, bestWave, onStart }: Pick<Props, "levelStars" | "bestWave" | "onStart">) {
  const next = nextPlayableLevelId(levelStars);
  const [preview, setPreview] = useState<string | null>(null);
  const active = LEVELS.find((l) => l.id === (preview ?? next)) ?? LEVELS[0];
  const { t, language } = useLanguage();
  const index = LEVELS.indexOf(active);
  const open = isLevelUnlocked(active.id, levelStars);
  const enemies = [...new Set(active.waves.flatMap((wave) => wave.groups.map((g) => g.kind)))];
  return (
    <>
      <ol
        className="td-island"
        onPointerLeave={(event) => {
          if (!open && event.pointerType === "mouse") setPreview(null);
        }}
      >
        {LEVELS.map((level, i) => {
          const [left, top] = STOPS[i];
          const introduced = newEnemyKinds(i);
          const unlocked = isLevelUnlocked(level.id, levelStars);
          const stars = levelStars[level.id] ?? 0;
          const current = level.id === next;
          return (
            <li
              key={level.id}
              onPointerEnter={() => setPreview(level.id)}
              style={{ left: left + "%", top: top + "%" }}
              className="absolute -translate-x-1/2 -translate-y-1/2"
            >
              <button
                type="button"
                aria-current={current ? "step" : undefined}
                disabled={!unlocked}
                onFocus={() => setPreview(level.id)}
                onClick={() => onStart(level.id)}
                className="group flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-white lg:size-14"
              >
                <span
                  className="td-medal"
                  data-selected={level.id === active.id}
                  data-state={current ? "next" : unlocked ? "open" : "locked"}
                >
                  <span aria-hidden="true">{i + 1}</span>
                  {!unlocked && (
                    <Lock
                      role="img"
                      aria-hidden={false}
                      aria-label={t("defenders.title.locked")}
                      className="absolute -right-2 -top-2 size-4 rounded-full bg-orange-50 p-0.5 text-stone-700"
                    />
                  )}
                  {stars > 0 && (
                    <span className="absolute -bottom-2 flex rounded-full bg-amber-950 px-1 py-0.5">
                      {[1, 2, 3].map((n) => (
                        <Star
                          key={n}
                          size={10}
                          className={n <= stars ? "fill-amber-300 text-amber-300" : "text-amber-100/40"}
                        />
                      ))}
                    </span>
                  )}
                </span>
                <span className="sr-only">
                  {i + 1} · {t(levelNameKey(level.id))} ·{" "}
                  {unlocked
                    ? t("defenders.title.levelInfo", {
                        waves: level.waves.length,
                        slots: ACTUAL_SLOT_COUNTS.get(level.id) ?? 0,
                      })
                    : t("defenders.title.clearFirst", { name: msg(levelNameKey(LEVELS[i - 1].id)) })}
                  {stars > 0 && t("defenders.title.bestStars", { stars })}
                  {!stars &&
                    !!bestWave[level.id] &&
                    t("defenders.title.bestRecord", { wave: bestWave[level.id] })}
                  {unlocked &&
                    introduced.length > 0 &&
                    t("defenders.title.newEnemies", {
                      names: enemyNames(introduced, language),
                    })}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <section className="td-stage-card">
        <StagePreview level={active} />
        <div className="td-brief">
          <h3>
            {index + 1} · <T k={levelNameKey(active.id)} />
          </h3>
          <p>
            <T
              k={active.paths.length > 1 ? "defenders.title.levelInfoPaths" : "defenders.title.levelInfo"}
              params={{
                waves: active.waves.length,
                slots: ACTUAL_SLOT_COUNTS.get(active.id) ?? 0,
                paths: active.paths.length,
              }}
            />
          </p>
          {!open && (
            <p className="td-locked">
              <T k="defenders.title.clearFirst" params={{ name: msg(levelNameKey(LEVELS[index - 1].id)) }} />
            </p>
          )}
          {!!levelStars[active.id] && (
            <p>
              <T k="defenders.title.bestStars" params={{ stars: levelStars[active.id] }} />
            </p>
          )}
          {open && !!bestWave[active.id] && !levelStars[active.id] && (
            <p>
              <T k="defenders.title.bestRecord" params={{ wave: bestWave[active.id] }} />
            </p>
          )}
        </div>
        <div className="td-intel">
          {active.chapter && (
            <div className="td-gadget">
              <DeviceIcon id={active.chapter} />
              <div>
                <strong>
                  <T k={`defenders.switch.${active.chapter}`} />
                </strong>
                <p>
                  <T k={`defenders.device.${active.chapter}`} />
                </p>
              </div>
            </div>
          )}
          <h4>
            <T k="defenders.menu.enemies" />
          </h4>
          <div className="td-enemy-line">
            {enemies.map((kind) => (
              <img
                key={kind}
                src={ENEMIES[kind].sprite}
                alt={t(enemyNameKey(kind))}
                title={t(enemyNameKey(kind))}
              />
            ))}
          </div>
        </div>
        <button type="button" className="td-embark" disabled={!open} onClick={() => onStart(active.id)}>
          {open ? <Swords size={19} /> : <Lock size={17} />}
          <T
            k={
              !open
                ? "defenders.title.locked"
                : levelStars[active.id]
                  ? "defenders.title.replay"
                  : "defenders.title.start"
            }
          />
        </button>
      </section>
    </>
  );
}
