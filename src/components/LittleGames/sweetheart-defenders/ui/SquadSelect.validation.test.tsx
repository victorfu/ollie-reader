import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SquadSelect } from "./SquadSelect";
import { CHARACTERS } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";

/**
 * 全員應援的隊伍打不掉任何怪：選隊畫面要擋住「出發」，並說明為什麼。
 * 判斷本身在 squad.ts 的 validateSquad，這裡只確認畫面有照它做。
 */

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

const CHEER = CHARACTERS.filter(
  (character) => ARCHETYPE_BY_ELEMENT[character.elements[0]] === "cheer",
).slice(0, 2);
const SNIPER = CHARACTERS.find(
  (character) => ARCHETYPE_BY_ELEMENT[character.elements[0]] === "sniper",
)!;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let started: string[][] = [];

function renderSquad(initialSquadIds: string[]): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <SquadSelect
        levelName="店門小徑"
        availableCharacters={[...CHEER, SNIPER]}
        initialSquadIds={initialSquadIds}
        onStart={(squadIds) => started.push(squadIds)}
        onBack={() => {}}
      />,
    );
  });
  return host;
}

function startButton(dom: HTMLElement): HTMLButtonElement {
  // 出發鈕是底部行動列的最後一顆。
  const buttons = [...dom.querySelectorAll<HTMLButtonElement>("button")];
  return buttons[buttons.length - 1];
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  started = [];
});

describe("SquadSelect squad validation", () => {
  it("blocks starting with a cheer-only squad and explains why", () => {
    const dom = renderSquad(CHEER.map((character) => character.id));

    const alert = dom.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("會攻擊的夥伴");

    const start = startButton(dom);
    expect(start.disabled).toBe(true);
    act(() => start.click());
    expect(started).toEqual([]);
  });

  it("lets a squad with an attacker start, without the warning", () => {
    const dom = renderSquad([CHEER[0].id, SNIPER.id]);

    expect(dom.querySelector('[role="alert"]')).toBeNull();

    const start = startButton(dom);
    expect(start.disabled).toBe(false);
    act(() => start.click());
    expect(started).toEqual([[CHEER[0].id, SNIPER.id]]);
  });
});
