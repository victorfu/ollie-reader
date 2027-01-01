import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  providers: [] as string[], pick: vi.fn(), prepare: vi.fn(), download: vi.fn(),
  PopupBlockedError: class extends Error {},
}));
vi.mock("../../services/cloudPicker", () => ({
  cloudProviders: m.providers, prepareCloudPicker: m.prepare, downloadCloudFiles: m.download, PopupBlockedError: m.PopupBlockedError,
}));
import { CloudImport } from "./CloudImport";

let host: HTMLDivElement, root: Root;
const onFiles = vi.fn(), onError = vi.fn();
const button = (text: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent === text || b.ariaLabel === text)!;
const click = (text: string) => act(async () => button(text).click());
const render = () => act(async () => root.render(<CloudImport multiple className="btn" onFiles={onFiles} onError={onError} />));

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  m.providers.splice(0, 9, "google", "onedrive");
  m.prepare.mockResolvedValue(m.pick);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.resetAllMocks(); });

it("shows nothing when no provider is set up", async () => {
  m.providers.length = 0;
  await render();
  expect(host.innerHTML).toBe("");
});

it("imports what was picked, and retries only what could not be downloaded", async () => {
  const file = new File([""], "a.pdf");
  m.pick.mockResolvedValue([{ name: "a.pdf" }, { name: "b.pdf" }]);
  const missing = { name: "b.pdf" };
  m.download.mockResolvedValueOnce({ files: [file], failed: [missing], error: { problem: "access", code: "404 notFound" } });
  await render();
  await click("從雲端匯入");
  expect(m.prepare).toHaveBeenCalledTimes(2);
  await click("Google Drive");
  expect(m.pick).toHaveBeenCalledWith({ multiple: true, locale: "zh-TW" });
  expect(onFiles).toHaveBeenCalledWith([file]);
  const dialog = host.querySelector("dialog")!.textContent;
  expect(dialog).toContain("1 個檔案無法下載");
  expect(dialog).toContain("(404 notFound)");
  expect(dialog).toContain("b.pdf");

  const late = new File([""], "b.pdf");
  m.download.mockResolvedValueOnce({ files: [late], failed: [] });
  await click("重試");
  expect(m.download.mock.lastCall![0]).toEqual([missing]);
  expect(onFiles).toHaveBeenLastCalledWith([late]);
  expect(host.querySelector("dialog")).toBeNull();
  expect(onError).not.toHaveBeenCalled();
});

it("asks for one more click when the browser blocks the window", async () => {
  m.pick.mockRejectedValueOnce(new m.PopupBlockedError()).mockResolvedValueOnce(null);
  await render();
  await click("從雲端匯入");
  await click("OneDrive");
  expect(host.querySelector("dialog")?.textContent).toContain("開啟 OneDrive");
  await click("開啟");
  expect(m.pick).toHaveBeenCalledTimes(2);
  expect(host.querySelector("dialog")).toBeNull();
  expect(onFiles).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

it("reports a provider that fails", async () => {
  m.prepare.mockRejectedValue(new Error("offline"));
  await render();
  await click("從雲端匯入");
  await click("OneDrive");
  expect(onError).toHaveBeenCalledWith("無法從 OneDrive 匯入，請再試一次");
});
