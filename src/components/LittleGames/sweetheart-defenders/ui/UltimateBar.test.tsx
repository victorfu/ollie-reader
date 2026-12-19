import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CHARACTERS } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import type { TowerArchetype, TowerCharacter } from "../types";
import { UltimateBar } from "./UltimateBar";

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

function characterFor(archetype: TowerArchetype): TowerCharacter {
  const found = CHARACTERS.find(
    (character) => ARCHETYPE_BY_ELEMENT[character.elements[0]] === archetype,
  );
  if (!found) throw new Error(`沒有 ${archetype} 的角色`);
  return found;
}

const CANNON = characterFor("cannon");
const CHEER = characterFor("cheer");

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function renderBar(
  overrides: Partial<Parameters<typeof UltimateBar>[0]> = {},
): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <UltimateBar
        squad={[CANNON, CHEER]}
        placed={new Set([CANNON.id, CHEER.id])}
        charge={{ [CANNON.id]: 1, [CHEER.id]: 1 }}
        teamCharge={1}
        hasEnemies
        onCast={() => {}}
        onCastTeam={() => {}}
        {...overrides}
      />,
    );
  });
  return host;
}

function buttons(container: HTMLElement) {
  const [team, cannon, cheer] = [
    ...container.querySelectorAll<HTMLButtonElement>("button"),
  ];
  return { team, cannon, cheer };
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe("UltimateBar", () => {
  it("lights every charged button while enemies are on the map", () => {
    const { team, cannon, cheer } = buttons(renderBar());

    expect(team.disabled).toBe(false);
    expect(cannon.disabled).toBe(false);
    expect(cheer.disabled).toBe(false);
  });

  it("marks only castable skills and keeps their shortcut order", () => {
    const dom = renderBar({ charge: { [CANNON.id]: 0.98, [CHEER.id]: 1 } });
    const { team, cannon, cheer } = buttons(dom);
    expect(team.querySelector(".td-ready-mark")).not.toBeNull();
    expect(cannon.querySelector(".td-ready-mark")).toBeNull();
    expect(cheer.querySelector(".td-ready-mark")).not.toBeNull();
    expect([team, cannon, cheer].map(b => b.getAttribute("aria-keyshortcuts"))).toEqual(["R", "1", "2"]);
  });

  it("does not signal a full but unavailable move", () => {
    const { team, cannon, cheer } = buttons(renderBar({ hasEnemies: false, placed: new Set([CANNON.id]) }));
    for (const button of [team, cannon, cheer]) {
      expect(button.querySelector(".td-ready-mark")).toBeNull();
      expect(button.disabled).toBe(true);
    }
  });

  it("disables target-needing ultimates between waves instead of wasting them", () => {
    const onCast = vi.fn();
    const { team, cannon, cheer } = buttons(
      renderBar({ hasEnemies: false, onCast }),
    );

    // 碎裂砲要有怪才打得到東西；按鈕暗掉，按了也不送指令。
    expect(cannon.disabled).toBe(true);
    act(() => cannon.click());
    expect(onCast).not.toHaveBeenCalled();
    expect(cannon.getAttribute("aria-label")).toContain("等怪出現");
    // 大絕招也一樣。
    expect(team.disabled).toBe(true);
    // 大合唱是幫自己人加速，沒有怪也放得出去。
    expect(cheer.disabled).toBe(false);
  });

  it("keeps the charge ring full while a charged ultimate waits for a target", () => {
    const { cannon } = buttons(renderBar({ hasEnemies: false }));

    // 充能還在，只是現在不能放——環要維持滿的，小孩才知道沒有白充。
    expect(cannon.querySelector("span")?.getAttribute("style")).toContain(
      "360deg",
    );
  });

  it("only catches taps on the buttons themselves, not the strip around them", () => {
    const container = renderBar();
    const wrapper = container.firstElementChild as HTMLElement;
    const strip = wrapper.firstElementChild as HTMLElement;

    // 絕招列蓋在畫布底部；按鈕之間與四周的空隙要讓點擊穿過去，底下的塔位才點得到。
    expect(wrapper.className).toContain("pointer-events-none");
    expect(strip.className).toContain("pointer-events-none");
    expect(strip.className).not.toContain("pointer-events-auto");
    for (const button of container.querySelectorAll("button")) {
      expect(button.className).toContain("pointer-events-auto");
    }
  });

  it("keeps its place but stops catching taps while hidden", () => {
    const container = renderBar({ hidden: true });
    const wrapper = container.firstElementChild as HTMLElement;

    // 用 invisible 而不是卸載：排在畫布下方時，卸載會讓畫布忽大忽小。
    expect(wrapper.className).toContain("invisible");
    expect(wrapper.getAttribute("aria-hidden")).toBe("true");
  });
});
