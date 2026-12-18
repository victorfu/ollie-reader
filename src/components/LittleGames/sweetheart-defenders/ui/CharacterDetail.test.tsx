import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHARACTERS } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { ULTIMATES } from "../data/ultimates";
import { CharacterDetail } from "./CharacterDetail";

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function renderDetail(unlocked: boolean): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <CharacterDetail character={CHARACTERS[0]} unlocked={unlocked} />,
    );
  });
  return host;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

/**
 * 絕招的說明以前只放在絕招鈕的 title 提示裡，觸控裝置根本叫不出來。
 * 角色說明是圖鑑與選隊畫面都點得到的地方，所以寫在這裡。
 */
describe("CharacterDetail", () => {
  const ultimate =
    ULTIMATES[ARCHETYPE_BY_ELEMENT[CHARACTERS[0].elements[0]]];

  it("spells out the character's ultimate as plain, tappable-free text", () => {
    const container = renderDetail(true);

    expect(container.textContent).toContain("絕招");
    expect(container.textContent).toContain(ultimate.nameZh);
    expect(container.textContent).toContain(ultimate.descZh);
  });

  it("keeps it secret for a character that is not collected yet", () => {
    const container = renderDetail(false);

    expect(container.textContent).not.toContain(ultimate.descZh);
  });
});
