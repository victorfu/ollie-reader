import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CHARACTERS } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { LEVELS } from "../data/levels";
import type { AudioControls } from "../useAudioSettings";
import { CharacterDetail } from "./CharacterDetail";
import { EnglishUi } from "./EnglishUi";
import { TitleScreen } from "./TitleScreen";
import { TowerPanel } from "./TowerPanel";
import { UltimateBar } from "./UltimateBar";
import { WavePreview } from "./WavePreview";

vi.mock("../audio", () => ({
  playMusic: vi.fn(),
  playSfx: vi.fn(),
  stopMusic: vi.fn(),
}));

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

const AUDIO: AudioControls = {
  settings: { muted: true, music: 0.6, sfx: 0.7 },
  setMuted: () => {},
  setMusicVolume: () => {},
  setSfxVolume: () => {},
};

const HAN = /[\u4e00-\u9fff]/;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(node: ReactNode, english = true): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(english ? <EnglishUi>{node}</EnglishUi> : node));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

/** 這個 app 是學英文用的：英文介面裡，遊戲內容的名字也要是英文。 */
describe("English interface shows English content names", () => {
  const character = CHARACTERS[0];
  const archetype = ARCHETYPE_BY_ELEMENT[character.elements[0]];

  it("names levels and new enemies on the title screen", () => {
    const dom = render(
      <TitleScreen
        levelStars={{}}
        bestWave={{}}
        availableCharacters={CHARACTERS.slice(0, 3)}
        syncStatus="idle"
        isSignedIn
        audio={AUDIO}
        onStart={() => {}}
      />,
    );

    expect(dom.textContent).toContain("Shop Path");
    expect(dom.textContent).toContain("Gumdrop Trooper");
    expect(dom.querySelector("ol")?.textContent).not.toMatch(HAN);
    // 鎖住的關卡要說是哪一關擋著。
    expect(dom.textContent).toContain("Clear “Shop Path” first");
    // 中文意思留在提示裡，沒有被丟掉。
    expect(dom.querySelector('[title="店門小徑"]')).not.toBeNull();
  });

  it("names enemies in the wave preview", () => {
    const dom = render(<WavePreview wave={LEVELS[0].waves[0]} waveNumber={1} />);

    expect(dom.textContent).toContain("Gumdrop Trooper");
    expect(dom.textContent).not.toMatch(HAN);
  });

  it("names characters and ultimates on the ultimate bar", () => {
    const dom = render(
      <UltimateBar
        squad={[character]}
        placed={new Set([character.id])}
        charge={{ [character.id]: 1 }}
        teamCharge={1}
        hasEnemies
        onCast={() => {}}
        onCastTeam={() => {}}
      />,
    );

    const labels = [...dom.querySelectorAll("button")].map(
      (button) => button.getAttribute("aria-label") ?? "",
    );
    expect(labels[0]).toBe("Team super move “Sweetheart Rush” is ready");
    expect(labels[1]).toContain(character.name);
    expect(labels.join(" ")).not.toMatch(HAN);
    expect(dom.textContent).toContain("Sweetheart Rush");
    expect(dom.textContent).not.toMatch(HAN);
  });

  it("describes specialisation choices in English", () => {
    const dom = render(
      <TowerPanel
        tower={{
          slotId: "slot-1",
          characterId: character.id,
          level: 3,
          spec: null,
          paid: 0,
          targeting: "first",
        }}
        pet={character}
        frosting={9999}
        availableCharacters={[character]}
        fieldTowers={[]}
        previewCharacterId={null}
        onPreviewCharacter={() => {}}
        onPlace={() => {}}
        onUpgrade={() => {}}
        onSell={() => {}}
        onSetTargeting={() => {}}
        onClose={() => {}}
      />,
    );

    expect(dom.textContent).toContain(character.name);
    expect(dom.textContent).not.toMatch(HAN);
    expect(archetype).toBeDefined();
  });

  it("puts the English character name first in the detail card", () => {
    const dom = render(<CharacterDetail character={character} />);

    expect(dom.querySelector("h3")?.textContent).toBe(character.name);
    // 中文名退到副標，學英文時還是對得回來。
    expect(dom.textContent).toContain(character.nameZh);
    const withoutChineseName = (dom.textContent ?? "").replace(
      character.nameZh,
      "",
    );
    expect(withoutChineseName).not.toMatch(HAN);
  });

  it("keeps Chinese names in the Chinese interface", () => {
    const dom = render(<CharacterDetail character={character} />, false);

    expect(dom.querySelector("h3")?.textContent).toBe(character.nameZh);
  });
});
