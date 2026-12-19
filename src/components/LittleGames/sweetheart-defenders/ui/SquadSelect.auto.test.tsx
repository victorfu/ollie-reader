import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CHARACTERS, DEFAULT_ROSTER_IDS } from "../data/characters";
import { LEVELS } from "../data/levels";
import { SquadSelect } from "./SquadSelect";

vi.mock("../audio", () => ({ playSfx: vi.fn() }));

const starters = CHARACTERS.filter((pet) => DEFAULT_ROSTER_IDS.includes(pet.id));
const initial = DEFAULT_ROSTER_IDS.slice(0, 5);
const result = DEFAULT_ROSTER_IDS.slice(1);
const start = vi.fn();
const challenge = vi.fn();
const workers: FakeWorker[] = [];

class FakeWorker {
  constructor() {
    workers.push(this);
  }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage?: (event: { data: object }) => void;
  onerror?: () => void;
  finish(ids: string[]) {
    this.onmessage?.({ data: { finished: true, result: { ids, cakes: 11, cleared: true, unaided: 9 } } });
  }
}

function Select() {
  const [enabled, change] = useState(false);
  return (
    <SquadSelect
      level={LEVELS[0]}
      levelName="店門小徑"
      availableCharacters={starters}
      initialSquadIds={initial}
      onStart={start}
      onBack={() => {}}
      onChallenge={challenge}
      autoMode={enabled}
      onAutoModeChange={change}
    />
  );
}

const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!;
const click = (selector: string) => act(() => button(selector).click());

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("Worker", FakeWorker);
  root = createRoot(host);
  act(() => root.render(<Select />));
});
afterEach(() => {
  act(() => root.unmount());
  workers.length = 0;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("ignores an interrupted story trial, previews elite, and restores manual picks", () => {
  click(".td-auto-switch");
  expect(button(".td-embark").disabled).toBe(true);
  click(".td-auto-target button:last-child");
  expect(workers[0].terminate).toHaveBeenCalled();
  expect(workers[1].postMessage.mock.calls[0][0].level.elite).toBe(true);
  act(() => workers[0].finish(initial));
  expect(button(".td-embark").disabled).toBe(true);
  act(() => workers[1].finish(result));
  click(".td-embark");
  expect(challenge).toHaveBeenCalledWith(result);
  click(".td-auto-switch");
  click(".td-embark");
  expect(start).toHaveBeenCalledWith(initial);
});

it("keeps a usable estimated squad when the trial worker fails", () => {
  click(".td-auto-switch");
  act(() => workers[0].onerror?.());
  expect(host.textContent).toContain("未完成試打");
  click(".td-embark");
  expect(start.mock.calls[0][0]).toHaveLength(5);
});
