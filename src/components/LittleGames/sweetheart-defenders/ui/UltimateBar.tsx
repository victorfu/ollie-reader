import { BattleIcon } from "./BattleIcon";
import { ARCHETYPE_BY_ELEMENT, ELEMENT_COLOR } from "../data/elements";
import { ultimateStatusFor } from "../data/ultimates";
import type { TowerCharacter } from "../types";
import { useLanguage } from "../../../../hooks/useLanguage";
import { msg } from "../../../../i18n/translate";
import { Zap } from "lucide-react";
import {
  TEAM_ULTIMATE_DESC_KEY,
  TEAM_ULTIMATE_NAME_KEY,
  characterName,
  ultimateDescKey,
  ultimateNameKey,
} from "./names";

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
  hidden?: boolean;
  onCast: (characterId: string) => void;
  onCastTeam: () => void;
};

/**
 * 絕招列。
 *
 * 大招做成「點畫面上發光的那座塔」對小朋友太難——塔很小、又會被怪蓋住，而且
 * 同一個角色放三座時根本不知道要點哪一座。改成固定位置的頭像：位置永遠
 * 一樣、目標夠大，可以施放時就亮起閃電標記，點下去那個角色的所有塔一起放招。
 *
 * 還沒上場的角色顯示成灰的，順便當作「這場帶了誰」的提醒。
 *
 * 第一顆愛心是隊伍大絕招：放旁邊任何一顆角色絕招它就漲一格，集滿按下去
 * 全隊攻擊整張地圖。擺在同一排的理由跟上面一樣——位置固定、目標夠大。
 *
 * 一般畫面在戰場下方置中，低高度寬螢幕改用右側中段的空間。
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
      className={`td-ults pointer-events-none ${hidden ? "invisible" : ""}`}
    >
      <div className="td-portraits pointer-events-none">
        <TeamUltimateButton
          charge={teamCharge}
          anyOnField={placed.size > 0}
          hasEnemies={hasEnemies}
          onCast={onCastTeam}
        />
        {squad.map((character, index) => (
          <UltimateButton
            key={character.id}
            shortcut={index + 1}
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

function ChargeRing({ color, charge, ready }: { color: string; charge: number; ready: boolean }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="td-charge"
        style={{ background: `conic-gradient(${color} ${Math.min(1, charge) * 360}deg, transparent 0deg)` }}
      />
      {ready && (
        <span className="td-ready-mark" aria-hidden="true">
          <Zap size={13} strokeWidth={2} fill="currentColor" />
        </span>
      )}
    </>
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
      data-ready={ready}
      data-skill={t(TEAM_ULTIMATE_NAME_KEY)}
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
      aria-keyshortcuts="R"
      className="pointer-events-auto"
    >
      <ChargeRing color="#ff7896" charge={charge} ready={ready} />
      <kbd aria-hidden="true">R</kbd>
      <BattleIcon icon="heart" />
      {ready && <span className="sr-only">{t(TEAM_ULTIMATE_NAME_KEY)}</span>}
    </button>
  );
}

function UltimateButton({
  shortcut,
  character,
  onField,
  charge,
  hasEnemies,
  onCast,
}: {
  shortcut: number;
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
      data-ready={ready}
      data-skill={t(ultimateNameKey(archetype))}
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
      aria-keyshortcuts={String(shortcut)}
      data-on-field={onField}
      className="pointer-events-auto"
    >
      <ChargeRing color={color} charge={charge} ready={ready} />
      <kbd aria-hidden="true">{shortcut}</kbd>
      <img src={character.sprite} alt="" />
      {ready && <span className="sr-only">{t(ultimateNameKey(archetype))}</span>}
    </button>
  );
}
