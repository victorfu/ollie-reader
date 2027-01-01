import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SaveToLibraryButton } from "./SaveToLibraryButton";

const library = vi.hoisted(() => ({
  uploads: [] as { title: string; fileSize: number }[], loading: false, uploading: false, uploadAudio: vi.fn(),
}));
vi.mock("../../hooks/useAudioUploads", () => ({ useAudioUploads: () => library }));

let root: Root;
let host: HTMLElement;
const audio = new Blob(["demo"]);
const render = () => act(() => root.render(<SaveToLibraryButton audio={audio} title="My Talk" />));
const button = () => host.querySelector("button")!;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(library, { uploads: [], loading: false, uploading: false });
  library.uploadAudio.mockReset();
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

it("saves the recording under the speech title, allowing a retry after a failure", async () => {
  library.uploadAudio.mockResolvedValueOnce({ success: false, message: "壞了" })
    .mockResolvedValueOnce({ success: true, message: "" });
  render();
  await act(async () => button().click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("壞了");
  await act(async () => button().click());
  const [file, title] = library.uploadAudio.mock.calls[1];
  expect(title).toBe("My Talk");
  expect(file).toMatchObject({ type: "audio/mpeg", size: audio.size });
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(button().textContent).toBe("已存到音訊庫");
  expect(button().disabled).toBe(true);
});

it("recognizes a recording already in the library but not a different one with the same title", () => {
  library.uploads = [{ title: "My Talk", fileSize: audio.size }];
  render();
  expect(button().disabled).toBe(true);
  library.uploads = [{ title: "My Talk", fileSize: audio.size + 1 }];
  render();
  expect(button().disabled).toBe(false);
  library.loading = true;
  render();
  expect(button().disabled).toBe(true);
});
