import { Heart } from "lucide-react";
import { ARCHETYPE_BY_ELEMENT, ELEMENT_COLOR } from "../data/elements";
import { ultimateStatusFor } from "../data/ultimates";
import type { TowerCharacter } from "../types";
import { useLanguage } from "../../../../hooks/useLanguage";
import { msg } from "../../../../i18n/translate";
import { T } from "../../../common/T";
import {
  TEAM_ULTIMATE_DESC_KEY,
  TEAM_ULTIMATE_NAME_KEY,
  characterName,
  ultimateDescKey,
  ultimateNameKey,
} from "./names";
import { TUTORIAL_HIGHLIGHT } from "./tutorial";

type Props = {
  /** 這一場帶進來的隊伍，照選隊順序 */
  squad: TowerCharacter[];
  /** 已經站上塔位的角色 id */
  placed: Set<string>;
  /** characterId → 0–1 */
  charge: Record<string, number>;
  /** 隊伍大絕招充能 0–1 */
  teamCharge: number;
  /**
   * 場上現在有沒有怪。需要對象的絕招（與隊伍大絕招）在沒有怪的時候按不下去
   * ——模擬層本來就不會放、也不扣充能，按鈕跟著暗掉才不會騙人。
   */
  hasEnemies: boolean;
  /**
   * 塔位面板打開時讓位。用 invisible 而不是卸載：窄長的畫面上這一列排在畫布
   * 下方、佔版面高度，卸載會讓畫布在每次點塔位時忽大忽小。
   */
  hidden?: boolean;
  onCast: (characterId: string) => void;
  onCastTeam: () => void;
};

/**
 * 畫面底部的絕招列。
 *
 * 大招做成「點畫面上發光的那座塔」對小朋友太難——塔很小、又會被怪蓋住，而且
 * 同一個角色放三座時根本不知道要點哪一座。改成固定在底部的一排頭像：位置永遠
 * 一樣、目標夠大，充滿了就發光跳一下，點下去那個角色的所有塔一起放招。
 *
 * 還沒上場的角色顯示成灰的，順便當作「這場帶了誰」的提醒。
 *
 * 最左邊那顆愛心是隊伍大絕招：放旁邊任何一顆角色絕招它就漲一格，集滿按下去
 * 全隊攻擊整張地圖。擺在同一排的理由跟上面一樣——位置固定、目標夠大。
 *
 * 位置：
 * - 預設疊在畫布底部正中央。整列（含那塊半透明底板）都不吃點擊，只有按鈕
 *   本身吃——底板蓋到的塔位，從按鈕之間與四周的空隙仍然點得到。
 * - 畫面比 4:3 還窄長時（直放的平板與手機、全螢幕的 iPad），畫布是被寬度
 *   卡住的，上下本來就有空白，這一列改成排在畫布下方，完全不蓋到地圖。
 *   比 4:3 寬的畫面畫布是被高度卡住的，排到下方會把畫布擠小，所以維持疊放。
 */
