import { CAPTAIN } from "../engine/patrol";
import type { LevelSpec } from "../types";

export function sceneUrl(level: LevelSpec) {
  return level.chapter ? `/sweetheart/scenes/${level.chapter}.webp` : "/sweetheart/patisserie.webp";
}

export const TERRAIN = "/sweetheart/terrain.webp";
export const OUTPOSTS = "/sweetheart/outposts.webp";
export const DEN = "/sweetheart/den.webp";

export function battleArt(level: LevelSpec) {
  // Stage previews paint once, so every visible sprite must be ready first.
  const assets = [sceneUrl(level), TERRAIN, OUTPOSTS, DEN];
  if (level.captainStart) assets.push(CAPTAIN);
  return assets;
}
