import { describe, expect, it } from "vitest";
import { renderBattle } from "./renderer";
import {
  SUGAR_POOL_RANGE_BONUS,
  compileLevel,
  createBattle,
  stepSimulation,
} from "../engine/simulation";
import { getTowerStats } from "../engine/combat";
import { getCharacter } from "../data/characters";
import { LEVELS } from "../data/levels";
import { ENEMIES } from "../data/enemies";
import { HEIGHT, STEP_MS, WIDTH } from "../constants";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { CHARACTERS } from "../data/characters";
import type { BattleState, EnemyKind, LiveEnemy } from "../types";
import { ENTRANCE_COLOR, FLIGHT_ROUTE_COLOR } from "./pathMarkers";
import { createRecordingContext as createLoggingContext } from "./recordingContext";
import { createStaticLayerCache } from "./staticLayer";
import { BUFF_COLOR, PIP_COLOR } from "./towerFx";

/**
 * 記錄型的假 canvas context。
 *
 * jsdom 沒有真的 2D context，而繪製程式碼裡的錯字（打錯方法名、傳錯參數個數）
 * TypeScript 抓不到——真正跑起來才會炸。這個 stub 讓繪製流程能在測試裡整條跑
 * 過，順便確認每隻怪、每座塔都真的有下繪製指令。
 */
function createRecordingContext() {
  const calls: string[] = [];
  const arcArgs: unknown[][] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push(`${name}(${args.length})`);
    };

  const ctx = {
    calls,
    arcArgs,
    canvas: { width: 960, height: 540 },
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    lineCap: "butt",
    lineJoin: "miter",
    lineDashOffset: 0,
    save: record("save"),
    restore: record("restore"),
    translate: record("translate"),
    scale: record("scale"),
    rotate: record("rotate"),
    // 漸層要回傳一個還能繼續呼叫 addColorStop 的東西，不然場景層畫不下去。
    createRadialGradient: (...args: unknown[]) => {
      calls.push(`createRadialGradient(${args.length})`);
      return { addColorStop: record("addColorStop") };
    },
    createLinearGradient: (...args: unknown[]) => {
      calls.push(`createLinearGradient(${args.length})`);
      return { addColorStop: record("addColorStop") };
    },
    setTransform: record("setTransform"),
    beginPath: record("beginPath"),
    closePath: record("closePath"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    arc: (...args: unknown[]) => {
      calls.push(`arc(${args.length})`);
      arcArgs.push(args);
    },
    arcTo: record("arcTo"),
    ellipse: record("ellipse"),
    quadraticCurveTo: record("quadraticCurveTo"),
    rect: record("rect"),
    fill: record("fill"),
    stroke: record("stroke"),
    fillRect: record("fillRect"),
    clearRect: record("clearRect"),
    fillText: record("fillText"),
    setLineDash: record("setLineDash"),
    drawImage: record("drawImage"),
  };

  return ctx as unknown as CanvasRenderingContext2D & {
    calls: string[];
    arcArgs: unknown[][];
  };
}

const LEVEL = compileLevel(LEVELS[0]);

