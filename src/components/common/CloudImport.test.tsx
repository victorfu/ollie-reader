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

it("imports what was picked and names what could not be downloaded", async () => {
  const file = new File([""], "a.pdf");
  m.pick.mockResolvedValue([{ name: "a.pdf" }, { name: "b.pdf" }]);
  m.download.mockResolvedValue({ files: [file], failed: ["b.pdf"] });
  await render();
  await click("從雲端匯入");
  expect(m.prepare).toHaveBeenCalledTimes(2);
  await click("Google Drive");
  expect(m.pick).toHaveBeenCalledWith({ multiple: true, locale: "zh-TW" });
  expect(onFiles).toHaveBeenCalledWith([file]);
  expect(onError).toHaveBeenCalledWith("無法下載：b.pdf");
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
