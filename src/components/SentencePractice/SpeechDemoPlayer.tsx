import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CarFront, Captions, ChevronDown, X, Minus, Pause, Play, Plus, Repeat1, RotateCcw, RotateCw, SkipBack, Volume2, VolumeX } from "lucide-react";
import { useSpeechDemoCaptions } from "../../hooks/useSpeechDemoCaptions";
import { Tooltip } from "../common/Tooltip";
import { useLanguage } from "../../hooks/useLanguage";
import { formatPodcastTime as formatTime } from "../../utils/podcastTime";

const MIN = 50;
const MAX = 125;
const STEP = 5;
const DEFAULT = 85;

function savedSpeed(key: string) {
  try {
    const value = Number(localStorage.getItem(key));
    if (value >= MIN && value <= MAX && value % STEP === 0) return value;
  } catch {
    // Playback also works with browser storage disabled.
  }
  return DEFAULT;
}

const iconButton = "btn btn-ghost btn-circle size-11 shrink-0";
const rateLabel = (percent: number) => `${percent / 100}×`;

interface SpeechDemoPlayerProps {
  url: string;
  userId: string;
  title: string;
  recording: Blob;
  script: string;
  initialCarMode?: boolean;
}

export function SpeechDemoPlayer({ url, userId, title, recording, script, initialCarMode = false }: SpeechDemoPlayerProps) {
  const { t } = useLanguage();
  const key = `ollie:speechDemoSpeed:${userId}`;
  const audio = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState(() => savedSpeed(key));
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState(1);
  const [failed, setFailed] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [carMode, setCarMode] = useState(initialCarMode);
  const [highlightWord, setHighlightWord] = useState(true);
  const carDialog = useRef<HTMLDialogElement>(null);
  const captions = useSpeechDemoCaptions(recording, script, duration, time, showCaptions || carMode);

  useLayoutEffect(() => {
    const dialog = carDialog.current;
    if (carMode && dialog && !dialog.open) dialog.showModal();
  }, [carMode]);

  useEffect(() => {
    const media = audio.current!;
    media.preservesPitch = true;
    media.defaultPlaybackRate = speed / 100;
    media.playbackRate = speed / 100;
  }, [speed]);

  useEffect(() => {
    const media = audio.current!;
    return () => media.pause();
  }, []);

  function changeSpeed(value: number) {
    setSpeed(value);
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // Keep the in-session speed even when the preference cannot be saved.
    }
  }

  function seek(seconds: number) {
    const media = audio.current!;
    media.currentTime = Math.min(duration, Math.max(0, seconds));
    setTime(media.currentTime);
  }

  function toggle() {
    const media = audio.current!;
    if (!media.paused) {
      media.pause();
      return;
    }
    setFailed(false);
    void media.play().catch(error => {
      if (error.name !== "AbortError") setFailed(true);
    });
  }

  const captionLine = (active: number) => (
    <p lang="en" className="text-center font-semibold leading-snug [overflow-wrap:anywhere]">
      {captions.words.map((word, index) => (
        <span key={index}>
          {index > 0 && " "}
          <span aria-current={index === active ? "true" : undefined}
            className={index === active ? "rounded bg-yellow-300 text-slate-950" : undefined}>
            {word}
          </span>
        </span>
      ))}
    </p>
  );
  const captionStatus = captions.status === "estimated" ? t("practice.demo.estimated")
    : captions.status === "preparing" ? t("practice.demo.aligning") : null;
  const playLabel = t(playing ? "listening.pause" : "listening.play");
  return (
    <div className="rounded-xl border border-border-hairline bg-base-200/60 p-3 sm:p-4">
      <audio
        ref={audio}
        src={url}
        autoPlay
        loop={loop}
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onSeeked={event => setTime(event.currentTarget.currentTime)}
        onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
        onDurationChange={({ currentTarget }) => {
          if (Number.isFinite(currentTarget.duration)) setDuration(currentTarget.duration);
        }}
        onError={() => setFailed(true)}
      />
      <div className="flex flex-wrap items-center justify-between gap-1">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" role="switch" className="toggle toggle-sm toggle-primary"
            checked={showCaptions} onChange={event => setShowCaptions(event.target.checked)} />
          {t("listening.captions.title")}
        </label>
        <Tooltip content={t("practice.demo.car")} position="left">
          <button type="button" className="btn btn-square btn-ghost size-11 text-primary"
            aria-label={t("practice.demo.car")} onClick={() => setCarMode(true)}>
            <CarFront size={20} aria-hidden />
          </button>
        </Tooltip>
      </div>
      {showCaptions && (
        <div className="rounded-lg bg-base-100 p-3">
          <div className="grid min-h-20 items-center text-xl">{captionLine(captions.active)}</div>
          {captionStatus && <p className="mt-1 text-center text-xs text-muted-foreground">{captionStatus}</p>}
        </div>
      )}
      <dialog ref={carDialog} aria-label={t("practice.demo.car")}
        onCancel={event => {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.close();
        }}
        onClose={() => setCarMode(false)}
        className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-slate-950 p-0 text-white">
        {carMode && (
          <div className="flex h-full min-h-0 flex-col gap-1 p-3 sm:px-6">
            <header className="flex shrink-0 items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-sm text-slate-300">{title}</span>
              <button type="button" aria-pressed={highlightWord}
                aria-label={t("practice.demo.highlight")}
                className="grid size-12 place-items-center rounded-xl bg-white/10 aria-pressed:text-yellow-300"
                onClick={() => setHighlightWord(!highlightWord)}><Captions size={25} /></button>
              <button type="button" aria-label={t("practice.demo.exitCar")}
                className="grid size-12 place-items-center rounded-xl bg-white/10"
                onClick={() => carDialog.current?.close()}><X size={26} /></button>
            </header>
            <div className="grid min-h-0 flex-1 items-center overflow-y-auto text-[clamp(1.5rem,min(5vw,10dvh),4.5rem)]">
              {captionLine(highlightWord ? captions.active : -1)}
            </div>
            <footer className="shrink-0">
              <div className="flex flex-wrap justify-center gap-x-3 text-center text-xs text-slate-300">
                {captionStatus && <span>{captionStatus}</span>}
                {failed && <span role="alert">{t("practice.demo.playFailed")}</span>}
              </div>
              <div className="flex items-center gap-3 text-base tabular-nums">
                <span>{formatTime(time)}</span>
                <input type="range" aria-label={t("listening.player.progress")} min={0} max={duration}
                  step={0.1} value={time} disabled={!duration} onChange={event => seek(event.target.valueAsNumber)}
                  className="h-11 min-w-0 flex-1 accent-yellow-300" />
                <span>{formatTime(duration)}</span>
              </div>
              <div className="flex items-center justify-center gap-2 sm:gap-5">
                <button type="button" className="flex min-h-14 min-w-14 items-center justify-center gap-1 rounded-xl bg-white/10 sm:w-24"
                  aria-label={t("practice.demo.back")} disabled={!duration} onClick={() => seek(audio.current!.currentTime - 5)}>
                  <RotateCcw size={22} />5
                </button>
                <button type="button" aria-label={playLabel} onClick={toggle}
                  className="grid min-h-14 min-w-16 place-items-center rounded-xl bg-yellow-300 text-slate-950 sm:w-32">
                  {playing ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" />}
                </button>
                <button type="button" className="flex min-h-14 min-w-14 items-center justify-center gap-1 rounded-xl bg-white/10 sm:w-24"
                  aria-label={t("practice.demo.forward")} disabled={!duration} onClick={() => seek(audio.current!.currentTime + 5)}>
                  5<RotateCw size={22} />
                </button>
                <div className="relative shrink-0">
                  <select
                    aria-label={t("listening.player.speed")}
                    value={speed}
                    onChange={event => changeSpeed(Number(event.target.value))}
                    className="min-h-14 w-24 cursor-pointer appearance-none rounded-xl bg-slate-800 pl-3 pr-8 text-lg font-semibold tabular-nums sm:w-28 sm:pl-4 sm:pr-10"
                  >
                    {Array.from({ length: (MAX - MIN) / STEP + 1 }, (_, i) => MIN + i * STEP)
                      .map(value => <option key={value} value={value}>{rateLabel(value)}</option>)}
                  </select>
                  <ChevronDown
                    aria-hidden
                    size={18}
                    className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 sm:right-3"
                  />
                </div>
              </div>
            </footer>
          </div>
        )}
      </dialog>
      <div className="flex items-center gap-2 text-xs font-medium tabular-nums">
        <span>{formatTime(time)}</span>
        <input
          className="h-11 min-w-0 flex-1 cursor-pointer accent-primary"
          type="range" min={0} max={duration} step={0.1} value={time}
          aria-label={t("listening.player.progress")} aria-valuetext={formatTime(time)}
          disabled={!duration} onChange={event => seek(event.target.valueAsNumber)}
        />
        <span>{formatTime(duration)}</span>
      </div>

      <div className="flex items-center justify-evenly pb-3">
        <button type="button" className={iconButton} disabled={!duration}
          aria-label={t("practice.demo.restart")} title={t("practice.demo.restart")} onClick={() => seek(0)}>
          <SkipBack size={18} />
        </button>
        <button type="button" className={iconButton} disabled={!duration}
          aria-label={t("practice.demo.back")} title={t("practice.demo.back")}
          onClick={() => seek(audio.current!.currentTime - 5)}>
          <RotateCcw size={22} /><span className="absolute mt-0.5 text-[10px]">5</span>
        </button>
        <button type="button" className="btn btn-primary btn-circle size-12 shadow-sm"
          aria-label={playLabel} title={playLabel} onClick={toggle}>
          {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
        </button>
        <button type="button" className={iconButton} disabled={!duration}
          aria-label={t("practice.demo.forward")} title={t("practice.demo.forward")}
          onClick={() => seek(audio.current!.currentTime + 5)}>
          <RotateCw size={22} /><span className="absolute mt-0.5 text-[10px]">5</span>
        </button>
        <button type="button" className={`${iconButton} ${loop ? "bg-primary/10 text-primary" : ""}`}
          aria-label={t("practice.demo.loop")} title={t("practice.demo.loop")}
          aria-pressed={loop} onClick={() => setLoop(!loop)}>
          <Repeat1 size={20} />
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border-hairline pt-2">
        <span className="text-sm font-medium">{t("listening.player.speed")}</span>
        <output className="font-semibold text-primary tabular-nums">{rateLabel(speed)}</output>
        <label className="flex items-center gap-1 text-muted-foreground">
          {volume ? <Volume2 size={16} /> : <VolumeX size={16} />}
          <input type="range" min={0} max={1} step={0.05} value={volume}
            aria-label={t("practice.demo.volume")} className="h-11 w-16 cursor-pointer accent-primary sm:w-24"
            onChange={event => {
              const media = audio.current!;
              media.volume = event.target.valueAsNumber;
              setVolume(media.volume);
            }} />
        </label>
      </div>
      <div className="flex items-center justify-between gap-1">
        <button type="button" className={iconButton} disabled={speed <= MIN}
          aria-label={t("practice.demo.slower")} onClick={() => changeSpeed(speed - STEP)}>
          <Minus size={18} />
        </button>
        <div className="grid flex-1 grid-cols-2 gap-1 min-[360px]:grid-cols-4">
          {[70, 85, 90, 100].map(value => (
            <button key={value} type="button" aria-pressed={speed === value}
              className={`btn min-h-11 min-w-0 px-0 text-sm tabular-nums ${speed === value ? "btn-primary" : "bg-base-100"}`}
              onClick={() => changeSpeed(value)}>
              {rateLabel(value)}
            </button>
          ))}
        </div>
        <button type="button" className={iconButton} disabled={speed >= MAX}
          aria-label={t("practice.demo.faster")} onClick={() => changeSpeed(speed + STEP)}>
          <Plus size={18} />
        </button>
      </div>
      {failed && <p role="alert" className="mt-2 text-sm text-error">{t("practice.demo.playFailed")}</p>}
    </div>
  );
}
