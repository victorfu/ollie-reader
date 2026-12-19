import type { CompiledLevel } from "../engine/simulation";
import { tintRoad } from "./roads";
import { CHAPTERS } from "../data/chapters";
import { WINDUP_MS, type Encounter } from "../engine/encounter";
import type { LiveEnemy } from "../types";

export function drawEncounter(
  ctx: CanvasRenderingContext2D,
  event: Encounter,
  enemies: LiveEnemy[],
  reduced: boolean,
  level: CompiledLevel,
) {
  const { color, radius } = CHAPTERS[event.chapter];
  ctx.save();
  if (!event.used) {
    // 只標出能作用的路段。多個機關交疊也只著色一次。
    ctx.save();
    ctx.beginPath();
    for (const point of event.centers) {
      ctx.moveTo(point.x + radius, point.y);
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    }
    if (typeof ctx.clip === "function") {
      ctx.clip();
      tintRoad(ctx, level, color + "38");
    }
    ctx.restore();
  }
  if (event.remaining > 0) {
    const boss = enemies.find((e) => e.uid === event.caster);
    if (boss) {
      const end = reduced ? 1 : event.remaining / WINDUP_MS;
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#c11746";
      ctx.beginPath();
      ctx.arc(boss.x, boss.y, 63, -Math.PI / 2, Math.PI * (2 * end - 0.5));
      ctx.stroke();
    }
  }
  ctx.restore();
}
