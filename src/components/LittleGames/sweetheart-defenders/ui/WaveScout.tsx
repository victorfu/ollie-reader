import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Feather, Footprints } from "lucide-react";
import { T } from "../../../common/T";
import { useLanguage } from "../../../../hooks/useLanguage";
import { HEIGHT, WIDTH } from "../constants";
import { scoutGroup } from "../engine/scouting";
import { getEnemyHp } from "../engine/waves";
import type { CompiledLevel } from "../engine/simulation";
import { battleArt, sceneUrl } from "../render/battleArt";
import { waitForSprite } from "../render/sprites";
import { renderScoutMap, type ScoutRoute } from "../render/renderer";
import type { TowerCharacter, Vec2, WaveGroup } from "../types";
import { tacticFor } from "../data/waveBuilder";
import { getEnemy } from "../data/enemies";
import { Popup } from "./Popup";
import { BattleIcon } from "./BattleIcon";
import type { HudSnapshot } from "./BattleScreen";
import { characterName, enemyNameKey, levelStrategyKey } from "./names";
import { counters } from "./matchup";

export type ScoutPlan = { wave: number; route: ScoutRoute; kind: WaveGroup["kind"] };

type Props = {
  level: CompiledLevel;
  hud: HudSnapshot;
  squad: TowerCharacter[];
  onClose: () => void;
  onPreview: (slotId: string, petId: string, plan: ScoutPlan) => void;
};

const position = ({ x, y }: Vec2) => ({ left: `${x / WIDTH * 100}%`, top: `${y / HEIGHT * 100}%` });

export function WaveScout({ level, hud, squad, onClose, onPreview }: Props) {
  const { t, language } = useLanguage();
  const [wave, setWave] = useState(hud.waveNumber);
  const [index, setIndex] = useState(0);
  const [petId, setPetId] = useState<string>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const groups = useMemo(() => [...level.spec.waves[wave - 1].groups]
    .sort((a, b) => a.delayMs - b.delayMs), [level, wave]);
  const group = groups[index];
  const spec = level.spec.waves[wave - 1];
  const tactics = groups.map(entry => {
    const tactic = tacticFor(entry, groups);
    return tactic && (level.spec.elite || spec[tactic]) ? tactic : null;
  });
  const { enemy, defenders, options } = useMemo(
    () => scoutGroup(level, group, hud.towers, squad), [level, group, hud.towers, squad],
  );
  const route = useMemo(() => ({
    index: group.pathIndex ?? 0, flying: !!enemy.flying,
  }), [group, enemy.flying]);
  const count = defenders.filter(d => d.inRange).length;
  const pick = options.find(o => o.slot && o.pet.id === petId)
    ?? options.find(o => o.slot && counters(o.pet, enemy) && o.cost <= hud.frosting)
    ?? options.find(o => o.slot && o.cost <= hud.frosting)
    ?? options.find(o => o.slot);

  useEffect(() => {
    if (typeof CanvasRenderingContext2D === "undefined") return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    let active = true;
    void Promise.all(battleArt(level.spec).map(waitForSprite)).then(() => {
      if (active) renderScoutMap(ctx, level, route, pick?.slot);
    });
    return () => { active = false; };
  }, [level, route, pick?.slot]);

  function changeWave(n: number) {
    setWave(n);
    setIndex(0);
    setPetId(undefined);
  }

  return (
    <Popup titleKey="defenders.scout.title" subtitle={t("defenders.scout.schedule")}
      panelClassName="td-scout-sheet max-w-4xl" onClose={onClose}>
      <div className="td-scout">
        <div>
          <div className="td-scout-nav">
            <button type="button" disabled={wave <= hud.waveNumber} aria-label={t("defenders.scout.prev")}
              onClick={() => changeWave(wave - 1)}><ChevronLeft size={18} /></button>
            <strong aria-live="polite">{t("defenders.hud.wave", { n: wave })} / {hud.waveCount}</strong>
            <button type="button" disabled={wave >= hud.waveCount} aria-label={t("defenders.scout.next")}
              onClick={() => changeWave(wave + 1)}><ChevronRight size={18} /></button>
          </div>
          <div key={wave} className="td-scout-groups">
            {groups.map((entry, i) => {
              const unit = getEnemy(entry.kind);
              const tactic = tactics[i];
              return (
                <button type="button" className="td-entry" key={i} aria-pressed={i === index}
                  onClick={() => { setIndex(i); setPetId(undefined); }}>
                  <img src={unit.sprite} alt="" />
                  <span>
                    <b><T k={enemyNameKey(entry.kind)} /> ×{entry.count}</b>
                    <small>
                      {unit.flying ? <Feather size={14} /> : <Footprints size={14} />}
                      {tactic && <strong><T k={`defenders.formation.${tactic}`} /></strong>}
                      {t("defenders.scout.entry", { n: (entry.pathIndex ?? 0) + 1 })} · {entry.delayMs / 1000}s
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="td-strategy-note">
            <T k={level.spec.elite ? "defenders.elite.info" : levelStrategyKey(level.spec.id)} />
          </p>
        </div>
        <div className="td-plan">
          <div className="td-scout-map" aria-hidden="true">
            <canvas ref={canvas} width={WIDTH} height={HEIGHT}
              style={{ backgroundImage: `url(${sceneUrl(level.spec)})` }} />
            {defenders.map(d => (
              <img key={d.slot.id} src={d.pet.sprite} alt="" style={position(d.slot)} data-reach={d.inRange} />
            ))}
            {pick?.slot && <img className="td-proposal" src={pick.pet.sprite} alt="" style={position(pick.slot)} />}
          </div>
          <div className="td-scout-stats" aria-live="polite">
            <strong>{t(enemy.flying ? "defenders.scout.air" : "defenders.scout.ground", { n: count })}</strong>
            <span>HP {getEnemyHp(group.kind, wave - 1, level.spec.hpScale)}</span>
            {enemy.armor > 0 && <span>{t("defenders.scout.armor", { n: Math.round(enemy.armor * 100) })}</span>}
          </div>
          <p><T k={tactics[index] === "escort" ? "defenders.formation.shield" : tactics[index] === "slipstream" ? "defenders.formation.haste" : `defenders.guide.tip.${enemy.id}`} /></p>
          {pick?.slot ? (
            <div className="td-deployment">
              <div className="td-scout-picks">
                {options.map(o => (
                  <button type="button" key={o.pet.id} disabled={!o.slot} aria-pressed={pick.pet === o.pet}
                    className="td-entry" onClick={() => setPetId(o.pet.id)}
                    aria-label={characterName(o.pet, language)} title={characterName(o.pet, language)}>
                    <img src={o.pet.sprite} alt="" />
                    {counters(o.pet, enemy) && <b>×2</b>}
                  </button>
                ))}
              </div>
              <p>{t("defenders.scout.window", { name: characterName(pick.pet, language), seconds: pick.seconds.toFixed(1) })}</p>
              <button type="button" className="td-primary" onClick={() => {
                if (pick.slot) onPreview(pick.slot.id, pick.pet.id, { wave, route, kind: enemy.id });
              }}>
                <T k="defenders.scout.preview" /> <BattleIcon icon="candy" /> {pick.cost}
              </button>
            </div>
          ) : <p className="td-deployment font-bold"><T k="defenders.scout.none" /></p>}
        </div>
      </div>
    </Popup>
  );
}