function makeEnemy(kind: EnemyKind, overrides: Partial<LiveEnemy> = {}): LiveEnemy {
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

function emptyView() {
  return {
    selectedSlotId: null,
    hoveredSlotId: null,
    previewCharacterId: null,
  };
}

describe("renderBattle", () => {
  it("draws an empty prep-phase board without throwing", () => {
    const ctx = createRecordingContext();
    const state = createBattle(LEVEL, 1);

    expect(() => renderBattle(ctx, state, LEVEL, emptyView())).not.toThrow();
    expect(ctx.calls.length).toBeGreaterThan(0);
  });

  it("draws every enemy shape without throwing", () => {
    for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
      const ctx = createRecordingContext();
      const state: BattleState = {
        ...createBattle(LEVEL, 1),
        enemies: [makeEnemy(kind)],
      };

      expect(
        () => renderBattle(ctx, state, LEVEL, emptyView()),
        `繪製 ${kind} 失敗`,
      ).not.toThrow();
    }
  });

  it("draws status rings for slowed, stunned and shielded enemies", () => {
    const ctx = createRecordingContext();
    const state: BattleState = {
      ...createBattle(LEVEL, 1),
      enemies: [
        makeEnemy("gumdrop", { uid: 1, slowMs: 500, slowFactor: 0.35 }),
        makeEnemy("gumdrop", { uid: 2, stunMs: 500, x: 260 }),
        makeEnemy("macaron-queen", { uid: 3, shieldHp: 200, x: 320 }),
        makeEnemy("chocolate", { uid: 4, hp: 10, flashMs: 60, x: 380 }),
      ],
    };

    expect(() => renderBattle(ctx, state, LEVEL, emptyView())).not.toThrow();
  });

  /**
   * prefers-reduced-motion：受擊閃白與大範圍的擴散閃光不畫。
   * 彩帶與按鈕的跳動本來就有顧到，畫布裡的這些以前沒有。
   */
  describe("reduced motion", () => {
    function fillStylesUsed(
      view: ReturnType<typeof emptyView> & { reducedMotion?: boolean },
      state: BattleState,
    ) {
      const ctx = createRecordingContext();
      const fills: string[] = [];
      const fill = ctx.fill as unknown as (...args: unknown[]) => void;
      ctx.fill = ((...args: unknown[]) => {
        fills.push(String(ctx.fillStyle));
        fill(...args);
      }) as typeof ctx.fill;
      renderBattle(ctx, state, LEVEL, view);
      return { fills, ctx };
    }

    it("skips the white hit flash", () => {
      const state: BattleState = {
        ...createBattle(LEVEL, 1),
        enemies: [makeEnemy("gumdrop", { flashMs: 60 })],
      };

      const normal = fillStylesUsed(emptyView(), state);
      const reduced = fillStylesUsed(
        { ...emptyView(), reducedMotion: true },
        state,
      );

      // 白色也用在別的地方（眼睛的反光等），所以比的是「少了閃白那一筆」。
      const whites = (fills: string[]) =>
        fills.filter((style) => style === "#ffffff").length;
      expect(whites(reduced.fills)).toBe(whites(normal.fills) - 1);
      expect(reduced.fills).toHaveLength(normal.fills.length - 1);
    });

    it("does not flood the screen with a big expanding flash", () => {
      const flash = "#abcdef";
      const state: BattleState = {
        ...createBattle(LEVEL, 1),
        effects: [
          {
            uid: 1,
            kind: "splash",
            x: 640,
            y: 360,
            radius: 400,
            ageMs: 150,
            lifeMs: 300,
            color: flash,
          },
        ],
      };

      const normal = fillStylesUsed(emptyView(), state);
      const reduced = fillStylesUsed(
        { ...emptyView(), reducedMotion: true },
        state,
      );

      expect(normal.fills).toContain(flash);
      // 大範圍的實心閃光不畫，改成一圈不會動的細線，還是看得出「這裡放了招」。
      expect(reduced.fills).not.toContain(flash);
      expect(reduced.ctx.arcArgs.some((args) => args[2] === 400)).toBe(true);
    });

    it("keeps rings at a fixed size instead of sweeping them outwards", () => {
      const ring = (ageMs: number) => {
        const state: BattleState = {
          ...createBattle(LEVEL, 1),
          effects: [
            {
              uid: 1,
              kind: "heal",
              x: 640,
              y: 360,
              radius: 734,
              ageMs,
              lifeMs: 400,
              color: "#ff6f9f",
            },
          ],
        };
        const { ctx } = fillStylesUsed(
          { ...emptyView(), reducedMotion: true },
          state,
        );
        return ctx.arcArgs.filter(
          (args) => args[0] === 640 && args[1] === 360,
        );
      };

      // 隊伍大絕招的光環原本會從畫面中心掃到角落。
      expect(ring(50)).toEqual(ring(300));
    });

    it("still draws small local effects", () => {
      const pop = "#123456";
      const state: BattleState = {
        ...createBattle(LEVEL, 1),
        effects: [
          {
            uid: 1,
            kind: "splash",
            x: 300,
            y: 300,
            radius: 40,
            ageMs: 100,
            lifeMs: 300,
            color: pop,
          },
        ],
      };

      const reduced = fillStylesUsed(
        { ...emptyView(), reducedMotion: true },
        state,
      );

      expect(reduced.fills).toContain(pop);
    });
  });

  it("draws towers, projectiles and effects after a live battle step", () => {
    const state = createBattle(LEVEL, 1);
    stepSimulation(
      state,
      LEVEL,
      [
        { kind: "placeTower", slotId: "s1", characterId: "minna-no-tabo" },
        { kind: "placeTower", slotId: "s2", characterId: "usahana" },
        { kind: "startWave" },
      ],
      STEP_MS,
    );
    // 跑到塔真的開火為止，而不是猜一個秒數——第一波多久被清光會隨平衡調整而變。
    for (let i = 0; i < 60 * 30; i += 1) {
      stepSimulation(state, LEVEL, [], STEP_MS);
      if (state.enemies.length > 0 && state.projectiles.length > 0) break;
    }

    expect(state.towers).toHaveLength(2);
    expect(state.enemies.length).toBeGreaterThan(0);
    expect(state.projectiles.length).toBeGreaterThan(0);

    const busy = createRecordingContext();
    expect(() => renderBattle(busy, state, LEVEL, emptyView())).not.toThrow();

    // 圖片在 jsdom 裡永遠載不完，所以這裡走的是「還沒載到圖」的退路——正好順便
    // 確認退路本身畫得出東西。場上有東西時的繪製指令一定比空場多。
    const idle = createRecordingContext();
    renderBattle(idle, createBattle(LEVEL, 1), LEVEL, emptyView());

    expect(busy.calls.length).toBeGreaterThan(idle.calls.length);
  });

  it("draws the range preview for a selected slot, occupied or not", () => {
    const state = createBattle(LEVEL, 1);
    stepSimulation(
      state,
      LEVEL,
      [{ kind: "placeTower", slotId: "s1", characterId: "shiro" }],
      STEP_MS,
    );

    const occupied = createRecordingContext();
    expect(() =>
      renderBattle(occupied, state, LEVEL, {
        selectedSlotId: "s1",
        hoveredSlotId: null,
        previewCharacterId: null,
      }),
    ).not.toThrow();

    const empty = createRecordingContext();
    expect(() =>
      renderBattle(empty, state, LEVEL, {
        selectedSlotId: "s4",
        hoveredSlotId: "s4",
        previewCharacterId: "kuromi",
      }),
    ).not.toThrow();
  });

  it("draws the sugar-pool range bonus for both placement and occupied previews", () => {
    const pooledSlotId = [...LEVEL.rangeBonusBySlot.keys()][0];
    expect(pooledSlotId).toBeDefined();
    const pet = getCharacter("shiro");
    expect(pet).toBeDefined();
    const expectedRadius =
      getTowerStats(pet!, 1).range * (1 + SUGAR_POOL_RANGE_BONUS);

    const state = createBattle(LEVEL, 1);
    const placement = createRecordingContext();
    renderBattle(placement, state, LEVEL, {
      selectedSlotId: pooledSlotId,
      hoveredSlotId: null,
      previewCharacterId: pet!.id,
    });
    expect(placement.arcArgs.slice(-2).map((args) => args[2])).toEqual([
      expectedRadius,
      expectedRadius,
    ]);

    stepSimulation(
      state,
      LEVEL,
      [
        {
          kind: "placeTower",
          slotId: pooledSlotId,
          characterId: pet!.id,
        },
      ],
      0,
    );
    const occupied = createRecordingContext();
    renderBattle(occupied, state, LEVEL, {
      selectedSlotId: pooledSlotId,
      hoveredSlotId: null,
      previewCharacterId: null,
    });
    expect(occupied.arcArgs.slice(-2).map((args) => args[2])).toEqual([
      expectedRadius,
      expectedRadius,
    ]);
  });

  it("ignores a selected slot that no longer exists", () => {
    const ctx = createRecordingContext();
    const state = createBattle(LEVEL, 1);

    expect(() =>
      renderBattle(ctx, state, LEVEL, {
        selectedSlotId: "does-not-exist",
        hoveredSlotId: null,
        previewCharacterId: "shiro",
      }),
    ).not.toThrow();
  });
});

