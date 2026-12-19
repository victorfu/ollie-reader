import { describe, expect, it } from "vitest";
import { en } from "../../../../i18n/en";
import { zhTW } from "../../../../i18n/zh-TW";
import { CHARACTERS } from "../data/characters";
import { ARCHETYPE_BASE } from "../data/elements";
import { ENEMIES } from "../data/enemies";
import { LEVELS } from "../data/levels";
import { SPECIALISATIONS, SPEC_PATHS } from "../data/specialisations";
import { TRAIT_BY_SECONDARY_ELEMENT } from "../data/traits";
import { TEAM_ULTIMATE, ULTIMATES } from "../data/ultimates";
import { ELEMENTS } from "../types";
import type { EnemyKind, TowerArchetype, TowerTrait } from "../types";
import {
  TEAM_ULTIMATE_DESC_KEY,
  TEAM_ULTIMATE_NAME_KEY,
  characterName,
  enemyNameKey,
  levelNameKey,
  levelStrategyKey,
  specDescKey,
  specNameKey,
  ultimateDescKey,
  ultimateNameKey,
} from "./names";

const zh = zhTW as Record<string, string>;
const english = en as Record<string, string>;

/**
 * 新內容不能沒翻譯就上線：資料檔裡每一個 id 都要在兩本字典裡找得到，
 * 中文那一份還要跟資料檔的原文一字不差。
 */
function expectTranslated(key: string, zhSource: string) {
  expect(zh[key], `zh-TW 缺 ${key}`).toBe(zhSource);
  expectEnglish(key);
}

function expectEnglish(key: string) {
  expect(english[key], `en 缺 ${key}`).toBeTruthy();
  // 英文介面不能偷放中文。
  expect(english[key], `en ${key} 還是中文`).not.toMatch(/[\u4e00-\u9fff]/);
}

function expectInBothLanguages(key: string) {
  expect(zh[key], `zh-TW 缺 ${key}`).toBeTruthy();
  expect(zh[key], `zh-TW ${key} 不是中文`).toMatch(/[\u4e00-\u9fff]/);
  expectEnglish(key);
}

describe("sweetheart defenders content names", () => {
  it("translates every level name", () => {
    for (const level of LEVELS) {
      expectTranslated(levelNameKey(level.id), level.nameZh);
      expectInBothLanguages(levelStrategyKey(level.id));
    }
  });

  it("keeps English level names to 1-3 words", () => {
    for (const level of LEVELS) {
      const words = english[levelNameKey(level.id)].split(" ");
      expect(words.length).toBeLessThanOrEqual(3);
    }
  });

  it("translates every enemy name", () => {
    for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
      expectTranslated(enemyNameKey(kind), ENEMIES[kind].nameZh);
    }
  });

  it("translates every specialisation name and description", () => {
    for (const archetype of Object.keys(SPECIALISATIONS) as TowerArchetype[]) {
      for (const path of SPEC_PATHS) {
        const spec = SPECIALISATIONS[archetype][path];
        expectTranslated(specNameKey(archetype, path), spec.nameZh);
        expectTranslated(specDescKey(archetype, path), spec.descZh);
      }
    }
  });

  it("translates every ultimate and the team ultimate", () => {
    for (const archetype of Object.keys(ULTIMATES) as TowerArchetype[]) {
      expectTranslated(ultimateNameKey(archetype), ULTIMATES[archetype].nameZh);
      expectTranslated(ultimateDescKey(archetype), ULTIMATES[archetype].descZh);
    }
    expectTranslated(TEAM_ULTIMATE_NAME_KEY, TEAM_ULTIMATE.nameZh);
    expectTranslated(TEAM_ULTIMATE_DESC_KEY, TEAM_ULTIMATE.descZh);
  });

  it("translates every element, archetype and trait", () => {
    // 這三組的原文就住在字典裡（資料檔不再另外留一份中文），所以這裡檢查的是
    // 「資料檔裡每一個 id 在兩本字典都有字」。
    for (const element of ELEMENTS) {
      expectInBothLanguages(`defenders.element.${element}`);
    }
    for (const archetype of Object.keys(ARCHETYPE_BASE) as TowerArchetype[]) {
      expectInBothLanguages(`defenders.archetype.${archetype}`);
      expectInBothLanguages(`defenders.archetypeDesc.${archetype}`);
    }
    const traits: TowerTrait[] = [
      "pure",
      ...Object.values(TRAIT_BY_SECONDARY_ELEMENT),
    ];
    expect(new Set(traits).size).toBe(9);
    for (const trait of traits) {
      expectInBothLanguages(`defenders.trait.${trait}`);
      expectInBothLanguages(`defenders.traitDesc.${trait}`);
    }
  });

  it("names characters in the interface language", () => {
    const character = CHARACTERS[0];
    expect(characterName(character, "en")).toBe(character.name);
    expect(characterName(character, "zh-TW")).toBe(character.nameZh);
    // 每個角色都要有英文名，英文介面才不會掉回中文。
    for (const each of CHARACTERS) {
      expect(each.name.trim()).not.toBe("");
    }
  });
});
