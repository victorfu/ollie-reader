import { MAX_PDF_MB } from "./pdfFileService";
import { logger } from "../utils/logger";

export type CloudProvider = "google" | "onedrive";

/** A PDF chosen in a provider's picker, not downloaded yet. */
export interface CloudFile {
  name: string;
  size?: number;
  download: () => Promise<Blob>;
}

/** The browser refused to open a window because no click came right before it. */
export class PopupBlockedError extends Error {}

/** Resolves to null when the user closes the picker or the sign-in. */
export type PickFiles = (options: { multiple: boolean; locale: string }) => Promise<CloudFile[] | null>;

const PARALLEL_DOWNLOADS = 3;

/** The providers set up for this deployment. */
export const cloudProviders: CloudProvider[] = [
  ...(import.meta.env.VITE_GOOGLE_CLIENT_ID && import.meta.env.VITE_GOOGLE_PICKER_API_KEY ? ["google" as const] : []),
  ...(import.meta.env.VITE_MICROSOFT_CLIENT_ID ? ["onedrive" as const] : []),
];

const load = (provider: CloudProvider) => provider === "google"
  ? import("./googleDrivePicker")
  : import("./oneDrivePicker");

/**
 * Loads a provider's scripts ahead of the click that opens it. Browsers allow
 * a popup only right after a click, so nothing slow may come in between.
 */
export async function prepareCloudPicker(provider: CloudProvider): Promise<PickFiles> {
  const picker = await load(provider);
  await picker.prepare();
  return picker.pickFiles;
}

export async function downloadCloudFiles(files: CloudFile[]): Promise<{ files: File[]; failed: string[] }> {
  const results: (File | null)[] = [];
  for (let i = 0; i < files.length; i += PARALLEL_DOWNLOADS) {
    results.push(...await Promise.all(files.slice(i, i + PARALLEL_DOWNLOADS).map(async ({ name, size, download }) => {
      try {
        if (size && size > MAX_PDF_MB * 1024 * 1024) throw new Error(`Larger than ${MAX_PDF_MB} MB`);
        return new File([await download()], name, { type: "application/pdf" });
      } catch (error) {
        logger.error("Cloud file download failed", error);
        return null;
      }
    })));
  }
  return {
    files: results.filter((file) => file !== null),
    failed: files.filter((_, i) => !results[i]).map(({ name }) => name),
  };
}

/** Fetches a file's bytes. The error never carries the URL, which can hold a download token. */
export async function fetchBytes(url: string, token?: string): Promise<Blob> {
  const response = await fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  return response.blob();
}
