import { playSfx, shotSfxFor, type SfxId } from "./audio";
import { getCharacter } from "./data/characters";
import { ARCHETYPE_BY_ELEMENT } from "./data/elements";
import { getEnemy } from "./data/enemies";
import type { BattleState } from "./types";

/**
 * 戰鬥中由「狀態變化」觸發的音效：塔開火、敵人被打倒、Boss 登場。
 *
 * 模擬層不知道有喇叭這回事，也不該知道——它只改狀態。這裡每幀看一眼狀態，
 * 跟上一幀比：某座塔的 recoilMs 跳高了就是剛開火，kills 變多了就是有怪被
 * 打倒，場上的 Boss 變多了就是有 Boss 走進來。
 *
 * 用法（在 rAF 迴圈裡，每幀模擬推進之後呼叫一次）：
 *
 *   const sounds = createBattleSoundTracker();
 *   …
 *   sounds.update(battle);
 *
 * 節流與同時發聲數上限都在 audio.ts / sfxSynth.ts，這裡每一發都照實回報。
 * 每幀不配置任何物件。
 */
export type BattleSoundTracker = {
  update(state: BattleState): void;
};

export function createBattleSoundTracker(
  play: (id: SfxId) => void = playSfx,
): BattleSoundTracker {
  // 跟 state.towers 同索引：上一幀每座塔是誰、後座力剩多少。
  const slotIds: string[] = [];
  const recoils: number[] = [];
  let kills = 0;
  let bosses = 0;
  let primed = false;
  let windingUp = false;
  let bashMs = 0;

  const countBosses = (state: BattleState): number => {
    let count = 0;
    for (let i = 0; i < state.enemies.length; i += 1) {
      if (getEnemy(state.enemies[i].kind).boss) count += 1;
    }
    return count;
  };

  return {
    update(state) {
      const towers = state.towers;

      for (let i = 0; i < towers.length; i += 1) {
        const tower = towers[i];
        // 塔被賣掉之後索引會位移；位置上換了人就只記錄、不當成開火。
        const sameTower = slotIds[i] === tower.slotId;
        if (primed && sameTower && tower.recoilMs > recoils[i]) {
          const pet = getCharacter(tower.characterId);
          const sfx = pet
            ? shotSfxFor(ARCHETYPE_BY_ELEMENT[pet.elements[0]])
            : null;
          if (sfx) play(sfx);
        }
        slotIds[i] = tower.slotId;
        recoils[i] = tower.recoilMs;
      }
      slotIds.length = towers.length;
      recoils.length = towers.length;

      if (primed && state.kills > kills) play("enemyDefeated");
      kills = state.kills;

      const bashNow = state.patrol?.bashMs ?? 0;
      if (primed && bashNow > bashMs) play("ultimate");
      bashMs = bashNow;

      const bossesNow = countBosses(state);
      if (primed && bossesNow > bosses) play("bossWarn");
      bosses = bossesNow;
      const charging = !!state.patrol?.slam || !!state.encounter?.remaining;
      if (primed && !windingUp && charging) play("bossWarn");
      windingUp = charging;

      // 第一次看到的狀態只拿來當基準：中途接手一場戰鬥時不該補播一串聲音。
      primed = true;
    },
  };
}
