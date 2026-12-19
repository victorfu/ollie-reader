import { SLAM_RADIUS, SLAM_WINDUP_MS, type Slam } from "../engine/eliteTactics";
import { CAPTAIN, OVEN, OVEN_RADIUS, type Patrol } from "../engine/patrol";
import { pointAtDistance, type CompiledPath } from "../engine/path";
import { getSprite } from "./sprites";

export function drawOven(ctx: CanvasRenderingContext2D, patrol: Patrol) {
  if (patrol.ovenUsed) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(OVEN.x, OVEN.y, OVEN_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,164,55,0.11)";
  ctx.fill();
  ctx.strokeStyle = "#df6c28";
  ctx.lineWidth = 3;
  ctx.setLineDash([9, 8]);
  ctx.stroke();
  ctx.restore();
}

export function drawPatrol(ctx: CanvasRenderingContext2D, patrol: Patrol, path: CompiledPath, time: number) {
  const dest = pointAtDistance(path, patrol.rally);
  ctx.save();
  ctx.strokeStyle = "#0d817b";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(dest.x, dest.y, 30, 0, Math.PI * 2);
  ctx.stroke();
  if (patrol.hp > 0) {
    const pos = pointAtDistance(path, patrol.position);
    const sprite = getSprite(CAPTAIN);
    const moving = patrol.position !== patrol.rally;
    const bob = time ? Math.sin(time / (moving ? 55 : 300)) * (moving ? 4 : 1.5) : 0;
    ctx.translate(pos.x, pos.y);
    ctx.fillStyle = "rgba(58,35,21,0.22)";
    ctx.beginPath();
    ctx.ellipse(0, 10, 37, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    if (sprite) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(sprite, -40, -17 - bob, 32, 32);
      ctx.drawImage(sprite, 8, -17 - bob, 32, 32);
      const swing = time && patrol.cooldownMs > 600 ? 5 : 0;
      ctx.drawImage(sprite, -29 - swing, -53 + bob, 58, 60);
    }
    ctx.fillStyle = "#493028";
    ctx.fillRect(-28, -66, 56, 8);
    ctx.fillStyle = "#63efbf";
    ctx.fillRect(-26, -64, 52 * patrol.hp / 100, 4);
  }
  ctx.restore();
}

export function drawSlam(ctx: CanvasRenderingContext2D, slam: Slam, reducedMotion: boolean) {
  const remaining = slam.remaining / SLAM_WINDUP_MS;
  ctx.save();
  ctx.translate(slam.center.x, slam.center.y);
  ctx.beginPath();
  ctx.arc(0, 0, SLAM_RADIUS, 0, 2 * Math.PI);
  ctx.fillStyle = "rgba(190, 18, 60, 0.19)";
  ctx.fill();
  ctx.strokeStyle = "#b31340";
  ctx.lineWidth = 5;
  ctx.stroke();
  if (!reducedMotion) {
    ctx.beginPath();
    ctx.arc(0, 0, SLAM_RADIUS - 6, -Math.PI / 2, Math.PI * (2 * remaining - 0.5));
    ctx.strokeStyle = "#fff6e2";
    ctx.stroke();
  }
  ctx.fillStyle = "#9f1239";
  ctx.beginPath();
  ctx.arc(0, 44, 19, 0, 2 * Math.PI);
  ctx.fill();
  ctx.font = "bold 22px system-ui";
  ctx.textAlign = "center";
  ctx.fillStyle = "white";
  ctx.fillText(String(Math.ceil(slam.remaining / 1000)), 0, 52);
  ctx.restore();
}
