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

export type DownloadProblem = "signIn" | "limit" | "access" | "tooLarge" | "network" | "other";

export class CloudDownloadError extends Error {
  readonly problem: DownloadProblem;
  /** The provider's status and reason, such as "404 notFound". */
  readonly code: string;
  constructor(problem: DownloadProblem, code = "") {
    super(`Cloud download failed: ${problem} ${code}`.trim());
    this.problem = problem;
    this.code = code;
  }
}

const RETRY_DELAYS_MS = [1000, 3000, 8000];
/** When this many files in a row fail alike, the rest would too. */
const GIVE_UP_AFTER = 6;

function problemOf(status: number, reason: string): DownloadProblem {
  if (status === 401) return "signIn";
  if (status === 429 || (status === 403 && /rateLimit|quota|sharingRateLimit|downloadQuota/i.test(reason))) return "limit";
  if (status === 403 || status === 404) return "access";
  return status >= 500 ? "network" : "other";
}

/** Fetches a file's bytes. The error never carries the URL, which can hold a download token. */
export async function fetchBytes(url: string, token?: string): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
    if (response.ok) return await response.blob();
  } catch {
    throw new CloudDownloadError("network");
  }
  const body = await response.json().catch(() => null) as { error?: { code?: unknown; errors?: { reason?: string }[] } } | null;
  const reason = body?.error?.errors?.[0]?.reason ?? (typeof body?.error?.code === "string" ? body.error.code : "");
  throw new CloudDownloadError(problemOf(response.status, reason), `${response.status} ${reason}`.trim());
}

async function downloadFile({ name, size, download }: CloudFile): Promise<File> {
  if (size && size > MAX_PDF_MB * 1024 * 1024) throw new CloudDownloadError("tooLarge");
  for (let attempt = 0; ; attempt++) {
    try {
      return new File([await download()], name, { type: "application/pdf" });
    } catch (error) {
      const problem = error instanceof CloudDownloadError ? error.problem : "other";
      // Access to a file just picked can take a moment to arrive, so that gets one more try.
      const retries = problem === "limit" || problem === "network" ? RETRY_DELAYS_MS.length : problem === "access" ? 1 : 0;
      if (attempt >= retries) throw error instanceof CloudDownloadError ? error : new CloudDownloadError("other");
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

export interface DownloadResult {
  files: File[];
  failed: CloudFile[];
  /** Why the last failed file failed. */
  error?: CloudDownloadError;
}

export async function downloadCloudFiles(picked: CloudFile[], onProgress?: (done: number) => void): Promise<DownloadResult> {
  const result: DownloadResult = { files: [], failed: [] };
  let alike = 0;
  for (let i = 0; i < picked.length; i += PARALLEL_DOWNLOADS) {
    const batch = picked.slice(i, i + PARALLEL_DOWNLOADS);
    const outcomes = await Promise.allSettled(batch.map(downloadFile));
    outcomes.forEach((outcome, index) => {
      if (outcome.status === "fulfilled") {
        result.files.push(outcome.value);
        alike = 0;
        return;
      }
      const error = outcome.reason as CloudDownloadError;
      logger.error("Cloud file download failed", error);
      alike = error.problem !== "tooLarge" && error.message === result.error?.message ? alike + 1 : 1;
      result.failed.push(batch[index]);
      result.error = error;
    });
    onProgress?.(i + batch.length);
    if (alike >= GIVE_UP_AFTER) {
      result.failed.push(...picked.slice(i + batch.length));
      break;
    }
  }
  return result;
}