/**
 * 櫃檯畫在路徑終點，而十二張地圖裡有十一張的終點都貼在畫布右緣（x≈1210）。
 * 任何「往櫃檯右邊再擺一點東西」的寫法都會被畫布裁掉——之前多出來的蛋糕數
 * 「+6」就是這樣被切成一根小黑槓掛在畫面邊上。生命是 12、櫃檯只畫 6 塊，
 * 所以那行字從每一關的第一幀就在畫面上。
 */
describe("counter overflow label", () => {
  /** 記下 fillText 的絕對座標與對齊方式，用來檢查字有沒有被畫出畫布。 */
  function createTextProbe() {
    const texts: { text: string; x: number; y: number; align: string }[] = [];
    let tx = 0;
    let ty = 0;
    const stack: number[][] = [];

    const base = createRecordingContext();
    const ctx = {
      ...base,
      textAlign: "left",
      save() {
        stack.push([tx, ty]);
      },
      restore() {
        const previous = stack.pop();
        if (previous) [tx, ty] = previous;
      },
      translate(x: number, y: number) {
        tx += x;
        ty += y;
      },
      fillText(text: string, x: number, y: number) {
        texts.push({ text, x: tx + x, y: ty + y, align: ctx.textAlign });
      },
    };

    return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
  }

  // jsdom 沒有 measureText。實測 bold 12px system-ui 畫「+6」約 16.3px 寬，
  // 這裡取 24 當上限，涵蓋 "+12" 這種三個字元的情況。
  const LABEL_WIDTH = 24;

  function boxOf(entry: { x: number; align: string }) {
    if (entry.align === "center") {
      return [entry.x - LABEL_WIDTH / 2, entry.x + LABEL_WIDTH / 2];
    }
    if (entry.align === "right") return [entry.x - LABEL_WIDTH, entry.x];
    return [entry.x, entry.x + LABEL_WIDTH];
  }

  it("keeps the '+N' label fully on canvas on every map", () => {
    for (const spec of LEVELS) {
      const level = compileLevel(spec);
      const state = createBattle(level, 1);

      // 只有蛋糕多於畫得出來的 6 塊時才會有這行字；預設 12 條命一定會有。
      expect(state.cakes).toBeGreaterThan(6);

      const { ctx, texts } = createTextProbe();
      renderBattle(ctx, state, level, emptyView());

      const label = texts.find((entry) => entry.text.startsWith("+"));
      expect(label, `${spec.id} 少了多餘蛋糕的標籤`).toBeDefined();

      const [left, right] = boxOf(label!);
      expect(left, `${spec.id} 的「${label!.text}」超出畫布左緣`).toBeGreaterThanOrEqual(0);
      expect(right, `${spec.id} 的「${label!.text}」超出畫布右緣`).toBeLessThanOrEqual(WIDTH);
      expect(label!.y, `${spec.id} 的「${label!.text}」超出畫布上下緣`).toBeGreaterThanOrEqual(0);
      expect(label!.y).toBeLessThanOrEqual(HEIGHT);
    }
  });

  it("drops the label once six or fewer cakes are left", () => {
    const level = compileLevel(LEVELS[0]);
    const { ctx, texts } = createTextProbe();

    renderBattle(ctx, { ...createBattle(level, 1), cakes: 6 }, level, emptyView());

    expect(texts.filter((entry) => entry.text.startsWith("+"))).toHaveLength(0);
  });
});

