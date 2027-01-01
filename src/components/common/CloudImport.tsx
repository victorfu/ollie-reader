import { useRef, useState } from "react";
import { Cloud, CloudDownload, HardDrive } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import {
  cloudProviders, downloadCloudFiles, PopupBlockedError, prepareCloudPicker, type CloudProvider, type PickFiles,
} from "../../services/cloudPicker";
import { logger } from "../../utils/logger";
import { SpeechMenu, SpeechMenuItem } from "../SentencePractice/SpeechMenu";
import { ConfirmModal } from "./ConfirmModal";

const PROVIDERS = {
  google: { name: "Google Drive", icon: HardDrive },
  onedrive: { name: "OneDrive", icon: Cloud },
};

interface CloudImportProps {
  className: string;
  /** Names the button in its tooltip instead of beside the icon. */
  iconOnly?: boolean;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  onError: (message: string) => void;
}

/** Menu for choosing PDFs in Google Drive or OneDrive. Shows nothing when neither is set up. */
export function CloudImport({ className, iconOnly, multiple = false, onFiles, onError }: CloudImportProps) {
  const { t, language } = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  const pickers = useRef<Partial<Record<CloudProvider, Promise<PickFiles>>>>({});
  const [downloading, setDownloading] = useState(false);
  const [blocked, setBlocked] = useState<CloudProvider | null>(null);
  if (cloudProviders.length === 0) return null;

  const prepare = () => cloudProviders.forEach((provider) => {
    const picker = prepareCloudPicker(provider);
    picker.catch(() => undefined);
    pickers.current[provider] = picker;
  });

  const pick = async (provider: CloudProvider) => {
    const { name } = PROVIDERS[provider];
    setBlocked(null);
    try {
      const pickFiles = await (pickers.current[provider] ?? prepareCloudPicker(provider));
      const picked = await pickFiles({ multiple, locale: language });
      if (!picked?.length) return;
      setDownloading(true);
      const { files, failed } = await downloadCloudFiles(picked);
      if (files.length) onFiles(files);
      if (failed.length) onError(t("cloud.downloadFailed", { files: failed.join("、") }));
    } catch (error) {
      if (error instanceof PopupBlockedError) return setBlocked(provider);
      logger.error("Cloud import failed", error);
      onError(t("cloud.failed", { provider: name }));
    } finally {
      setDownloading(false);
    }
  };

  const label = t(downloading ? "cloud.downloading" : "cloud.import");
  return (
    <>
      <SpeechMenu label={label} icon={CloudDownload} triggerRef={trigger} triggerClass={className}
        showLabel={!iconOnly} busy={downloading} onOpen={prepare}>
        {(close) => cloudProviders.map((provider) => (
          <SpeechMenuItem key={provider} icon={PROVIDERS[provider].icon} label={PROVIDERS[provider].name}
            onClick={() => { close(); void pick(provider); }} />
        ))}
      </SpeechMenu>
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
