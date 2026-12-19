import { describe, expect, it } from "vitest";
import { ENEMIES } from "../data/enemies";
import type { EnemyKind, LiveEnemy } from "../types";
import {
  ENEMY_ART,
  SHIELD_COLOR,
  STUN_STAR_COLOR,
  computeEnemyPose,
  drawEnemy,
  drawEnemyArt,
  shieldRatio,
  type EnemyPose,
} from "./enemyArt";
import { createRecordingContext } from "./recordingContext";

const KINDS = Object.keys(ENEMIES) as EnemyKind[];

function makeEnemy(
  kind: EnemyKind,
  overrides: Partial<LiveEnemy> = {},
): LiveEnemy {
  const spec = ENEMIES[kind];
  return {
    uid: 1,
    kind,
    hp: spec.hp,
    maxHp: spec.hp,
    shieldHp: 0,
    pathIndex: 0,
    distance: 100,
    remaining: 500,
    x: 200,
    y: 150,
    slows: [],
    slowMs: 0,
    slowFactor: 0,
    stunMs: 0,
    stunImmuneMs: 0,
    noReward: false,
    summonBounty: 0,
    dotDps: 0,
    dotMs: 0,
    dotColor: "#7ac77a",
    armorShred: 0,
    nextSummonMs: 0,
    nextShieldMs: 0,
    flashMs: 0,
    ...overrides,
  };
}

function restPose(): EnemyPose {
  return { bob: 0, frame: 0, squash: 0, spin: 0, pulse: 0.5, clock: 0 };
}

function draw(
  kind: EnemyKind,
  overrides: Partial<LiveEnemy> = {},
  timeMs = 1000,
  reducedMotion = false,
) {
  const ctx = createRecordingContext();
  drawEnemy(ctx, makeEnemy(kind, overrides), ENEMIES[kind], timeMs, reducedMotion);
  return ctx;
}

describe("enemy art mapping", () => {
  it("has a dedicated design for every enemy id, so none ships as a fallback blob", () => {
    for (const kind of KINDS) {
      expect(ENEMY_ART[kind], `${kind} 沒有對應的畫法`).toBeDefined();
      expect(ENEMY_ART[kind].look.length).toBeGreaterThan(10);
    }
    expect(Object.keys(ENEMY_ART).sort()).toEqual([...KINDS].sort());
  });

  it("draws a different silhouette for every type", () => {
    const signatures = new Map<string, EnemyKind>();

    for (const kind of KINDS) {
      const ctx = createRecordingContext();
      // 同一個半徑、同一組顏色：差異只能來自形狀本身。
      drawEnemyArt(ctx, kind, 20, ENEMIES.gumdrop.palette, restPose());
      expect(ctx.fills().length, `${kind} 沒有畫出東西`).toBeGreaterThan(2);

      const signature = ctx.signature();
      const twin = signatures.get(signature);
      expect(twin, `${kind} 跟 ${twin} 畫出來一模一樣`).toBeUndefined();
      signatures.set(signature, kind);
    }
  });

  it("gives every type a face (dark eyes)", () => {
    for (const kind of KINDS) {
      const ctx = createRecordingContext();
      drawEnemyArt(ctx, kind, 20, ENEMIES[kind].palette, restPose());
      expect(ctx.fills(), `${kind} 沒有眼睛`).toContain("#3b2f37");
    }
  });

  it("stays cheap: no gradients and a bounded number of fills per enemy", () => {
    for (const kind of KINDS) {
      const ctx = draw(kind, {
        hp: 1,
        shieldHp: 50,
        slowMs: 300,
        dotMs: 300,
        stunMs: 300,
      });
      expect(ctx.calls.some((call) => call.startsWith("create"))).toBe(false);
      expect(ctx.fills().length + ctx.strokes().length).toBeLessThan(45);
    }
  });
});

