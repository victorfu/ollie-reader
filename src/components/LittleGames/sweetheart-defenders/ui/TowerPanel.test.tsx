import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TowerPanel } from "./TowerPanel";
import { CHARACTERS, getCharacter } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { getPlaceCost, getPlacementCost, getSellRefund } from "../engine/economy";
import type { TargetingMode } from "../engine/targeting";
import type { LiveTower } from "../types";

vi.mock("../audio", () => ({ playSfx: vi.fn() }));

/**
 * 面板顯示的價錢、退款與「先打誰」都必須是模擬層真的會用的那一個數字。
 */

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

const CHOCOCAT = getCharacter("chococat")!;
const SHIRO = getCharacter("shiro")!;
const KEROPPI = getCharacter("keroppi")!;
const CHEER = CHARACTERS.find(
  (character) => ARCHETYPE_BY_ELEMENT[character.elements[0]] === "cheer",
)!;

type Summary = Pick<
  LiveTower,
  "slotId" | "characterId" | "level" | "spec" | "paid" | "targeting"
>;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function renderPanel(options: {
  rangeBonus?: number;
  onSell?: () => void;
  tower?: Summary;
  fieldTowers?: { characterId: string }[];
  previewCharacterId?: string | null;
  frosting?: number;
  onSetTargeting?: (mode: TargetingMode) => void;
}): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <TowerPanel
        rangeBonus={options.rangeBonus}
        tower={options.tower}
        pet={options.tower ? getCharacter(options.tower.characterId) : undefined}
        frosting={options.frosting ?? 1000}
        availableCharacters={[CHOCOCAT, SHIRO]}
        fieldTowers={options.fieldTowers ?? []}
        previewCharacterId={options.previewCharacterId ?? null}
        onPreviewCharacter={() => {}}
        onPlace={() => {}}
        onUpgrade={() => {}}
        onSell={options.onSell ?? (() => {})}
        onSetTargeting={options.onSetTargeting ?? (() => {})}
        onClose={() => {}}
      />,
    );
  });
  return host;
}

function tower(overrides: Partial<Summary> = {}): Summary {
  return {
    slotId: "s1",
    characterId: SHIRO.id,
    level: 1,
    spec: null,
    paid: getPlaceCost(SHIRO),
    targeting: "first",
    ...overrides,
  };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe("TowerPanel placement prices", () => {
  it("shows the plain price and no hint while nobody is duplicated", () => {
    const dom = renderPanel({ previewCharacterId: CHOCOCAT.id });

    expect(dom.textContent).toContain(String(getPlaceCost(CHOCOCAT)));
    expect(dom.textContent).not.toContain("越貴");
  });

  it("shows the escalated price for a character already on the field", () => {
    const fieldTowers = [
      { characterId: CHOCOCAT.id },
      { characterId: CHOCOCAT.id },
    ];
    const dom = renderPanel({ fieldTowers, previewCharacterId: CHOCOCAT.id });
    const price = getPlacementCost(fieldTowers, CHOCOCAT);

    expect(price).toBeGreaterThan(getPlaceCost(CHOCOCAT));
    const cards = [...dom.querySelectorAll("button")].filter((button) =>
      button.querySelector("img"),
    );
    expect(cards[0].textContent).toContain(String(price));
    // Shiro 場上沒有，還是底價。
    expect(cards[1].textContent).toContain(String(getPlaceCost(SHIRO)));
    // 預覽中的那隻有加價，底下要解釋為什麼變貴。
    expect(dom.textContent).toContain("越貴");
  });

  it("blocks the place button when only the base price is affordable", () => {
    const dom = renderPanel({
      fieldTowers: [{ characterId: CHOCOCAT.id }],
      previewCharacterId: CHOCOCAT.id,
      frosting: getPlaceCost(CHOCOCAT),
    });

    const place = [...dom.querySelectorAll("button")].at(-1)!;
    expect(place.disabled).toBe(true);
  });

  it("offers the refund for what the tower actually cost", () => {
    const dom = renderPanel({ tower: tower({ paid: 345 }) });

    expect(dom.textContent).toContain(`+${getSellRefund(345)}`);
  });
});

describe("TowerPanel targeting control", () => {
  function targetingButton(dom: HTMLElement) {
    return [...dom.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.dataset.testid === "targeting-mode",
    );
  }

  it("shows the current mode and asks for the next one when tapped", () => {
    const requested: TargetingMode[] = [];
    const dom = renderPanel({
      tower: tower({ targeting: "strongest" }),
      onSetTargeting: (mode) => requested.push(mode),
    });

    const button = targetingButton(dom)!;
    expect(button.textContent).toContain("血最多的");
    expect(button.className).toContain("min-h-11");

    act(() => button.click());
    expect(requested).toEqual(["weakest"]);
  });

  it("skips 'flying first' on a cannon, which cannot hit flyers", () => {
    const requested: TargetingMode[] = [];
    const dom = renderPanel({
      tower: tower({
        characterId: CHOCOCAT.id,
        paid: getPlaceCost(CHOCOCAT),
        targeting: "weakest",
      }),
      onSetTargeting: (mode) => requested.push(mode),
    });

    act(() => targetingButton(dom)!.click());
    expect(requested).toEqual(["first"]);
  });

  it("is not offered for towers that do not pick a target", () => {
    for (const pet of [CHEER, KEROPPI]) {
      const dom = renderPanel({
        tower: tower({ characterId: pet.id, paid: getPlaceCost(pet) }),
      });
      expect(targetingButton(dom)).toBeUndefined();
      act(() => root?.unmount());
      host?.remove();
      root = null;
    }
  });
});

it("糖霜池面板顯示實際射程與升級後的射程", () => {
  const panel = renderPanel({
    tower: tower({ characterId: SHIRO.id, level: 1 }),
    rangeBonus: 0.2,
  });
  expect(panel.textContent).toContain("406+20%");
  expect(panel.textContent).toContain("438");
});

it("requires a separate sale confirmation and lets the player cancel", () => {
  const onSell = vi.fn();
  const dom = renderPanel({ tower: tower(), onSell });
  const click = (text: string) => act(() => {
    [...dom.querySelectorAll("button")].find((button) => button.textContent?.includes(text))!.click();
  });
  click("賣掉");
  click("取消");
  expect(onSell).not.toHaveBeenCalled();
  click("賣掉");
  click("確認賣掉");
  expect(onSell).toHaveBeenCalledOnce();
});
