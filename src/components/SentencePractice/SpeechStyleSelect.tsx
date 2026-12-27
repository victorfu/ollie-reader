import microphone from "../../assets/competition-microphone.png";
import masks from "../../assets/dramatic-masks.png";
import waveform from "../../assets/natural-waveform.png";
import { useLanguage } from "../../hooks/useLanguage";
import { speechStyles } from "../../hooks/useSpeechStyle";
import type { SpeechStyle } from "../../types/sentencePractice";

const styleIcons: Record<SpeechStyle, string> = {
  natural: waveform,
  competition: microphone,
  dramatic: masks,
};

interface Props {
  value: SpeechStyle;
  onChange(style: SpeechStyle): void;
}

export function SpeechStyleSelect({ value, onChange }: Props) {
  const { t } = useLanguage();
  return (
    <label className="inline-flex justify-self-end items-center gap-2 text-sm text-muted-foreground">
      <span className="sr-only">{t("practice.style.sentence")}</span>
      <span className="relative">
        <img src={styleIcons[value]} alt="" width={24} height={24}
          className="pointer-events-none absolute left-2 top-1/2 z-10 size-6 -translate-y-1/2 object-contain" />
        <select className="select select-sm min-h-11 sm:min-h-9 pointer-coarse:min-h-11 w-auto rounded-lg border-border-hairline bg-base-100 pl-9 text-base-content"
          value={value}
          onChange={event => onChange(event.target.value as SpeechStyle)}>
          {speechStyles.map(style => (
            <option key={style} value={style}>{t(`practice.style.${style}`)}</option>
          ))}
        </select>
      </span>
    </label>
  );
}
