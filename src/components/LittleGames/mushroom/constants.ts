export const WIDTH = 960;
export const HEIGHT = 540;
export const GRAVITY = 1800;
export const BASE_SPEED = 320;
export const JUMP_SPEED = 720;
export const SPRING_SPEED = 1000; // 彈跳蘑菇的起跳速度（大於 JUMP_SPEED）
export const EXTRA_SECTION_BASE = 2400;
export const EXTRA_SECTION_STEP = 300;
// 教學關的虛擬關卡索引（不在 LEVELS 陣列中，永不經過 extendLevel）
export const TUTORIAL_INDEX = -1;
// 抵達旗子的過關獎勵
export const FLAG_BONUS = 150;
// 玩家出生 / 重生的 x（關卡起點）
export const PLAYER_START_X = 80;
// 被撞後或重生後的短暫保護時間（秒）：不會再受傷，但敵人也不會被撞倒
export const MERCY_SECONDS = 2;