describe("route hints", () => {
  const strokesOf = (state: BattleState, level = LEVEL, reducedMotion = false) => {
    const ctx = createLoggingContext();
    renderBattle(ctx, state, level, { ...emptyView(), reducedMotion });
    return ctx;
  };

  it("shows the entrance gate on every map in every phase", () => {
    for (const spec of LEVELS) {
      const level = compileLevel(spec);
      for (const phase of ["prep", "wave"] as const) {
        const ctx = strokesOf({ ...createBattle(level, 1), phase }, level);
        const gates = ctx.fills().filter((style) => style === ENTRANCE_COLOR);
        expect(gates.length, `${spec.id} ${phase}`).toBeGreaterThanOrEqual(
          level.paths.length,
        );
      }
    }
  });

  it("shows flowing direction chevrons only while preparing", () => {
    const chevrons = (ctx: ReturnType<typeof strokesOf>) =>
      ctx.log.filter(
        (call) =>
          call.name === "stroke" &&
          call.strokeStyle === ENTRANCE_COLOR &&
          call.globalAlpha === 0.9,
      ).length;

    const prep = createBattle(LEVEL, 1);
    expect(chevrons(strokesOf(prep))).toBe(LEVEL.paths.length);
    expect(chevrons(strokesOf({ ...prep, phase: "wave" }))).toBe(0);
  });

  it("draws the flight route when the wave has flying enemies, and not otherwise", () => {
    const level = LEVELS.map(compileLevel).find((candidate) =>
      candidate.spec.waves.some((wave) =>
        wave.groups.some((group) => ENEMIES[group.kind].flying),
      ),
    )!;
    const flyingWave = level.spec.waves.findIndex((wave) =>
      wave.groups.some((group) => ENEMIES[group.kind].flying),
    );
    const groundWave = level.spec.waves.findIndex(
      (wave) => !wave.groups.some((group) => ENEMIES[group.kind].flying),
    );
    const routes = (waveIndex: number, phase: BattleState["phase"]) =>
      strokesOf({ ...createBattle(level, 1), waveIndex, phase }, level)
        .log.filter(
          (call) =>
            call.name === "stroke" && call.strokeStyle === FLIGHT_ROUTE_COLOR,
        )
        .map((call) => call.globalAlpha);

    expect(routes(flyingWave, "prep")).toHaveLength(1);
    expect(routes(flyingWave, "wave")).toHaveLength(1);
    // 開打之後淡下來，不跟怪搶畫面。
    expect(routes(flyingWave, "wave")[0]).toBeLessThan(
      routes(flyingWave, "prep")[0],
    );
    expect(routes(flyingWave, "cleared")).toHaveLength(0);
    if (groundWave >= 0) expect(routes(groundWave, "prep")).toHaveLength(0);
  });
});