describe("enemy states", () => {
  const extra = (
    state: Partial<LiveEnemy>,
    kind: EnemyKind = "gumdrop",
  ) => {
    const plain = draw(kind);
    const withState = draw(kind, state);
    return {
      plain,
      withState,
      added: withState.log.length - plain.log.length,
    };
  };

  it("shows no health bar at full health and one once damaged", () => {
    const { plain, withState } = extra({ hp: 10 });
    expect(plain.fills()).not.toContain("#ef5f6b");
    expect(withState.fills()).toContain("#ef5f6b");
  });

  it("scales the health bar with remaining hp", () => {
    const widthOf = (hp: number) => {
      const ctx = draw("chocolate", { hp });
      // 血條是最後畫的圓角矩形；arcTo 的第一筆 x 就是右緣。
      const firstArcTo = ctx.argsOf("arcTo").slice(-4)[0];
      return firstArcTo[0] as number;
    };
    expect(widthOf(120)).toBeGreaterThan(widthOf(40));
  });

  it("always shows the bar on a boss", () => {
    const ctx = draw("pudding-king");
    expect(ctx.fills()).toContain("#67c96a");
  });

  it("draws a shield overlay that visibly depletes", () => {
    const sweep = (shieldHp: number) => {
      const ctx = draw("macaron-queen", { shieldHp });
      const arcs = ctx.log.filter(
        (call) => call.name === "arc" && call.strokeStyle === SHIELD_COLOR,
      );
      // 護盾弧：從 12 點鐘方向掃出去，掃多遠 = 剩多少。
      const partial = arcs
        .map((call) => (call.args[4] as number) - (call.args[3] as number))
        .filter((value) => value > 0);
      return Math.min(...partial);
    };

    expect(draw("macaron-queen").strokes()).not.toContain(SHIELD_COLOR);
    expect(draw("macaron-queen", { shieldHp: 320 }).strokes()).toContain(
      SHIELD_COLOR,
    );
    expect(sweep(320)).toBeCloseTo(Math.PI * 2);
    expect(sweep(80)).toBeCloseTo(Math.PI / 2);
    expect(sweep(80)).toBeLessThan(sweep(200));
  });

  it("computes the shield ratio against the type's full shield", () => {
    const spec = ENEMIES["macaron-queen"];
    expect(shieldRatio(makeEnemy("macaron-queen", { shieldHp: 160 }), spec)).toBe(0.5);
    expect(shieldRatio(makeEnemy("macaron-queen", { shieldHp: 9999 }), spec)).toBe(1);
    expect(shieldRatio(makeEnemy("macaron-queen"), spec)).toBe(0);
    // 沒有護盾設定的怪拿到護盾時，當成滿的畫。
    expect(
      shieldRatio(makeEnemy("gumdrop", { shieldHp: 5 }), ENEMIES.gumdrop),
    ).toBe(1);
  });

  it("frosts a slowed enemy", () => {
    const { plain, withState, added } = extra({ slowMs: 400, slowFactor: 0.4 });
    expect(added).toBeGreaterThan(0);
    expect(plain.fills()).not.toContain("#9fdcff");
    expect(withState.fills()).toContain("#9fdcff");
  });

  it("puts stars over a stunned enemy instead of the frost", () => {
    const { plain, withState } = extra({ stunMs: 400, slowMs: 400 });
    expect(plain.fills()).not.toContain(STUN_STAR_COLOR);
    expect(withState.fills()).toContain(STUN_STAR_COLOR);
  });

  it("shows damage over time in the colour of its source", () => {
    const { plain, withState } = extra({ dotMs: 400, dotColor: "#f58a6b" });
    expect(plain.fills()).not.toContain("#f58a6b");
    expect(withState.fills()).toContain("#f58a6b");

    // 毒往下滴、灼燒往上竄：兩種畫出來不能只差顏色。
    const toxin = draw("gumdrop", { dotMs: 400, dotColor: "#7ac77a" });
    const strip = (signature: string) => signature.replace(/#[0-9a-f]{6}/g, "");
    expect(strip(toxin.signature())).not.toBe(strip(withState.signature()));
  });

  it("flashes white on hit, but not under reduced motion", () => {
    const whites = (ctx: ReturnType<typeof draw>) =>
      ctx.fills().filter((style) => style === "#ffffff").length;
    const idle = draw("gumdrop");
    const hit = draw("gumdrop", { flashMs: 60 });
    const reduced = draw("gumdrop", { flashMs: 60 }, 1000, true);

    expect(whites(hit)).toBe(whites(idle) + 1);
    expect(whites(reduced)).toBe(whites(draw("gumdrop", {}, 1000, true)));
  });

  it("lifts a flying enemy off its shadow", () => {
    const shadowY = (kind: EnemyKind) => {
      const ctx = draw(kind, {}, 0, true);
      const shadow = ctx.log.find(
        (call) => call.name === "ellipse" && call.fillStyle.startsWith("rgba(0,0,0"),
      );
      expect(shadow, `${kind} 沒有影子`).toBeDefined();
      return (shadow!.args[1] as number) / ENEMIES[kind].radius;
    };

    expect(shadowY("frosting-ghost")).toBeGreaterThan(shadowY("gumdrop") + 0.4);
  });

  it("rings a boss with an aura", () => {
    const aura = (kind: EnemyKind) =>
      draw(kind).log.filter(
        (call) => call.name === "stroke" && call.strokeStyle === "#ffd34d",
      ).length;

    expect(aura("gumdrop")).toBe(0);
    for (const kind of KINDS.filter((id) => ENEMIES[id].boss)) {
      expect(aura(kind), `${kind} 沒有光環`).toBeGreaterThan(0);
      expect(ENEMIES[kind].radius).toBeGreaterThan(ENEMIES.chocolate.radius);
    }
  });
});

describe("walk animation", () => {
  it("alternates between two frames over time", () => {
    const pose = restPose();
    const frames = new Set<number>();
    const bobs = new Set<number>();
    for (let timeMs = 0; timeMs < 2000; timeMs += 50) {
      computeEnemyPose(pose, ENEMIES.gumdrop, 3, timeMs, false, false);
      frames.add(pose.frame);
      bobs.add(pose.bob);
    }
    expect([...frames].sort()).toEqual([0, 1]);
    // 走路是兩格動畫：只有兩種高度，不是連續的正弦波。
    expect(bobs.size).toBe(2);
  });

  it("keeps enemies out of step with each other", () => {
    const a = restPose();
    const b = restPose();
    let differs = false;
    for (let timeMs = 0; timeMs < 1000; timeMs += 50) {
      computeEnemyPose(a, ENEMIES.gumdrop, 1, timeMs, false, false);
      computeEnemyPose(b, ENEMIES.gumdrop, 2, timeMs, false, false);
      if (a.frame !== b.frame) differs = true;
    }
    expect(differs).toBe(true);
  });

  it("makes a flying enemy hover smoothly", () => {
    const pose = restPose();
    const bobs = new Set<number>();
    for (let timeMs = 0; timeMs < 2000; timeMs += 50) {
      computeEnemyPose(pose, ENEMIES["frosting-ghost"], 1, timeMs, false, false);
      bobs.add(Math.round(pose.bob * 100));
      expect(Math.abs(pose.bob)).toBeLessThanOrEqual(
        ENEMIES["frosting-ghost"].radius * 0.2,
      );
    }
    expect(bobs.size).toBeGreaterThan(5);
  });

  it("freezes a stunned enemy in place", () => {
    const pose = restPose();
    for (let timeMs = 0; timeMs < 1000; timeMs += 70) {
      computeEnemyPose(pose, ENEMIES.gumdrop, 1, timeMs, true, false);
      expect(pose.bob).toBe(0);
      expect(pose.frame).toBe(0);
    }
  });

  it("reuses the pose object instead of allocating one per enemy per frame", () => {
    const pose = restPose();
    expect(computeEnemyPose(pose, ENEMIES.gumdrop, 1, 500, false, false)).toBe(pose);
  });

  it("yields no time-dependent offsets under reduced motion", () => {
    const pose = restPose();
    for (const kind of KINDS) {
      for (const timeMs of [0, 130, 777, 4321]) {
        computeEnemyPose(pose, ENEMIES[kind], 5, timeMs, false, true);
        expect(pose).toEqual(restPose());
      }
    }
  });

  it("draws exactly the same picture at any time under reduced motion", () => {
    const busy: Partial<LiveEnemy> = {
      hp: 5,
      shieldHp: 100,
      slowMs: 300,
      dotMs: 300,
    };
    for (const kind of KINDS) {
      for (const state of [busy, { stunMs: 300, dotMs: 200, dotColor: "#f58a6b" }]) {
        const early = draw(kind, state, 0, true).signature();
        const late = draw(kind, state, 98_765, true).signature();
        expect(late, `${kind} 在減少動態下還會動`).toBe(early);
      }
    }
  });

  it("does move over time when motion is allowed", () => {
    const early = draw("gumdrop", { stunMs: 300 }, 0).signature();
    const late = draw("gumdrop", { stunMs: 300 }, 450).signature();
    expect(late).not.toBe(early);
  });
});

describe("enemy entrances", () => {
  it.each([{ x: 10, y: 90 }, { x: 500, y: 10 }])("keeps the sprite inside the opening at %o", (point) => {
    const ctx = createRecordingContext();
    const sprite = document.createElement("canvas");
    const spec = ENEMIES.gumdrop;
    drawEnemy(ctx, makeEnemy("gumdrop", point), spec, 0, true, sprite, 100, 100);
    expect(ctx.argsOf("drawImage")).toHaveLength(1);
    const [scale] = ctx.argsOf("scale")[0] as number[];
    expect(scale).toBeGreaterThan(0);
    expect(scale * spec.radius).toBeLessThanOrEqual(Math.min(point.x, point.y));
    expect(ctx.argsOf("restore")).toHaveLength(ctx.argsOf("save").length);
  });
});
