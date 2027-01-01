import { BrowserAuthErrorCodes, PublicClientApplication, type AuthenticationResult } from "@azure/msal-browser";
import { auth } from "../utils/firebaseUtil";
import { fetchBytes, PopupBlockedError, type CloudFile, type PickFiles } from "./cloudPicker";

const PICKER_URL = "https://onedrive.live.com/picker";
const SCOPES = ["OneDrive.ReadOnly"];
/** Time to type a password and a second factor. */
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
const EXPIRY_MARGIN_MS = 60_000;
const CLOSED_CHECK_MS = 500;
/** Hosts that may receive the access token when an item comes without a download link. */
const ITEM_HOST = /(^|\.)(onedrive\.com|live\.com|microsoftpersonalcontent\.com|graph\.microsoft\.com)$/;

interface PickedItem {
  id: string;
  name?: string;
  size?: number;
  parentReference?: { driveId?: string };
  "@sharePoint.endpoint"?: string;
  "@content.downloadUrl"?: string;
  "@microsoft.graph.downloadUrl"?: string;
}

// Kept in memory, one per app account, so nobody inherits another person's OneDrive.
let session: { uid?: string; app: PublicClientApplication; result?: AuthenticationResult } | null = null;

export async function prepare(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (session && session.uid === uid) return;
  const app = new PublicClientApplication({
    auth: {
      clientId: import.meta.env.VITE_MICROSOFT_CLIENT_ID!,
      authority: "https://login.microsoftonline.com/consumers",
      redirectUri: `${window.location.origin}/ms-auth.html`,
    },
    cache: { cacheLocation: "memoryStorage" },
    system: { popupBridgeTimeout: SIGN_IN_TIMEOUT_MS },
  });
  await app.initialize();
  session = { uid, app };
}

const currentSession = () => {
  if (!session || session.uid !== auth.currentUser?.uid) throw new Error("OneDrive is not ready");
  return session;
};

/** The token in hand, read without waiting so a window can still open in the same click. */
function freshToken(): string | null {
  const { result } = currentSession();
  return result?.expiresOn && result.expiresOn.getTime() - EXPIRY_MARGIN_MS > Date.now() ? result.accessToken : null;
}

async function signIn(): Promise<string | null> {
  const active = currentSession();
  const account = active.result?.account;
  try {
    active.result = await (account
      ? active.app.acquireTokenSilent({ scopes: SCOPES, account })
        .catch(() => active.app.acquireTokenPopup({ scopes: SCOPES, account, overrideInteractionInProgress: true }))
      // A sign-in window closed by hand goes unnoticed; the next try replaces it.
      : active.app.acquireTokenPopup({ scopes: SCOPES, prompt: "select_account", overrideInteractionInProgress: true }));
    return active.result.accessToken;
  } catch (error) {
    const code = (error as { errorCode?: string }).errorCode;
    if (code === BrowserAuthErrorCodes.popupWindowError || code === BrowserAuthErrorCodes.emptyWindowError) throw new PopupBlockedError();
    if (code === BrowserAuthErrorCodes.userCancelled || code === BrowserAuthErrorCodes.timedOut
      || code === BrowserAuthErrorCodes.interactionInProgressCancelled || code === "access_denied") return null;
    throw error;
  }
}

async function downloadItem(item: PickedItem): Promise<Blob> {
  const linkOf = (value: PickedItem) => value["@content.downloadUrl"] ?? value["@microsoft.graph.downloadUrl"];
  let link = linkOf(item);
  if (!link) {
    const token = freshToken() ?? await signIn();
    const endpoint = new URL(item["@sharePoint.endpoint"] ?? "");
    if (!token || endpoint.protocol !== "https:" || !ITEM_HOST.test(endpoint.hostname)) throw new Error("OneDrive item cannot be read");
    const url = `${endpoint.href.replace(/\/$/, "")}/drives/${encodeURIComponent(item.parentReference?.driveId ?? "")}/items/${encodeURIComponent(item.id)}`;
    link = linkOf(JSON.parse(await (await fetchBytes(url, token)).text()) as PickedItem);
  }
  if (!link) throw new Error("OneDrive returned no download link");
  return fetchBytes(link);
}

const toCloudFile = (item: PickedItem): CloudFile => ({
  name: item.name ?? "OneDrive.pdf",
  size: item.size,
  download: () => downloadItem(item),
});

export const pickFiles: PickFiles = async ({ multiple, locale }) => {
  const token = freshToken() ?? await signIn();
  if (!token) return null;
  // Right after signing in the click is used up, so this can be refused.
  const win = window.open("", "ollie-onedrive", "width=1000,height=680");
  if (!win) throw new PopupBlockedError();

  const channelId = crypto.randomUUID();
  const options = {
    sdk: "8.0",
    entry: { oneDrive: { files: {} } },
    authentication: {},
    messaging: { origin: window.location.origin, channelId },
    selection: { mode: multiple ? "multiple" : "single" },
    typesAndSources: { mode: "files", filters: [".pdf"], pivots: { oneDrive: true, recent: true } },
    commands: { pick: { select: { urls: { download: true } } } },
  };
  // Posted as a form so the token stays out of the address.
  const form = win.document.createElement("form");
  form.method = "POST";
  form.action = `${PICKER_URL}?${new URLSearchParams({ filePicker: JSON.stringify(options), locale })}`;
  const input = win.document.createElement("input");
  input.type = "hidden";
  input.name = "access_token";
  input.value = token;
  form.append(input);
  win.document.body.append(form);

  return new Promise((resolve) => {
    let port: MessagePort | undefined;
    const finish = (files: CloudFile[] | null) => {
      window.clearInterval(closedCheck);
      window.removeEventListener("message", onWindowMessage);
      port?.close();
      win.close();
      resolve(files);
    };
    const onCommand = async ({ data: message }: MessageEvent) => {
      if (message.type !== "command") return;
      const reply = (data: object) => port?.postMessage({ type: "result", id: message.id, data });
      port?.postMessage({ type: "acknowledge", id: message.id });
      switch (message.data.command) {
        case "authenticate": {
          const fresh = freshToken() ?? await signIn().catch(() => null);
          reply(fresh ? { result: "token", token: fresh }
            : { result: "error", error: { code: "unableToObtainToken", message: "Sign-in needed" } });
          break;
        }
        case "pick":
          reply({ result: "success" });
          finish(((message.data.items ?? []) as PickedItem[]).map(toCloudFile));
          break;
        case "close":
          finish(null);
          break;
        default:
          reply({ result: "error", error: { code: "unsupportedCommand", message: message.data.command } });
      }
    };
    const onWindowMessage = (event: MessageEvent) => {
      if (event.source !== win || event.data?.type !== "initialize" || event.data.channelId !== channelId) return;
      port?.close();
      port = event.ports[0];
      port.addEventListener("message", (command) => void onCommand(command));
      port.start();
      port.postMessage({ type: "activate" });
    };
    const closedCheck = window.setInterval(() => { if (win.closed) finish(null); }, CLOSED_CHECK_MS);
    window.addEventListener("message", onWindowMessage);
    form.submit();
  });
};
