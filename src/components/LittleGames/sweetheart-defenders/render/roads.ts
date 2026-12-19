import { PATH_WIDTH } from "../constants";
import type { CompiledLevel } from "../engine/simulation";
import type { Vec2 } from "../types";
import { getPathEntries } from "./pathMarkers";

// Sample each bend inside the collision corridor. Paint a whole band across
// every route before the next one so forks have no internal borders.
export function roadSamples(points: Vec2[]) {
  const samples: Vec2[] = [];
  let start = points[0];
  function segment(end: Vec2, control?: Vec2) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    const steps = Math.ceil(length / 6);
    for (let i = 0; i < steps; i++) {
      const t = i / steps, u = 1 - t;
      const x = start.x + dx * t, y = start.y + dy * t;
      const envelope = Math.sin(Math.PI * t);
      const drift = envelope * envelope * Math.min(1, length / 180)
        * (10 * Math.sin(x / 91 + y / 64) + 3 * Math.sin(y / 27 - x / 39));
      samples.push(control ? {
        x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
        y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
      } : { x: x - drift * dy / length, y: y + drift * dx / length });
    }
    start = end;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const trim = (p: Vec2) => {
      const dx = p.x - b.x, dy = p.y - b.y;
      const ratio = Math.min(0.35, 48 / Math.hypot(dx, dy));
      return { x: b.x + dx * ratio, y: b.y + dy * ratio };
    };
    segment(trim(a));
    segment(trim(c), b);
  }
  segment(points[points.length - 1]);
  samples.push(start);
  return samples;
}

// Each cross-section uses the local road normal. All layers share the same
// irregular bank instead of stamping separate rows of circles along the path.
function profile(points: Vec2[], hasDen: boolean, random: () => number) {
  const samples = roadSamples(points);
  const gate = samples[samples.length - 1];
  let distance = 0;
  return samples.map(({ x, y }, i) => {
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    distance += Math.hypot(x - prev.x, y - prev.y);
    const angle = Math.atan2(next.y - prev.y, next.x - prev.x);
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    // The first section sits under the cave. Widen gradually from its mouth.
    const entrance = hasDen ? Math.min(1, distance / 60) : 1;
    const taper = Math.min(entrance, Math.hypot(gate.x - x, gate.y - y) / 70);
    const bank = (side: number) => {
      const wave = 2 * Math.sin(x / 23 + side * y / 32 + side)
        + 1.4 * Math.sin(y / 9 - side * x / 12);
      const radius = (PATH_WIDTH / 2 + wave + random() * 3 - 1.5) * (0.48 + 0.52 * taper);
      const shoulder = 2 + random() * 3;
      return [radius + 1.5, radius, radius - shoulder, radius - shoulder - 1 - random() * 5]
        .map(r => ({ x: x + side * nx * r, y: y + side * ny * r }));
    };
    return { left: bank(-1), right: bank(1), x, y, nx, ny, distance };
  });
}

type Road = ReturnType<typeof profile>;

function traceRoad(ctx: CanvasPath, road: Road, layer: number) {
  const start = road[0].left[layer];
  ctx.moveTo(start.x, start.y);
  for (const side of ["left", "right"] as const) {
    const forward = side === "left";
    const step = forward ? 1 : -1;
    const end = forward ? road.length - 1 : 0;
    let i = forward ? 0 : road.length - 1;
    ctx.lineTo(road[i][side][layer].x, road[i][side][layer].y);
    for (; i !== end; i += step) {
      const p = road[i][side][layer];
      const q = road[i + step][side][layer];
      ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
    }
    const last = road[end][side][layer];
    ctx.lineTo(last.x, last.y);
  }
  ctx.closePath();
}

function gravel(ctx: CanvasRenderingContext2D, road: Road, random: () => number) {
  for (const { x, y, nx, ny, distance } of road) {
    if (distance < 50 || random() > 0.31) continue;
    const side = random() < 0.5 ? -1 : 1;
    const offset = side * (random() < 0.85 ? 17 + random() * 8 : random() * 12);
    const count = 1 + Math.floor(random() * 3);
    for (let i = 0; i < count; i++) {
      const px = x + offset * nx + i * 4;
      const py = y + offset * ny + random() * 6 - 3;
      const r = (1 + random() * 2.4) / (1 + i * 0.6);
      ctx.fillStyle = "#53331832";
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * 0.64, 0, 0, 2 * Math.PI);
      ctx.fill();
      if (r < 1.7) continue;
      ctx.fillStyle = "#fffbe373";
      ctx.beginPath();
      ctx.ellipse(px - 0.25, py - 0.8, r * 0.78, r * 0.46, 0, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

// Share the visible road geometry with the range and chapter overlays. A
// single fill keeps intersections from receiving the translucent tint twice.
const roadBeds = new WeakMap<CompiledLevel, Path2D | Road[]>();
export function tintRoad(ctx: CanvasRenderingContext2D, level: CompiledLevel, color: string) {
  const bed = roadBeds.get(level);
  if (!bed) return;
  ctx.fillStyle = color;
  if (Array.isArray(bed)) {
    ctx.beginPath();
    for (const road of bed) traceRoad(ctx, road, 2);
    ctx.fill();
  } else {
    ctx.fill(bed);
  }
}

export function drawPaths(ctx: CanvasRenderingContext2D, level: CompiledLevel, hasDen: boolean) {
  const chapter = level.spec.chapter;
  const snow = chapter === "parlour-hall" || chapter === "candy-cane-pass";
  const colors = snow ? ["#7895a0", "#b9ced6", "#dce6ea", "#eef2f2"]
    : chapter === "cookie-corridor" ? ["#995e34", "#d4984a", "#f6c769", "#ffe498"]
    : ["#846432", "#d8a452", "#efc76c", "#f7d781"];
  let seed = 491;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const entries = getPathEntries(level);
  const roads = level.paths.map(({ points }, i) => {
    const { x, y, angle } = entries[i];
    const start = hasDen ? { x: x + 10 * Math.cos(angle), y: y + 10 * Math.sin(angle) } : { x, y };
    return profile([start, ...points.slice(1)], hasDen, random);
  });
  ctx.save();
  for (const [layer, color] of colors.entries()) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const road of roads) traceRoad(ctx, road, layer);
    ctx.fill();
  }
  if (typeof Path2D === "undefined") {
    roadBeds.set(level, roads);
  } else {
    const bed = new Path2D();
    for (const road of roads) traceRoad(bed, road, 2);
    roadBeds.set(level, bed);
  }
  for (const road of roads) gravel(ctx, road, random);
  ctx.restore();
}
