import type { CompiledPath } from "../engine/path";
import { PATH_WIDTH } from "../constants";
import { CHAPTERS } from "../data/chapters";
import { WINDUP_MS, type Encounter } from "../engine/encounter";
import type { LiveEnemy } from "../types";

export function drawEncounter(
  ctx: CanvasRenderingContext2D,
  event: Encounter,
  enemies: LiveEnemy[],
  reduced: boolean,
  paths: CompiledPath[],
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
    ctx.fillStyle = color + "12";
    ctx.fill();
    ctx.strokeStyle = color + "a0";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 7]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (typeof ctx.clip === "function") {
      ctx.clip();
      ctx.strokeStyle = color + "66";
      ctx.lineWidth = PATH_WIDTH - 12;
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (const { points } of paths) {
        ctx.moveTo(points[0].x, points[0].y);
        for (const point of points) ctx.lineTo(point.x, point.y);
      }
      ctx.stroke();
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
