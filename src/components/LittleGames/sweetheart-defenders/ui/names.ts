import type { Language, MessageKey } from "../../../../i18n/translate";
import type { SpecPath } from "../data/specialisations";
import type { EnemyKind, TowerArchetype, TowerCharacter } from "../types";

/**
 * 內容名稱（關卡、怪物、專精、絕招）對應到字典 key。
 *
 * 這個 app 是拿來學英文的，所以英文介面裡的內容名也要是英文；資料檔的
 * `nameZh` / `descZh` 留著當中文原文，字典裡的 zh-TW 值必須跟它一字不差
 * （names.test.ts 擋著，新增內容忘了翻譯會直接紅燈）。
 */

/**
 * 關卡 id 在型別上只是 string，沒辦法讓 tsc 檢查 key 存不存在；
 * 由 names.test.ts 逐關確認兩本字典都有。
 */
export function levelNameKey(levelId: string): MessageKey {
  return `defenders.level.${levelId}.name` as MessageKey;
}

export function levelStrategyKey(id: string): MessageKey {
  return `defenders.level.${id}.strategy` as MessageKey;
}

export function enemyNameKey(kind: EnemyKind): MessageKey {
  return `defenders.enemy.${kind}.name`;
}

export function specNameKey(
  archetype: TowerArchetype,
  path: SpecPath,
): MessageKey {
  return `defenders.spec.${archetype}.${path}.name`;
}

export function specDescKey(
  archetype: TowerArchetype,
  path: SpecPath,
): MessageKey {
  return `defenders.spec.${archetype}.${path}.desc`;
}

export function ultimateNameKey(archetype: TowerArchetype): MessageKey {
  return `defenders.ult.${archetype}.name`;
}

export function ultimateDescKey(archetype: TowerArchetype): MessageKey {
  return `defenders.ult.${archetype}.desc`;
}

export const TEAM_ULTIMATE_NAME_KEY: MessageKey = "defenders.ult.team.name";
export const TEAM_ULTIMATE_DESC_KEY: MessageKey = "defenders.ult.team.desc";

/** 角色名：英文介面用英文名，中文介面用中文名。 */
export function characterName(
  character: Pick<TowerCharacter, "name" | "nameZh">,
  language: Language,
): string {
  return language === "en" ? character.name : character.nameZh;
}