export function UltimateBar({
  squad,
  placed,
  charge,
  teamCharge,
  hasEnemies,
  hidden = false,
  onCast,
  onCastTeam,
}: Props) {
  if (squad.length === 0) return null;

  return (
    <div
      aria-hidden={hidden ? true : undefined}
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center p-2 sm:p-3 [@media(max-aspect-ratio:4/3)]:static [@media(max-aspect-ratio:4/3)]:shrink-0 ${
        hidden ? "invisible" : ""
      }`}
    >
      <div
        className={`pointer-events-none flex items-end gap-2 rounded-[18px] border border-black/5 bg-white/85 p-2 shadow-[0_8px_32px_rgba(150,110,130,0.22)] backdrop-blur-xl ${TUTORIAL_HIGHLIGHT.ultimate}`}
      >
        <TeamUltimateButton
          charge={teamCharge}
          anyOnField={placed.size > 0}
          hasEnemies={hasEnemies}
          onCast={onCastTeam}
        />
        {squad.map((character) => (
          <UltimateButton
            key={character.id}
            character={character}
            onField={placed.has(character.id)}
            charge={charge[character.id] ?? 0}
            hasEnemies={hasEnemies}
            onCast={() => onCast(character.id)}
          />
        ))}
      </div>
    </div>
  );
}

function TeamUltimateButton({
  charge,
  anyOnField,
  hasEnemies,
  onCast,
}: {
  charge: number;
  anyOnField: boolean;
  hasEnemies: boolean;
  onCast: () => void;
}) {
  const charged = anyOnField && charge >= 1;
  // 大絕招是打怪的，場上沒怪時模擬層不會放；按鈕跟著暗掉。
  const ready = charged && hasEnemies;
  const { t } = useLanguage();
  const name = msg(TEAM_ULTIMATE_NAME_KEY);

  return (
    <button
      type="button"
      onClick={onCast}
      disabled={!ready}
      aria-label={
        ready
          ? t("defenders.ult.teamReady", { name })
          : charged
            ? t("defenders.ult.teamNoTargets", { name })
            : t("defenders.ult.teamCharging", {
                name,
                percent: Math.round(charge * 100),
              })
      }
      title={t("defenders.ult.tooltip", {
        name,
        desc: msg(TEAM_ULTIMATE_DESC_KEY),
      })}
      className={`pointer-events-auto relative flex size-14 shrink-0 items-center justify-center rounded-full border-2 transition sm:size-16 ${
        ready
          ? "border-[#ff6f9f] bg-gradient-to-b from-[#ffd3e2] to-[#ff9ebd] shadow-[0_0_0_4px_rgba(255,111,159,0.35)] hover:-translate-y-1 active:scale-95 motion-safe:animate-pulse"
          : "border-black/10 bg-white/70"
      }`}
    >
      {/* 充能環跟角色鈕同一套畫法，一眼看得出「這也是會充能的鈕」。 */}
      <span
        aria-hidden="true"
        className="absolute inset-[-3px] rounded-full"
        style={{
          background: `conic-gradient(#ff6f9f ${Math.min(1, charge) * 360}deg, transparent 0deg)`,
          opacity: 0.9,
          mask: "radial-gradient(circle, transparent 62%, #000 64%)",
          WebkitMask: "radial-gradient(circle, transparent 62%, #000 64%)",
        }}
      />

      <Heart
        aria-hidden="true"
        className={`size-7 sm:size-8 ${ready ? "text-white" : "text-[#ff9ebd]"}`}
        fill="currentColor"
        strokeWidth={1.5}
      />

      {ready && (
        <span className="absolute -bottom-1 whitespace-nowrap rounded-full bg-[#ff6f9f] px-1.5 text-[10px] font-bold text-white shadow-sm">
          <T k={TEAM_ULTIMATE_NAME_KEY} />
        </span>
      )}
    </button>
  );
}

function UltimateButton({
  character,
  onField,
  charge,
  hasEnemies,
  onCast,
}: {
  character: TowerCharacter;
  onField: boolean;
  charge: number;
  hasEnemies: boolean;
  onCast: () => void;
}) {
  const archetype = ARCHETYPE_BY_ELEMENT[character.elements[0]];
  // 跟模擬層同一條判斷：按鈕亮著就一定放得出去，不會按了白白扣掉充能。
  const status = ultimateStatusFor({ archetype, onField, charge, hasEnemies });
  const ready = status === "ready";
  const color = ELEMENT_COLOR[character.elements[0]];
  const { t, language } = useLanguage();
  const names = {
    character: characterName(character, language),
    name: msg(ultimateNameKey(archetype)),
  };

  return (
    <button
      type="button"
      onClick={onCast}
      disabled={!ready}
      aria-label={
        status === "notOnField"
          ? t("defenders.ult.notOnField", { character: names.character })
          : status === "ready"
            ? t("defenders.ult.ready", names)
            : status === "noTargets"
              ? t("defenders.ult.noTargets", names)
              : t("defenders.ult.charging", {
                  ...names,
                  percent: Math.round(charge * 100),
                })
      }
      title={t("defenders.ult.tooltip", {
        name: names.name,
        desc: msg(ultimateDescKey(archetype)),
      })}
      className={`pointer-events-auto relative flex size-14 shrink-0 items-center justify-center rounded-full border-2 transition sm:size-16 ${
        ready
          ? "border-[#ff6f9f] bg-white shadow-[0_0_0_4px_rgba(255,111,159,0.25)] hover:-translate-y-1 active:scale-95 motion-safe:animate-pulse"
          : "border-black/10 bg-white/70"
      } ${onField ? "" : "opacity-40 grayscale"}`}
    >
      {/* 充能環：用 conic-gradient 畫一圈，滿了就整圈是主元素的顏色。 */}
      <span
        aria-hidden="true"
        className="absolute inset-[-3px] rounded-full"
        style={{
          background: `conic-gradient(${color} ${Math.min(1, charge) * 360}deg, transparent 0deg)`,
          opacity: onField ? 0.9 : 0.25,
          mask: "radial-gradient(circle, transparent 62%, #000 64%)",
          WebkitMask: "radial-gradient(circle, transparent 62%, #000 64%)",
        }}
      />

      <img
        src={character.sprite}
        alt=""
        className="size-10 object-contain sm:size-12"
      />

      {ready && (
        <span className="absolute -bottom-1 rounded-full bg-[#ff6f9f] px-1.5 text-[10px] font-bold text-white shadow-sm">
          <T k={ultimateNameKey(archetype)} />
        </span>
      )}
    </button>
  );
}
