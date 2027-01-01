import { useRef, useState } from "react";
import { Cloud, CloudDownload, HardDrive } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import {
  cloudProviders, downloadCloudFiles, PopupBlockedError, prepareCloudPicker,
  type CloudFile, type CloudProvider, type DownloadResult, type PickFiles,
} from "../../services/cloudPicker";
import { logger } from "../../utils/logger";
import { SpeechMenu, SpeechMenuItem } from "../SentencePractice/SpeechMenu";
import { ConfirmModal } from "./ConfirmModal";

const NAMES_SHOWN = 3;

const PROVIDERS = {
  google: { name: "Google Drive", icon: HardDrive },
  onedrive: { name: "OneDrive", icon: Cloud },
};

interface CloudImportProps {
  className: string;
  /** Names the button in its tooltip instead of beside the icon. */
  iconOnly?: boolean;
  multiple?: boolean;
  /** Picks out what is worth downloading. */
  choose?: (picked: CloudFile[]) => Promise<CloudFile[]>;
  onFiles: (files: File[]) => void;
  onError: (message: string) => void;
}

/** Menu for choosing PDFs in Google Drive or OneDrive. Shows nothing when neither is set up. */
export function CloudImport({ className, iconOnly, multiple = false, choose, onFiles, onError }: CloudImportProps) {
  const { t, language } = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  const pickers = useRef<Partial<Record<CloudProvider, Promise<PickFiles>>>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [unfinished, setUnfinished] = useState<DownloadResult | null>(null);
  const [blocked, setBlocked] = useState<CloudProvider | null>(null);
  if (cloudProviders.length === 0) return null;

  const prepare = () => cloudProviders.forEach((provider) => {
    const picker = prepareCloudPicker(provider);
    picker.catch(() => undefined);
    pickers.current[provider] = picker;
  });

  const download = async (picked: CloudFile[]) => {
    setUnfinished(null);
    setProgress({ done: 0, total: picked.length });
    try {
      const result = await downloadCloudFiles(picked, (done) => setProgress({ done, total: picked.length }));
      if (result.files.length) onFiles(result.files);
      if (result.failed.length) setUnfinished(result);
    } finally {
      setProgress(null);
    }
  };

  const pick = async (provider: CloudProvider) => {
    const { name } = PROVIDERS[provider];
    setBlocked(null);
    try {
      const pickFiles = await (pickers.current[provider] ?? prepareCloudPicker(provider));
      const picked = await pickFiles({ multiple, locale: language });
      if (!picked?.length) return;
      const wanted = choose ? await choose(picked) : picked;
      if (wanted.length) await download(wanted);
    } catch (error) {
      if (error instanceof PopupBlockedError) return setBlocked(provider);
      logger.error("Cloud import failed", error);
      onError(t("cloud.failed", { provider: name }));
    }
  };

  const label = progress ? t("cloud.downloading", progress) : t("cloud.import");
  const failedNames = unfinished?.failed.slice(0, NAMES_SHOWN).map(({ name }) => name) ?? [];
  const moreFailed = (unfinished?.failed.length ?? 0) - failedNames.length;
  return (
    <>
      <SpeechMenu label={label} icon={CloudDownload} triggerRef={trigger} triggerClass={className}
        showLabel={!iconOnly} busy={!!progress} onOpen={prepare}>
        {(close) => cloudProviders.map((provider) => (
          <SpeechMenuItem key={provider} icon={PROVIDERS[provider].icon} label={PROVIDERS[provider].name}
            onClick={() => { close(); void pick(provider); }} />
        ))}
      </SpeechMenu>
      {progress && (
        <p role="status" className="fixed inset-x-0 bottom-4 z-50 mx-auto flex w-fit items-center gap-2 rounded-full border border-border-hairline bg-base-100 px-4 py-2 text-sm font-medium tabular-nums shadow-floating">
          <span className="loading loading-spinner loading-xs" aria-hidden />
          {label}
        </p>
      )}
      {unfinished?.error && (
        <ConfirmModal isOpen confirmVariant="primary"
          title={t("cloud.downloadFailed", { count: unfinished.failed.length })}
          message={(
            <>
              <span className="block">
                {t(`cloud.problem.${unfinished.error.problem}`)}
                {unfinished.error.code && ` (${unfinished.error.code})`}
              </span>
              <span className="mt-3 block text-sm [overflow-wrap:anywhere]">
                {failedNames.map((name) => <span key={name} className="block">{name}</span>)}
                {moreFailed > 0 && t("cloud.more", { count: moreFailed })}
              </span>
            </>
          )}
          confirmText={t("cloud.retry")} cancelText={t("common.close")}
          onConfirm={() => void download(unfinished.failed)} onCancel={() => setUnfinished(null)} />
      )}
      {blocked && (
        <ConfirmModal isOpen confirmVariant="primary"
          title={t("cloud.openTitle", { provider: PROVIDERS[blocked].name })}
          message={t("cloud.openMessage")}
          confirmText={t("cloud.open")}
          onConfirm={() => void pick(blocked)} onCancel={() => setBlocked(null)} />
      )}
    </>
  );
}
