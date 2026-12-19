import { roundedRect } from "./shapes";
import type { Vec2 } from "../types";
import { SLAM_RADIUS, SLAM_WINDUP_MS, type Slam } from "../engine/eliteTactics";
import {
  BASH_RADIUS,
  BLOCK_RADIUS,
  isMoving,
  CAPTAIN,
  OVEN,
  OVEN_RADIUS,
  type Patrol,
} from "../engine/patrol";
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

export function drawPatrol(
  ctx: CanvasRenderingContext2D,
  patrol: Patrol,
  time: number,
  dragTarget?: Vec2 | null,
) {
  const dest = dragTarget ?? patrol.rally;
  const pos = patrol.position;
  const moving = isMoving(patrol);
  ctx.save();
  ctx.strokeStyle = "#0d817b";
  if ((moving || dragTarget) && patrol.hp > 0) {
    ctx.setLineDash([8, 7]);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(dest.x, dest.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 2;
    ctx.fillStyle = "#16a88f18";
    ctx.beginPath();
    ctx.arc(dest.x, dest.y, BLOCK_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (patrol.hp > 0) {
    if (dragTarget && patrol.bashMs === 0) {
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = "#9c5508b0";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(dest.x, dest.y, BASH_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const sprite = getSprite(CAPTAIN);
    const bob = time ? Math.sin(time / (moving ? 55 : 300)) * (moving ? 4 : 1.5) : 0;
    ctx.translate(pos.x, pos.y);
    ctx.fillStyle = "rgba(58,35,21,0.22)";
    ctx.beginPath();
    ctx.ellipse(0, 10, 21, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    if (sprite) {
      ctx.imageSmoothingQuality = "high";
      const swing = time && patrol.cooldownMs > 480 ? 5 : 0;
      ctx.drawImage(sprite, -27 - swing, -44 + bob, 54, 55);
    }
    ctx.fillStyle = "#493028";
    roundedRect(ctx, -20, -51, 40, 6, 3);
    ctx.fill();
    ctx.fillStyle = "#63efbf";
    roundedRect(ctx, -19, -50, (38 * patrol.hp) / 100, 4, 2);
    ctx.fill();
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