describe("reduced motion, whole frame", () => {
  it("draws an identical frame at any time: nothing on the board animates by itself", () => {
    for (const spec of LEVELS) {
      const level = compileLevel(spec);
      const frame = (timeMs: number) => {
        const ctx = createLoggingContext();
        const state: BattleState = {
          ...createBattle(level, 1),
          timeMs,
          enemies: (Object.keys(ENEMIES) as EnemyKind[]).map((kind, index) =>
            makeEnemy(kind, {
              uid: index + 1,
              x: 100 + index * 90,
              stunMs: index % 2 ? 300 : 0,
              slowMs: 300,
              dotMs: 300,
            }),
          ),
        };
        renderBattle(ctx, state, level, { ...emptyView(), reducedMotion: true });
        return ctx.signature();
      };

      expect(frame(54_321), spec.id).toBe(frame(0));
    }
  });

  it("does animate when motion is allowed", () => {
    const frame = (timeMs: number) => {
      const ctx = createLoggingContext();
      renderBattle(ctx, { ...createBattle(LEVEL, 1), timeMs }, LEVEL, emptyView());
      return ctx.signature();
    };
    expect(frame(350)).not.toBe(frame(0));
  });
});

describe("static layer", () => {
  function setup() {
    const builds: ReturnType<typeof createLoggingContext>[] = [];
    const layer = createStaticLayerCache((width, height) => {
      const ctx = createLoggingContext({ width, height });
      builds.push(ctx);
      return { canvas: ctx.canvas as unknown as CanvasImageSource, ctx };
    });
    return { layer, builds };
  }

  it("is not rebuilt on consecutive frames", () => {
    const { layer, builds } = setup();
    const state = createBattle(LEVEL, 1);
    const frames: ReturnType<typeof createLoggingContext>[] = [];
    const canvas = { width: 1920, height: 1080 };

    for (let i = 0; i < 4; i += 1) {
      stepSimulation(state, LEVEL, [], STEP_MS);
      const ctx = createLoggingContext(canvas);
      renderBattle(ctx, state, LEVEL, emptyView(), layer);
      frames.push(ctx);
    }

    expect(layer.builds).toBe(1);
    expect(builds).toHaveLength(1);
    for (const ctx of frames) {
      // 每一幀開頭就是把快取貼上來。
      expect(ctx.calls[0]).toBe("drawImage(5)");
      // 地板的 fillRect 只發生在離屏那一張上。
      expect(ctx.calls).not.toContain("fillRect(4)");
    }
    expect(builds[0].calls).toContain("fillRect(4)");
  });

  it("moves the floor, path, props and markers off the per-frame pass", () => {
    const { layer, builds } = setup();
    const state = createBattle(LEVEL, 1);
    const cached = createLoggingContext({ width: 1280, height: 720 });
    renderBattle(cached, state, LEVEL, emptyView(), layer);

    const direct = createLoggingContext({ width: 1280, height: 720 });
    renderBattle(direct, state, LEVEL, emptyView());

    // 沒有快取時所有東西都畫在主畫布上；有快取時大半搬到離屏那張，而且只畫一次。
    expect(cached.log.length + builds[0].log.length).toBe(
      direct.log.length + 2, // + setTransform 與 drawImage
    );
    expect(cached.log.length).toBeLessThan(direct.log.length * 0.5);
    expect(builds[0].fills()).toContain(ENTRANCE_COLOR);
  });

  it("rebuilds for a different level and for a different pixel size", () => {
    const { layer } = setup();
    const other = compileLevel(LEVELS[1]);
    const canvas = { width: 1280, height: 720 };

    renderBattle(createLoggingContext(canvas), createBattle(LEVEL, 1), LEVEL, emptyView(), layer);
    renderBattle(createLoggingContext(canvas), createBattle(other, 1), other, emptyView(), layer);
    expect(layer.builds).toBe(2);

    // devicePixelRatio 從 1 變 2：同一關，但像素尺寸不同。
    canvas.width = 2560;
    canvas.height = 1440;
    renderBattle(createLoggingContext(canvas), createBattle(other, 1), other, emptyView(), layer);
    renderBattle(createLoggingContext(canvas), createBattle(other, 1), other, emptyView(), layer);
    expect(layer.builds).toBe(3);
  });

  it("creates no gradient objects anywhere in a busy frame", () => {
    for (const spec of LEVELS) {
      const level = compileLevel(spec);
      const ctx = createLoggingContext();
      const state: BattleState = {
        ...createBattle(level, 1),
        phase: "wave",
        enemies: (Object.keys(ENEMIES) as EnemyKind[]).map((kind, index) =>
          makeEnemy(kind, { uid: index + 1, shieldHp: 10, hp: 1 }),
        ),
      };
      renderBattle(ctx, state, level, emptyView());
      expect(
        ctx.calls.filter((call) => call.startsWith("create")),
        spec.id,
      ).toHaveLength(0);
    }
  });
});

