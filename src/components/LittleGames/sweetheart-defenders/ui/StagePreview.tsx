import { useEffect, useRef } from "react";
import { HEIGHT, WIDTH } from "../constants";
import { compileLevel, createBattle } from "../engine/simulation";
import { renderBattle, sceneUrl } from "../render/renderer";
import { waitForSprite } from "../render/sprites";
import type { LevelSpec } from "../types";

export function StagePreview({ level }: { level: LevelSpec }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (typeof CanvasRenderingContext2D === "undefined") return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    let active = true;
    const assets = [
      sceneUrl(level),
      "/sweetheart/biscuit.webp",
      "/sweetheart/terrain.webp",
      "/sweetheart/regalia.webp",
    ];
    void Promise.all(assets.map(waitForSprite)).then(() => {
      if (!active) return;
      const compiled = compileLevel(level);
      ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
      renderBattle(ctx, createBattle(compiled, 1), compiled, {
        selectedSlotId: null,
        hoveredSlotId: null,
        previewCharacterId: null,
        reducedMotion: true,
      });
    });
    return () => {
      active = false;
    };
  }, [level]);

  return (
    <canvas
      key={level.id}
      ref={canvas}
      width={WIDTH / 2}
      height={HEIGHT / 2}
      aria-hidden="true"
      className="td-landscape"
      style={{ backgroundImage: `url(${sceneUrl(level)})` }}
    />
  );
}
