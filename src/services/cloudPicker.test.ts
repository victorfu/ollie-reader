import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  auth: { currentUser: { uid: "u1" } as { uid: string } | null },
  popup: vi.fn(), silent: vi.fn(),
}));
vi.mock("../utils/firebaseUtil", () => ({ auth: m.auth }));
vi.mock("./pdfFileService", () => ({ MAX_PDF_MB: 50 }));
vi.mock("@azure/msal-browser", async (original) => ({
  BrowserAuthErrorCodes: (await original<typeof import("@azure/msal-browser")>()).BrowserAuthErrorCodes,
  PublicClientApplication: class {
    initialize = async () => undefined;
    acquireTokenPopup = m.popup;
    acquireTokenSilent = m.silent;
  },
}));

import { CloudDownloadError, downloadCloudFiles, fetchBytes } from "./cloudPicker";

const fetchMock = vi.fn();
const options = { multiple: true, locale: "zh-TW" };
const signedIn = (token = "ms-token") => ({ accessToken: token, account: { homeAccountId: "a" }, expiresOn: new Date(Date.now() + 3_600_000) });

beforeEach(() => {
  vi.resetModules();
  m.auth.currentUser = { uid: "u1" };
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => new Response("%PDF"));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks(); });

const cloudFile = (name: string, download: () => Promise<Blob>, size?: number) => ({ name, size, download });

it("keeps what downloads and says why the rest did not", async () => {
  vi.useFakeTimers();
  const missing = vi.fn(() => fetchBytes("https://drive.example/b?secret"));
  const huge = vi.fn();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: { errors: [{ reason: "notFound" }] } }), { status: 404 }));
  const progress = vi.fn();
  const pending = downloadCloudFiles([
    cloudFile("c.pdf", huge, 51 * 1024 * 1024), cloudFile("a.pdf", async () => new Blob(["a"])), cloudFile("b.pdf", missing),
  ], progress);
  await vi.runAllTimersAsync();
  const { files, failed, error } = await pending;
  expect(files.map(({ name, type }) => [name, type])).toEqual([["a.pdf", "application/pdf"]]);
  expect(failed.map(({ name }) => name)).toEqual(["c.pdf", "b.pdf"]);
  expect(error).toMatchObject({ problem: "access", code: "404 notFound" });
  expect(error!.message).not.toContain("secret");
  expect(missing).toHaveBeenCalledTimes(2);
  expect(huge).not.toHaveBeenCalled();
  expect(progress).toHaveBeenLastCalledWith(3);
  vi.useRealTimers();
});

it("waits and tries again when the provider limits downloads", async () => {
  vi.useFakeTimers();
  const limited = () => new Response(JSON.stringify({ error: { errors: [{ reason: "userRateLimitExceeded" }] } }), { status: 403 });
  fetchMock.mockResolvedValueOnce(limited()).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const pending = downloadCloudFiles([cloudFile("a.pdf", () => fetchBytes("https://drive.example/a"))]);
  await vi.runAllTimersAsync();
  expect(await pending).toMatchObject({ files: [{ name: "a.pdf" }], failed: [] });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
});

it("stops early when every file fails the same way, keeping all of them for a retry", async () => {
  const denied = vi.fn(async () => { throw new CloudDownloadError("signIn", "401"); });
  const { failed } = await downloadCloudFiles(Array.from({ length: 200 }, (_, i) => cloudFile(`${i}.pdf`, denied)));
  expect(failed).toHaveLength(200);
  expect(denied).toHaveBeenCalledTimes(6);
});

/** Opens the OneDrive picker with a stand-in window, and returns the picker's end of the channel. */
async function openOneDrive() {
  const { prepare, pickFiles } = await import("./oneDrivePicker");
  const submitted: HTMLFormElement[] = [];
  vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (this: HTMLFormElement) { submitted.push(this); });
  const win = { document: document.implementation.createHTMLDocument(), closed: false, close: vi.fn() };
  vi.spyOn(window, "open").mockReturnValue(win as unknown as Window);
  await prepare();
  const picked = pickFiles(options);
  await vi.waitFor(() => expect(submitted).toHaveLength(1));
  const config = JSON.parse(new URL(submitted[0].action).searchParams.get("filePicker")!);
  const connect = (source: unknown, channelId = config.messaging.channelId) => {
    const { port1, port2 } = new MessageChannel();
    const received: Record<string, unknown>[] = [];
    port1.onmessage = ({ data }) => received.push(data);
    const event = new MessageEvent("message", { data: { type: "initialize", channelId } });
    Object.defineProperties(event, { source: { value: source }, ports: { value: [port2] } });
    window.dispatchEvent(event);
    return { port: port1, received };
  };
  return { win, form: submitted[0], config, connect, picked, pickFiles, prepare };
}