describe("tower feedback", () => {
  const cheer = CHARACTERS.find(
    (pet) => ARCHETYPE_BY_ELEMENT[pet.elements[0]] === "cheer",
  )!;
  const shooter = CHARACTERS.find(
    (pet) => ARCHETYPE_BY_ELEMENT[pet.elements[0]] === "rapid",
  )!;

  function battle(...placements: [string, string][]) {
    const state = createBattle(LEVEL, 1);
    state.frosting = 99_999;
    stepSimulation(
      state,
      LEVEL,
      placements.map(([slotId, characterId]) => ({
        kind: "placeTower" as const,
        slotId,
        characterId,
      })),
      0,
    );
    expect(state.towers).toHaveLength(placements.length);
    return state;
  }

  const draw = (state: BattleState) => {
    const ctx = createLoggingContext();
    renderBattle(ctx, state, LEVEL, emptyView());
    return ctx;
  };
  const buffMarks = (ctx: ReturnType<typeof draw>) =>
    ctx.fills().filter((style) => style === BUFF_COLOR).length;

  it("draws level pips on every tower", () => {
    const state = battle(["s1", shooter.id], ["s2", shooter.id]);
    const lit = draw(state).log.filter(
      (call) => call.name === "arc" && call.fillStyle === PIP_COLOR,
    );
    expect(lit).toHaveLength(2);

    state.towers[0].level = 3;
    expect(
      draw(state).log.filter(
        (call) => call.name === "arc" && call.fillStyle === PIP_COLOR,
      ),
    ).toHaveLength(4);
  });

  it("marks a tower that a cheer tower is speeding up", () => {
    // 每個塔位輪流當應援塔，找一組「s? 圈得到別人」的配置。
    const alone = battle(["s1", shooter.id]);
    expect(buffMarks(draw(alone))).toBe(0);

    const pair = LEVEL.slots
      .flatMap((a) => LEVEL.slots.map((b) => [a, b] as const))
      .filter(([a, b]) => a.id !== b.id)
      .sort(
        ([a1, b1], [a2, b2]) =>
          Math.hypot(a1.x - b1.x, a1.y - b1.y) -
          Math.hypot(a2.x - b2.x, a2.y - b2.y),
      )[0];
    const state = battle([pair[0].id, cheer.id], [pair[1].id, shooter.id]);
    expect(buffMarks(draw(state))).toBe(1);
  });

  it("marks every attacking tower during the choir ultimate, but not the cheer tower", () => {
    const state = battle(["s1", shooter.id], ["s2", shooter.id]);
    state.choirMs = 3000;
    expect(buffMarks(draw(state))).toBe(2);
  });

  it("marks a tower in its own frenzy", () => {
    const state = battle(["s1", shooter.id], ["s2", shooter.id]);
    state.towers[1].frenzyMs = 2000;
    expect(buffMarks(draw(state))).toBe(1);
  });

  it("adds a muzzle effect while a tower is recoiling", () => {
    const state = battle(["s1", shooter.id]);
    const idle = draw(state).log.length;
    state.towers[0].recoilMs = 100;
    expect(draw(state).log.length).toBeGreaterThan(idle);
  });

  it("previews the range of the character being chosen for an empty slot", () => {
    const state = createBattle(LEVEL, 1);
    const ctx = createLoggingContext();
    renderBattle(ctx, state, LEVEL, {
      selectedSlotId: "s2",
      hoveredSlotId: null,
      previewCharacterId: shooter.id,
    });
    const slot = LEVEL.slotById.get("s2")!;
    const ring = ctx.arcArgs[ctx.arcArgs.length - 1];
    expect(ring.slice(0, 2)).toEqual([slot.x, slot.y]);
    expect(ring[2]).toBeGreaterThan(60);

    // 沒說要放誰就沒有圈可畫。
    const blank = createLoggingContext();
    renderBattle(blank, state, LEVEL, {
      selectedSlotId: "s2",
      hoveredSlotId: null,
      previewCharacterId: null,
    });
    expect(blank.log.length).toBeLessThan(ctx.log.length);
  });
});

