/**
 * 測試專用：記錄型的假 2D context。
 *
 * jsdom 沒有真的 canvas，而繪製程式看不到畫面——能驗的只有「下了哪些繪製
 * 指令、參數是什麼、當下的顏色是什麼」。這個假 context 把每一筆都記下來，
 * 測試就能比對「狀態 A 比狀態 B 多畫了什麼」「兩個時間點畫出來一不一樣」。
 *
 * 只給 *.test.ts 用，遊戲本體不會 import 它。
 */
export type RecordedCall = {
  name: string;
  args: unknown[];
  fillStyle: string;
  strokeStyle: string;
  globalAlpha: number;
};

export type RecordingContext = CanvasRenderingContext2D & {
  log: RecordedCall[];
  /** `name(參數個數)`，跟 renderer.test.ts 舊的記錄格式相同 */
  calls: string[];
  arcArgs: unknown[][];
  /** 這個名字的指令各自的參數 */
  argsOf(name: string): unknown[][];
  /** 每次 fill() 當下的 fillStyle */
  fills(): string[];
  /** 每次 stroke() 當下的 strokeStyle */
  strokes(): string[];
  /** 整份記錄壓成字串，用來比對兩次繪製是否完全相同 */
  signature(): string;
};

const METHODS = [
  "save",
  "restore",
  "translate",
  "scale",
  "rotate",
  "setTransform",
  "beginPath",
  "closePath",
  "moveTo",
  "lineTo",
  "arc",
  "arcTo",
  "ellipse",
  "quadraticCurveTo",
  "bezierCurveTo",
  "rect",
  "fill",
  "stroke",
  "clip",
  "fillRect",
  "clearRect",
  "strokeRect",
  "fillText",
  "setLineDash",
  "drawImage",
] as const;

export function createRecordingContext(
  canvas: unknown = { width: 1280, height: 720 },
): RecordingContext {
  const log: RecordedCall[] = [];
  const calls: string[] = [];
  const arcArgs: unknown[][] = [];

  const ctx: Record<string, unknown> = {
    log,
    calls,
    arcArgs,
    canvas,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    lineCap: "butt",
    lineJoin: "miter",
    lineDashOffset: 0,
  };

  const push = (name: string, args: unknown[]) => {
    log.push({
      name,
      args,
      fillStyle: String(ctx.fillStyle),
      strokeStyle: String(ctx.strokeStyle),
      globalAlpha: Number(ctx.globalAlpha),
    });
    calls.push(`${name}(${args.length})`);
    if (name === "arc") arcArgs.push(args);
  };

  for (const name of METHODS) {
    ctx[name] = (...args: unknown[]) => push(name, args);
  }

  // 漸層要回傳還能繼續 addColorStop 的東西。
  for (const name of ["createRadialGradient", "createLinearGradient"]) {
    ctx[name] = (...args: unknown[]) => {
      push(name, args);
      return { addColorStop: (...stop: unknown[]) => push("addColorStop", stop) };
    };
  }

  ctx.argsOf = (name: string) =>
    log.filter((call) => call.name === name).map((call) => call.args);
  ctx.fills = () =>
    log.filter((call) => call.name === "fill").map((call) => call.fillStyle);
  ctx.strokes = () =>
    log.filter((call) => call.name === "stroke").map((call) => call.strokeStyle);
  ctx.signature = () =>
    log
      .map(
        (call) =>
          `${call.name}(${call.args
            .map((arg) =>
              typeof arg === "number" ? arg.toFixed(3) : JSON.stringify(arg),
            )
            .join(",")})|${call.fillStyle}|${call.strokeStyle}|${call.globalAlpha.toFixed(3)}`,
      )
      .join("\n");

  return ctx as unknown as RecordingContext;
}