it("lets the user pick several PDFs in OneDrive and downloads them without the token", async () => {
  m.popup.mockResolvedValue(signedIn());
  const { win, form, config, connect, picked } = await openOneDrive();
  expect(config).toMatchObject({ selection: { mode: "multiple" }, typesAndSources: { filters: [".pdf"] } });
  expect(form.action).not.toContain("ms-token");
  expect(new FormData(form).get("access_token")).toBe("ms-token");

  expect(connect({}).received).toEqual([]);
  const { port, received } = connect(win);
  await vi.waitFor(() => expect(received).toEqual([{ type: "activate" }]));
  port.postMessage({ type: "command", id: "1", data: { command: "authenticate" } });
  await vi.waitFor(() => expect(received).toContainEqual({ type: "result", id: "1", data: { result: "token", token: "ms-token" } }));
  port.postMessage({ type: "command", id: "2", data: { command: "pick", items: [
    { id: "x", name: "a.pdf", size: 4, "@content.downloadUrl": "https://dl.example/a" },
    { id: "y", name: "b.pdf", parentReference: { driveId: "d" }, "@sharePoint.endpoint": "https://api.onedrive.com/v1.0" },
    { id: "z", name: "c.pdf", parentReference: { driveId: "d" }, "@sharePoint.endpoint": "https://evil.example" },
  ] } });
  const files = (await picked)!;
  expect(win.close).toHaveBeenCalled();
  expect(files.map(({ name }) => name)).toEqual(["a.pdf", "b.pdf", "c.pdf"]);

  await files[0].download();
  expect(fetchMock).toHaveBeenLastCalledWith("https://dl.example/a", undefined);
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ "@content.downloadUrl": "https://dl.example/b" })));
  await files[1].download();
  expect(fetchMock.mock.calls.slice(1)).toEqual([
    ["https://api.onedrive.com/v1.0/drives/d/items/y", { headers: { Authorization: "Bearer ms-token" } }],
    ["https://dl.example/b", undefined],
  ]);
  await expect(files[2].download()).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("treats a closed OneDrive window or sign-in as a cancel", async () => {
  m.popup.mockResolvedValue(signedIn());
  const { win, picked, pickFiles } = await openOneDrive();
  win.closed = true;
  expect(await picked).toBeNull();

  vi.resetModules();
  m.popup.mockRejectedValue(Object.assign(new Error(), { errorCode: "user_cancelled" }));
  const fresh = await import("./oneDrivePicker");
  await fresh.prepare();
  expect(await fresh.pickFiles(options)).toBeNull();
  expect(pickFiles).not.toBe(fresh.pickFiles);
});

it("opens OneDrive in the same click once signed in, and signs in again for another account", async () => {
  m.popup.mockResolvedValue(signedIn());
  const { prepare, pickFiles } = await import("./oneDrivePicker");
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  await prepare();
  const { PopupBlockedError } = await import("./cloudPicker");
  await expect(pickFiles(options)).rejects.toBeInstanceOf(PopupBlockedError);
  pickFiles(options).catch(() => undefined);
  expect(open).toHaveBeenCalledTimes(2);
  expect(m.popup).toHaveBeenCalledTimes(1);

  m.auth.currentUser = { uid: "u2" };
  await prepare();
  await pickFiles(options).catch(() => undefined);
  expect(m.popup).toHaveBeenCalledTimes(2);
});

it("picks from Google Drive with access to the chosen files only", async () => {
  let respond!: (response: object) => void;
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const name of ["setOAuthToken", "setDeveloperKey", "setAppId", "setOrigin", "setLocale", "addView", "enableFeature"]) {
    builder[name] = vi.fn(() => builder);
  }
  builder.setCallback = vi.fn((callback) => { respond = callback; return builder; });
  builder.build = vi.fn(() => ({ setVisible: vi.fn(), dispose: vi.fn() }));
  const view = { setIncludeFolders: () => view, setMimeTypes: vi.fn(() => view), setEnableDrives: () => view };
  const requestAccessToken = vi.fn();
  const initTokenClient = vi.fn((config) => ({
    requestAccessToken: () => { requestAccessToken(); config.callback({ access_token: "g-token", expires_in: "3600" }); },
  }));
  vi.stubGlobal("google", {
    accounts: { oauth2: { initTokenClient, hasGrantedAllScopes: () => true } },
    picker: {
      PickerBuilder: function () { return builder; }, DocsView: function () { return view; },
      ViewId: {}, Feature: { MULTISELECT_ENABLED: "multi" },
      Response: { ACTION: "action", DOCUMENTS: "docs" }, Action: { PICKED: "picked", CANCEL: "cancel" },
      Document: { ID: "id", NAME: "name" },
    },
  });
  const { pickFiles } = await import("./googleDrivePicker");
  const picked = pickFiles(options);
  await vi.waitFor(() => expect(builder.build).toHaveBeenCalled());
  respond({ action: "loaded" });
  respond({ action: "picked", docs: [{ id: "f 1", name: "a.pdf", sizeBytes: 9 }] });
  const files = (await picked)!;
  expect(initTokenClient.mock.calls[0][0].scope).toBe("https://www.googleapis.com/auth/drive.file");
  expect(builder.enableFeature).toHaveBeenCalledWith("multi");
  expect(files[0]).toMatchObject({ name: "a.pdf", size: 9 });
  await files[0].download();
  expect(fetchMock).toHaveBeenCalledWith("https://www.googleapis.com/drive/v3/files/f%201?alt=media&supportsAllDrives=true",
    { headers: { Authorization: "Bearer g-token" } });

  const again = pickFiles({ ...options, multiple: false });
  await vi.waitFor(() => expect(builder.build).toHaveBeenCalledTimes(2));
  respond({ action: "cancel" });
  expect(await again).toBeNull();
  expect(requestAccessToken).toHaveBeenCalledTimes(1);
  expect(builder.enableFeature).toHaveBeenCalledTimes(1);
});
