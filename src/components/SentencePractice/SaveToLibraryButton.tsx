import { useState } from "react";
import { Check, ListMusic } from "lucide-react";
import { useAudioUploads } from "../../hooks/useAudioUploads";
import { useLanguage } from "../../hooks/useLanguage";

interface SaveToLibraryButtonProps {
  audio: Blob;
  title: string;
}

/** Copies a demo recording into the audio library, once per recording. */
export function SaveToLibraryButton({ audio, title }: SaveToLibraryButtonProps) {
  const { t } = useLanguage();
  const { uploads, loading, uploading, uploadAudio } = useAudioUploads();
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState("");
  // Recognizes a copy saved earlier, so reopening the demo does not duplicate it.
  const saved = justSaved
    || uploads.some(upload => upload.title === title.trim() && upload.fileSize === audio.size);

  const save = async () => {
    setError("");
    const result = await uploadAudio(new File([audio], "speech.mp3", { type: "audio/mpeg" }), title);
    if (result.success) setJustSaved(true);
    else setError(result.message);
  };

  return (
    <>
      {error && <p role="alert" className="order-first w-full text-sm text-error">{error}</p>}
      <button type="button" className="btn min-h-11" disabled={saved || loading || uploading}
        onClick={() => void save()}>
        {uploading
          ? <span className="loading loading-spinner loading-sm" aria-hidden />
          : saved ? <Check size={18} aria-hidden /> : <ListMusic size={18} aria-hidden />}
        <span aria-live="polite">
          {t(uploading ? "practice.demo.librarySaving"
            : saved ? "practice.demo.librarySaved" : "practice.demo.librarySave")}
        </span>
      </button>
    </>
  );
}
