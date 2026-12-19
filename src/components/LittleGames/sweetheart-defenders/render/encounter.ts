import { CHAPTERS } from "../data/chapters";
import { WINDUP_MS, type Encounter } from "../engine/encounter";
import type { LiveEnemy } from "../types";

export function drawEncounter(
  ctx: CanvasRenderingContext2D, event: Encounter, enemies: LiveEnemy[], reduced: boolean,
) {
  const { color, radius } = CHAPTERS[event.chapter];
  ctx.save();
  if (!event.used) {
    ctx.fillStyle = color + "18";
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.setLineDash([11, 7]);
    for (const point of event.centers) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.setLineDash([]);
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
