import { DeviceIcon } from "./BattleIcon";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import type { Chapter } from "../data/chapters";
import type { HudSnapshot } from "./BattleScreen";

export function ChapterBar({
  chapter,
  hud,
  trigger,
}: {
  chapter: Chapter;
  hud: HudSnapshot;
  trigger: () => void;
}) {
  const { t } = useLanguage();
  const seconds = hud.castSeconds ?? 0;
  const targets = hud.targets ?? 0;
  const ready = !hud.deviceUsed && (targets > 0 || seconds > 0);
  return (
    <button
      type="button"
      disabled={!ready}
      onClick={trigger}
      title={t(`defenders.device.${chapter}`) + " · " + t("defenders.device.tip")}
      className="td-power td-device"
      data-warning={seconds > 0}
    >
      <DeviceIcon id={chapter} />
      <span>
        <T k={`defenders.switch.${chapter}`} />
        <small>
          {hud.deviceUsed ? (
            <T k="defenders.elite.used" />
          ) : seconds > 0 ? (
            <T k="defenders.device.stop" />
          ) : (
            <T k="defenders.field.targets" params={{ n: targets }} />
          )}
        </small>
      </span>
      {ready && <b className="td-device-count" aria-hidden="true">{seconds > 0 ? "!" : targets}</b>}
      <kbd>W</kbd>
    </button>
  );
}

export function ChapterStatus({ chapter, hud }: { chapter: Chapter; hud: HudSnapshot }) {
  const seconds = hud.castSeconds ?? 0;
  return (
    <>
      {seconds > 0 ? (
        <strong className="text-rose-200">
          <T k={`defenders.spell.${chapter}`} /> · {seconds}s
          {!hud.deviceUsed && (
            <>
              {" "}
              · <T k="defenders.device.interrupt" />
            </>
          )}
        </strong>
      ) : hud.notice === "interrupted" ? (
        <strong className="text-emerald-200">
          <T k="defenders.device.stopped" />
        </strong>
      ) : hud.notice === "cast" ? (
        <strong className="text-rose-200">
          <T k={`defenders.spell.${chapter}`} />
        </strong>
      ) : (
        <>
          <T k={`defenders.device.${chapter}`} />
          <span className="hidden font-normal text-amber-100/80 lg:block">
            <T k="defenders.device.tip" />
          </span>
        </>
      )}
    </>
  );
}
