/// <reference types="google.picker" />
/// <reference types="google.accounts" />
import { auth } from "../utils/firebaseUtil";
import { fetchBytes, PopupBlockedError, type PickFiles } from "./cloudPicker";

declare const gapi: {
  load: (name: string, options: { callback: () => void; onerror: () => void }) => void;
};

/** Reaches only the files the user picks, never the rest of their Drive. */
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const EXPIRY_MARGIN_MS = 60_000;

let token: { uid?: string; value: string; expiresAt: number } | null = null;
let scripts: Promise<void> | null = null;

const loadScript = (src: string) => new Promise<void>((resolve, reject) => {
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  script.onload = () => resolve();
  script.onerror = () => {
    script.remove();
    reject(new Error("Google scripts failed to load"));
  };
  document.head.append(script);
});

export function prepare(): Promise<void> {
  scripts ??= Promise.all([
    loadScript("https://accounts.google.com/gsi/client"),
    loadScript("https://apis.google.com/js/api.js").then(() => new Promise<void>((resolve, reject) => {
      gapi.load("picker", { callback: resolve, onerror: () => reject(new Error("Google Picker failed to load")) });
    })),
  ]).then(() => undefined, (error) => {
    scripts = null;
    throw error;
  });
  return scripts;
}

/** Null when the user closes the sign-in. */
function getToken(): Promise<string | null> {
  const uid = auth.currentUser?.uid;
  if (token && token.uid === uid && token.expiresAt > Date.now()) return Promise.resolve(token.value);
  return new Promise((resolve, reject) => {
    google.accounts.oauth2.initTokenClient({
      client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID!,
      scope: SCOPE,
      callback: (response) => {
        if (response.error === "access_denied") return resolve(null);
        if (response.error || !google.accounts.oauth2.hasGrantedAllScopes(response, SCOPE)) {
          return reject(new Error(`Google sign-in failed: ${response.error ?? "scope not granted"}`));
        }
        token = { uid, value: response.access_token, expiresAt: Date.now() + Number(response.expires_in) * 1000 - EXPIRY_MARGIN_MS };
        resolve(token.value);
      },
      error_callback: ({ type }) => {
        if (type === "popup_closed") resolve(null);
        else reject(type === "popup_failed_to_open" ? new PopupBlockedError() : new Error(`Google sign-in failed: ${type}`));
      },
    }).requestAccessToken({ prompt: "" });
  });
}

const pdfView = () => new google.picker.DocsView(google.picker.ViewId.DOCS)
  .setIncludeFolders(true)
  .setMimeTypes("application/pdf");

export const pickFiles: PickFiles = async ({ multiple, locale }) => {
  const accessToken = await getToken();
  if (!accessToken) return null;
  return new Promise((resolve) => {
    const builder = new google.picker.PickerBuilder()
      .setOAuthToken(accessToken)
      .setDeveloperKey(import.meta.env.VITE_GOOGLE_PICKER_API_KEY!)
      // The project number. It is what grants this app access to the picked files.
      .setAppId(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID)
      .setOrigin(window.location.origin)
      .setLocale(locale as google.picker.Locales)
      .addView(pdfView())
      .addView(pdfView().setEnableDrives(true))
      .setCallback((response) => {
        const action = response[google.picker.Response.ACTION];
        if (action === google.picker.Action.PICKED) {
          resolve((response[google.picker.Response.DOCUMENTS] ?? []).map((doc) => {
            const id = doc[google.picker.Document.ID];
            return {
              name: doc[google.picker.Document.NAME] ?? "Google Drive.pdf",
              size: Number((doc as { sizeBytes?: number | string }).sizeBytes) || undefined,
              download: () => fetchBytes(
                `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`,
                token?.uid === auth.currentUser?.uid && token ? token.value : accessToken),
            };
          }));
        } else if (action === google.picker.Action.CANCEL) resolve(null);
        else return;
        picker.dispose();
      });
    if (multiple) builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED);
    const picker = builder.build();
    picker.setVisible(true);
  });
};
