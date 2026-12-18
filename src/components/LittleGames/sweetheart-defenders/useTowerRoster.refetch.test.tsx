import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const UID = "refetch-player";
const CACHE_KEY = `gacha-cache:${UID}`;

const gachaMocks = vi.hoisted(() => ({
  getGachaCacheKey: vi.fn((uid: string) => `gacha-cache:${uid}`),
  loadGachaCloud: vi.fn(),
  readGachaCache: vi.fn(),
}));

vi.mock("../../../hooks/useAuth", () => ({
  useAuth: () => ({ user: { uid: UID } }),
}));
vi.mock("../../../utils/logger", () => ({
  logger: { warn: vi.fn() },
}));
vi.mock("../gacha-machine/gachaStorage", () => gachaMocks);

import { useTowerRoster } from "./useTowerRoster";

/**
 * 切回分頁時瀏覽器會連續送出 visibilitychange 與 focus。它們是同一次「回來」，
 * 只該抓一次扭蛋收藏——以前兩個事件各抓一次，每次切分頁就是兩筆 Firestore 讀取。
 */

let host: HTMLDivElement;
let root: Root;

function Harness() {
  useTowerRoster();
  return null;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(async () => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  gachaMocks.readGachaCache.mockReturnValue({ ownedCounts: {} });
  gachaMocks.loadGachaCloud.mockResolvedValue({ ownedCounts: {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Harness />));
  await flush();
  // 掛載時的那一次不算。
  gachaMocks.loadGachaCloud.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("useTowerRoster refetch on tab return", () => {
  it("fetches once when one return fires both visibilitychange and focus", async () => {
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await flush();

    expect(gachaMocks.loadGachaCloud).toHaveBeenCalledTimes(1);
  });

  it("fetches once whichever of the two events arrives first", async () => {
    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await flush();

    expect(gachaMocks.loadGachaCloud).toHaveBeenCalledTimes(1);
  });

  it("fetches again on a later, separate return", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await flush();

    clock.mockReturnValue(1_000_000 + 30_000);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await flush();

    expect(gachaMocks.loadGachaCloud).toHaveBeenCalledTimes(2);
  });

  it("never drops a cross-tab cache update, even right after a return", async () => {
    act(() => {
      window.dispatchEvent(new Event("focus"));
      // 另一個分頁剛確認了一顆扭蛋：這是新資訊，不是同一次「回來」的回音。
      window.dispatchEvent(new StorageEvent("storage", { key: CACHE_KEY }));
    });
    await flush();

    expect(gachaMocks.loadGachaCloud).toHaveBeenCalledTimes(2);
  });
});
