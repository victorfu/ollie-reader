import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CHARACTERS } from "../data/characters";
import type { HudSnapshot } from "./BattleScreen";
import { EnglishUi } from "./EnglishUi";
import { BattleGuide } from "./BattleGuide";
import { PrepHint, TutorialSlotRings } from "./TutorialBanner";
import { getTutorialKey, readTutorialDone, writeTutorialDone } from "./tutorial";
import { useBattleTutorial } from "./useBattleTutorial";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const UID = "uid-tutorial";
const CHARACTER = CHARACTERS[0];
const SLOTS = [
  { id: "s1", x: 100, y: 100 },
  { id: "s2", x: 300, y: 200 },
];

const PREP: HudSnapshot = {
  phase: "prep",
  waveNumber: 1,
  waveCount: 5,
  cakes: 12,
  maxCakes: 12,
  frosting: 1000,
  earlyBonus: 60,
  syrup: "waiting",
  prepSeconds: 30,
  kills: 0,
  speed: 1,
  towers: [],
  ultimateCharge: {},
  teamCharge: 0,
  hasEnemies: false,
};

function tower(level: 1 | 2): HudSnapshot["towers"][number] {
  return {
    slotId: "s1",
    characterId: CHARACTER.id,
    level,
    spec: null,
    paid: 0,
    targeting: "first",
  };
}

function Harness({ hud, selectedSlotId = null }: { hud: HudSnapshot; selectedSlotId?: string | null }) {
  const tutorial = useBattleTutorial({
    enabled: !readTutorialDone(UID),
    hud,
    selectedSlotId,
    slots: SLOTS,
    onDone: () => writeTutorialDone(UID, true),
  });

  return (
    <>
      <PrepHint tutorial={tutorial} />
      <TutorialSlotRings tutorial={tutorial} slots={SLOTS} />
    </>
  );
}

describe("first-battle tutorial", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.removeItem(getTutorialKey(UID));
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function render(hud: HudSnapshot, selectedSlotId: string | null = null) {
    act(() => root.render(<Harness hud={hud} selectedSlotId={selectedSlotId} />));
  }

  function button(label: string): HTMLButtonElement {
    const found = [...host.querySelectorAll("button")].find((el) => (el.textContent ?? "").includes(label));
    expect(found, `找不到「${label}」按鈕`).toBeDefined();
    return found as HTMLButtonElement;
  }

  it("starts by pointing at the empty slots and follows what the player does", () => {
    render(PREP);
    expect(host.textContent).toContain("點一個發亮的圓圈");
    expect(host.querySelectorAll("[data-tutorial-ring]")).toHaveLength(2);

    render(PREP, "s1");
    expect(host.textContent).toContain("選一位夥伴");
    // 這一步的重點在面板上，地圖上的圈收起來。
    expect(host.querySelectorAll("[data-tutorial-ring]")).toHaveLength(0);

    render({ ...PREP, towers: [tower(1)] });
    expect(host.textContent).toContain("開始第 1 波");

    render({ ...PREP, phase: "wave", towers: [tower(1)] });
    expect(host.textContent).toBe("");
    expect(host.querySelectorAll("[data-tutorial-ring]")).toHaveLength(0);
    expect(readTutorialDone(UID)).toBe(true);
  });

  it("can always be skipped, and remembers it", () => {
    render(PREP);
    act(() => button("跳過教學").click());

    expect(host.textContent).toBe("");
    expect(readTutorialDone(UID)).toBe(true);
  });

  it("never opens a prompt during combat, after a super or in later prep phases", () => {
    render(PREP);
    const fighting = { ...PREP, phase: "wave" as const, towers: [tower(2)] };
    render({ ...fighting, ultimateCharge: { [CHARACTER.id]: 1 } });
    expect(readTutorialDone(UID)).toBe(true);
    render({ ...fighting, ultimateCharge: { [CHARACTER.id]: 0 }, teamCharge: 1 / 3 });
    expect(host.textContent).toBe("");
    render({ ...PREP, waveNumber: 3 });
    expect(host.textContent).toBe("");
  });

  it("does not restart when resuming a later wave", () => {
    render({ ...PREP, waveNumber: 3 });
    expect(host.textContent).toBe("");
    expect(readTutorialDone(UID)).toBe(true);
  });

  it("keeps the element explanation in the player-opened guide", () => {
    act(() => root.render(<BattleGuide initial="basics" squad={[CHARACTER]} onClose={() => {}} />));
    expect(host.textContent).toContain("屬性相剋");
    expect(host.textContent).toContain("×2");
    expect(host.textContent).toContain("×0.5");
  });

  it("does not show at all once it has been completed", () => {
    writeTutorialDone(UID, true);
    render(PREP);

    expect(host.textContent).toBe("");
    expect(host.querySelectorAll("[data-tutorial-ring]")).toHaveLength(0);
  });

  it("speaks English with the Chinese meaning as a hint", () => {
    act(() =>
      root.render(
        <EnglishUi>
          <Harness hud={PREP} />
        </EnglishUi>,
      ),
    );

    expect(host.textContent).toContain("Tap a glowing circle");
    expect(host.querySelector('[title^="點一個發亮的圓圈"]')).not.toBeNull();
    expect(button("Skip tutorial")).toBeDefined();
  });
});
