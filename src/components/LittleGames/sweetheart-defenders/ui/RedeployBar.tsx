import { ArrowRightLeft, MoveRight } from "lucide-react";
import { T } from "../../../common/T";
import { getCharacter } from "../data/characters";
import { redeployCost } from "../engine/economy";
import { getTowerStatsAtSlot, type CompiledLevel } from "../engine/simulation";
import { BattleIcon } from "./BattleIcon";
import type { HudSnapshot } from "./BattleScreen";
import { CharacterName } from "./CharacterName";

type Tower = HudSnapshot["towers"][number];

function RangeChange({ level, tower, to }: { level: CompiledLevel; tower: Tower; to: string }) {
  const pet = getCharacter(tower.characterId)!;
  const range = (id: string) => Math.round(
    getTowerStatsAtSlot(level, id, pet, tower.level, tower.spec, tower.mastery).range,
  );
  return (
    <div className="td-move-range">
      <CharacterName character={pet} /> Lv.{tower.level}
      <span><T k="defenders.stat.range" /> {range(tower.slotId)} → {range(to)}</span>
    </div>
  );
}

export function RedeployBar({ level, source, target, destination, frosting, onCancel, onConfirm }: {
  level: CompiledLevel;
  source: Tower;
  target?: Tower;
  destination: string;
  frosting: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ready = source.slotId !== destination;
  const cost = redeployCost(!!target);
  return (
    <div className="td-move-bar">
      <div role="status">
        {ready ? (
          <>
            <RangeChange level={level} tower={source} to={destination} />
            {target && <RangeChange level={level} tower={target} to={source.slotId} />}
          </>
        ) : <T k="defenders.move.help" />}
      </div>
      <button type="button" className="td-secondary px-3" onClick={onCancel}>
        <T k="defenders.tower.cancel" />
      </button>
      {ready && (
        <button type="button" className="td-primary td-move-confirm" disabled={frosting < cost} onClick={onConfirm}>
          {target ? <ArrowRightLeft size={16} /> : <MoveRight size={16} />}
          <T k={frosting < cost ? "defenders.tower.short" : target ? "defenders.move.swap" : "defenders.move.confirm"} />
          <BattleIcon icon="candy" /> {frosting < cost ? cost - frosting : cost}
        </button>
      )}
    </div>
  );
}