/**
 * 糖果碎屑刻意不佔模擬狀態——位置全部由 effect 的 uid 推導。
 * 好處是存檔小、測試不用管；代價是這段推導只有繪製時才跑得到，所以要測。
 */
describe("candy crumbs on a defeated enemy", () => {
  function stateWithPop(uid: number, ageMs: number): BattleState {
    return {
      ...createBattle(LEVEL, 1),
      effects: [
        {
          uid,
          kind: "pop",
          x: 300,
          y: 200,
          radius: 24,
          ageMs,
          lifeMs: 350,
          color: "#a8e06a",
        },
      ],
    };
  }

  it("draws several crumbs rather than one blob", () => {
    const ctx = createRecordingContext();
    renderBattle(ctx, stateWithPop(1, 100), LEVEL, emptyView());

    const arcs = ctx.calls.filter((call) => call.startsWith("arc(")).length;
    const bare = createRecordingContext();
    renderBattle(bare, createBattle(LEVEL, 1), LEVEL, emptyView());
    const baseArcs = bare.calls.filter((call) => call.startsWith("arc(")).length;

    expect(arcs - baseArcs).toBeGreaterThanOrEqual(5);
  });

  it("stays deterministic for the same effect", () => {
    const first = createRecordingContext();
    const second = createRecordingContext();

    renderBattle(first, stateWithPop(42, 120), LEVEL, emptyView());
    renderBattle(second, stateWithPop(42, 120), LEVEL, emptyView());

    expect(second.calls).toEqual(first.calls);
  });

  it("survives the whole lifetime of the effect without throwing", () => {
    for (const ageMs of [0, 1, 175, 349]) {
      const ctx = createRecordingContext();
      expect(() =>
        renderBattle(ctx, stateWithPop(7, ageMs), LEVEL, emptyView()),
      ).not.toThrow();
    }
  });
});

describe("beams", () => {
  it("draws a sniper shot and a chain without throwing", () => {
    const ctx = createRecordingContext();
    const state: BattleState = {
      ...createBattle(LEVEL, 1),
      beams: [
        {
          uid: 1,
          points: [
            { x: 100, y: 100 },
            { x: 240, y: 160 },
          ],
          color: "#ffe8a3",
          width: 3.5,
          ageMs: 40,
          lifeMs: 160,
        },
        {
          uid: 2,
          points: [
            { x: 100, y: 100 },
            { x: 240, y: 160 },
            { x: 300, y: 210 },
            { x: 350, y: 190 },
          ],
          color: "#f7c948",
          width: 2.5,
          ageMs: 10,
          lifeMs: 160,
        },
      ],
    };

    expect(() => renderBattle(ctx, state, LEVEL, emptyView())).not.toThrow();
  });

  it("ignores a beam with too few points to draw a line", () => {
    const ctx = createRecordingContext();
    const state: BattleState = {
      ...createBattle(LEVEL, 1),
      beams: [
        {
          uid: 1,
          points: [{ x: 100, y: 100 }],
          color: "#fff",
          width: 3,
          ageMs: 0,
          lifeMs: 160,
        },
      ],
    };

    expect(() => renderBattle(ctx, state, LEVEL, emptyView())).not.toThrow();
  });
});
