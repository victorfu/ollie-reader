import { Zap } from "lucide-react";
import { T } from "../../../common/T";
import { CHAPTERS, type Chapter } from "../data/chapters";
import type { HudSnapshot } from "./BattleScreen";

export function ChapterBar({ chapter, hud, trigger }: {
  chapter: Chapter;
  hud: HudSnapshot;
  trigger: () => void;
}) {
  const seconds = hud.castSeconds ?? 0;
  const targets = hud.targets ?? 0;
  const ready = !hud.deviceUsed && (targets > 0 || seconds > 0);
  return (
    <div className="flex min-h-11 items-center justify-center gap-3 bg-white/90 px-3 text-xs font-semibold text-slate-800">
      <span role="status" className="min-w-0">
        {seconds > 0 ? (
          <strong className="text-rose-800">
            <T k={`defenders.spell.${chapter}`} /> · {seconds}s
            {!hud.deviceUsed && <> · <T k="defenders.device.interrupt" /></>}
          </strong>
        ) : hud.notice === "interrupted" ? (
          <strong className="text-teal-800"><T k="defenders.device.stopped" /></strong>
        ) : hud.notice === "cast" ? (
          <strong className="text-rose-800"><T k={`defenders.spell.${chapter}`} /></strong>
        ) : (
          <>
            <T k={`defenders.device.${chapter}`} />
            <span className="ml-2 hidden font-normal text-slate-600 lg:inline">
              <T k="defenders.device.tip" />
            </span>
          </>
        )}
      </span>
      <button type="button" disabled={!ready} onClick={trigger}
        style={{ backgroundColor: ready ? CHAPTERS[chapter].color : undefined }}
        className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-3 font-bold text-white shadow-sm hover:brightness-110 disabled:bg-slate-100 disabled:text-slate-600">
        <Zap size={15} aria-hidden="true" />
        <T k={`defenders.switch.${chapter}`} />
        {hud.deviceUsed ? <T k="defenders.elite.used" />
          : seconds > 0 ? <T k="defenders.device.stop" /> : <span>×{targets}</span>}
      </button>
    </div>
  );
}
