import { GraduationCap } from "lucide-react";
import { HEIGHT, SLOT_RADIUS, WIDTH } from "../constants";
import { ELEMENT_COLOR, getEffectiveness } from "../data/elements";
import { ELEMENTS, type Element, type TowerCharacter } from "../types";
import { useLanguage } from "../../../../hooks/useLanguage";
import {
  translate,
  type Language,
  type MessageKey,
} from "../../../../i18n/translate";
import { HintText } from "../../../common/HintText";
import { T } from "../../../common/T";
import type { TutorialStep } from "./tutorial";
import type { BattleTutorial } from "./useBattleTutorial";

const STEP_TEXT: Record<Exclude<TutorialStep, "elements">, MessageKey> = {
  tapSlot: "defenders.tutorial.tapSlot",
  pickCharacter: "defenders.tutorial.pickCharacter",
  startWave: "defenders.tutorial.startWave",
  upgrade: "defenders.tutorial.upgrade",
  ultimate: "defenders.tutorial.ultimate",
};

/** 屬性卡最多講幾個元素；再多小朋友也讀不完。 */
const MAX_ELEMENT_ROWS = 3;

type Props = {
  tutorial: BattleTutorial;
  /** 這一場帶的隊伍；屬性卡拿隊上的元素當例子 */
  squad: TowerCharacter[];
};

/**
 * 新手教學的提示列。
 *
 * 排在 HUD 與地圖之間、佔自己的一列，而不是蓋在地圖上——蓋上去的話一定會
 * 擋到某個塔位，正好是這一步要玩家去點的東西。整列除了「跳過」與「知道了」
 * 之外沒有任何可點的東西，遊戲照常進行。
 */
export function TutorialBanner({ tutorial, squad }: Props) {
  const { t } = useLanguage();
  const { step } = tutorial;

  if (!step) return null;

  return (
    <section
      aria-label={t("defenders.tutorial.label")}
      className="relative z-10 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-black/5 bg-amber-50 px-3 py-1.5 sm:px-4"
    >
      <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
        <GraduationCap size={13} strokeWidth={2} aria-hidden="true" />
        <T
          k="defenders.tutorial.stepCount"
          params={{ n: tutorial.stepNumber, total: tutorial.stepCount }}
        />
      </span>

      {step === "elements" ? (
        <ElementCard squad={squad} onDone={tutorial.finish} />
      ) : (
        <>
          {/* aria-live：換步驟時讀出新的一句，螢幕報讀使用者也跟得上。 */}
          <p
            aria-live="polite"
            className="min-w-0 flex-1 text-sm font-semibold leading-snug text-slate-800"
          >
            <T k={STEP_TEXT[step]} />
          </p>
          <button
            type="button"
            onClick={tutorial.skip}
            className="min-h-11 shrink-0 rounded-[8px] px-3 text-xs font-medium text-slate-600 transition hover:bg-black/5"
          >
            <T k="defenders.tutorial.skip" />
          </button>
        </>
      )}
    </section>
  );
}

/** 最後一步：一張卡講完屬性相剋（×2 / ×0.5），例子用隊上角色的元素。 */
function ElementCard({
  squad,
  onDone,
}: {
  squad: TowerCharacter[];
  onDone: () => void;
}) {
  const { language, showHints } = useLanguage();
  const elements = [
    ...new Set(squad.map((character) => character.elements[0])),
  ].slice(0, MAX_ELEMENT_ROWS);

  return (
    <div
      aria-live="polite"
      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-semibold text-slate-800">
          <T k="defenders.tutorial.elements.title" />
        </p>
        <p className="text-xs leading-snug text-slate-600">
          <T k="defenders.tutorial.elements.body" />
        </p>
        <ul className="mt-1 space-y-0.5">
          {elements.map((element) => {
            const text = matchupLine(element, language);
            return (
              <li
                key={element}
                className="flex items-baseline gap-1.5 text-xs leading-snug text-slate-700"
              >
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-slate-800"
                  style={{ backgroundColor: ELEMENT_COLOR[element] }}
                >
                  <T k={`defenders.element.${element}`} />
                </span>
                {showHints ? (
                  <HintText hint={matchupLine(element, "zh-TW")}>{text}</HintText>
                ) : (
                  text
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <button
        type="button"
        onClick={onDone}
        className="min-h-11 shrink-0 rounded-[10px] bg-[#ff6f9f] px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.98]"
      >
        <T k="defenders.tutorial.done" />
      </button>
    </div>
  );
}

/** 「剋 A、B（×2）· 打 C、D 只有 ×0.5」。相剋表直接問 getEffectiveness。 */
function matchupLine(element: Element, language: Language): string {
  const names = (multiplier: number) =>
    ELEMENTS.filter((other) => getEffectiveness(element, other) === multiplier)
      .map((other) => translate(language, `defenders.element.${other}`))
      .join(language === "zh-TW" ? "、" : ", ");

  return [
    translate(language, "defenders.tutorial.elements.strong", {
      targets: names(2),
    }),
    translate(language, "defenders.tutorial.elements.weak", {
      targets: names(0.5),
    }),
  ].join(" · ");
}

/**
 * 地圖上的提示圈：疊在畫布上、位置用邏輯座標換成百分比，所以不用量畫布。
 * 整層不吃點擊——圈的正下方就是要玩家點的塔位。
 */
export function TutorialSlotRings({
  tutorial,
  slots,
}: {
  tutorial: BattleTutorial;
  slots: readonly { id: string; x: number; y: number }[];
}) {
  if (tutorial.ringSlotIds.length === 0) return null;

  const ringed = new Set(tutorial.ringSlotIds);
  // 圈比塔位大一圈，才不會被塔位自己的外框蓋住。
  const diameter = ((SLOT_RADIUS * 2 + 20) / WIDTH) * 100;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {slots
        .filter((slot) => ringed.has(slot.id))
        .map((slot) => (
          <span
            key={slot.id}
            data-tutorial-ring=""
            className="absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.9)] motion-safe:animate-pulse"
            style={{
              left: `${(slot.x / WIDTH) * 100}%`,
              top: `${(slot.y / HEIGHT) * 100}%`,
              width: `${diameter}%`,
            }}
          />
        ))}
    </div>
  );
}
