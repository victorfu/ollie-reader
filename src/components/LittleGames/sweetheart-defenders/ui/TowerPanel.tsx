import { counters } from "./matchup";
import { getEnemy } from "../data/enemies";
import { memo, useState, type CSSProperties } from "react";
import { MASTERY_COST, MAX_RANK, perk, TRACKS } from "../data/mastery";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { getTowerStats, getTrait } from "../engine/combat";
import { CharacterTags } from "./CharacterTags";
import {
  redeployCost,
  getPlaceCost,
  getPlacementCost,
  getSellRefund,
  getUpgradeCost,
} from "../engine/economy";
import {
  targetingModesFor,
  usesTargeting,
  type TargetingMode,
} from "../engine/targeting";
import { Candy, X } from "lucide-react";
import { playSfx } from "../audio";
import { SPEC_PATHS, type SpecPath } from "../data/specialisations";
import type { EnemyKind, Mastery, LiveTower, TowerCharacter, TowerLevel } from "../types";
import type { MessageKey } from "../../../../i18n/translate";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import { CharacterName } from "./CharacterName";
import { characterName, enemyNameKey, specDescKey, specNameKey } from "./names";
import { TUTORIAL_HIGHLIGHT } from "./tutorial";

/** TowerPanel 只需要知道塔的等級，不需要冷卻、傷害那些每幀都在動的欄位。 */
type TowerSummary = Pick<
  LiveTower,
  "slotId" | "characterId" | "level" | "spec" | "paid" | "targeting" | "mastery"
>;

type Props = {
  scoutWave?: number;
  threats?: EnemyKind[];
  offset?: { x: number; y: number; clearance: number };
  rangeBonus?: number;
  tower: TowerSummary | undefined;
  pet: TowerCharacter | undefined;
  frosting: number;
  availableCharacters: TowerCharacter[];
  /** 場上所有的塔；同一個角色越放越貴，價錢要照這份名單算。 */
  fieldTowers: readonly { characterId: string }[];
  previewCharacterId: string | null;
  onPreviewCharacter: (characterId: string | null) => void;
  onPlace: (characterId: string) => void;
  onLearn?: (track: keyof Mastery) => void;
  onUpgrade: (spec?: SpecPath) => void;
  onRedeploy?: () => void;
  onSell: () => void;
  onSetTargeting: (mode: TargetingMode) => void;
  onClose: () => void;
};

// 以塔位距畫面中心的偏移量，將面板放在空間較大的一側。
export function TowerPanel({
  scoutWave,
  threats = [],
  offset = { x: 0, y: 0, clearance: 0 },
  rangeBonus = 0,
  tower,
  pet,
  frosting,
  availableCharacters,
  fieldTowers,
  previewCharacterId,
  onPreviewCharacter,
  onPlace,
  onLearn,
  onUpgrade,
  onRedeploy,
  onSell,
  onSetTargeting,
  onClose,
}: Props) {
  return (
    <div className="td-anchor" data-side={offset.x > 0 ? "left" : "right"}
      data-vertical={offset.y > 0 ? "above" : "below"}
      style={{ "--slot-x": offset.x + "px", "--slot-y": offset.y + "px", "--clear": offset.clearance + "px" } as CSSProperties}>
      <div className="td-panel">
        {tower && pet ? (
          <OccupiedSlot
            rangeBonus={rangeBonus}
            tower={tower}
            pet={pet}
            frosting={frosting}
            onLearn={onLearn}
            onUpgrade={onUpgrade}
            onRedeploy={onRedeploy}
            onSell={onSell}
            onSetTargeting={onSetTargeting}
            onClose={onClose}
          />
        ) : (
          <EmptySlot
            scoutWave={scoutWave}
            threats={threats}
            rangeBonus={rangeBonus}
            frosting={frosting}
            availableCharacters={availableCharacters}
            fieldTowers={fieldTowers}
            previewCharacterId={previewCharacterId}
            onPreviewCharacter={onPreviewCharacter}
            onPlace={onPlace}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  );
}

const PetDetails = memo(function PetDetails({
  hidden = false,
  rangeBonus,
  pet,
  level,
  spec = null,
  mastery,
}: {
  hidden?: boolean;
  rangeBonus: number;
  pet: TowerCharacter;
  level: TowerLevel;
  spec?: SpecPath | null;
  mastery?: Mastery;
}) {
  const element = pet.elements[0];
  const archetype = ARCHETYPE_BY_ELEMENT[element];
  const trait = getTrait(pet);
  const stats = getTowerStats(pet, level, spec, mastery);

  return (
    <div className="td-stats" aria-hidden={hidden || undefined}>
      <p className="text-xs leading-snug text-slate-600">
        <span className="font-semibold text-slate-700">
          <T k={`defenders.archetype.${archetype}`} />
          {spec && (
            <>
              {" · "}
              <T k={specNameKey(archetype, spec)} />
            </>
          )}
        </span>
        {" · "}
        <T k={`defenders.archetypeDesc.${archetype}`} />
      </p>
      <p className="text-xs leading-snug text-slate-600">
        <span className="font-semibold text-slate-700">
          <T k={`defenders.trait.${trait}`} />
        </span>
        {" · "}
        <T k={`defenders.traitDesc.${trait}`} />
      </p>
      <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
        <Metric label="defenders.stat.element">
          <T k={`defenders.element.${element}`} />
        </Metric>
        <Metric label="defenders.stat.range">{Math.round(stats.range * (1 + rangeBonus))}
          {rangeBonus > 0 && <span className="ml-1 text-teal-700">+{Math.round(rangeBonus * 100)}%</span>}</Metric>
        {stats.cheerBonus > 0 && (
          <Metric label="defenders.skill.cheer">{Math.round(stats.cheerBonus * 100)}%</Metric>
        )}
        {stats.damage > 0 && (
          <Metric label="defenders.stat.attack">{stats.damage.toFixed(1)}</Metric>
        )}
        {stats.cooldownMs > 0 && (
          <Metric label="defenders.stat.interval">{(stats.cooldownMs / 1000).toFixed(2)}s</Metric>
        )}
      </dl>
    </div>
  );
});

function Metric({
  label,
  children,
}: {
  label: MessageKey;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-1">
      <dt className="opacity-70">
        <T k={label} />
      </dt>
      <dd className="font-semibold text-slate-600">{children}</dd>
    </div>
  );
}

function EmptySlot({
  scoutWave,
  threats,
  rangeBonus,
  frosting,
  availableCharacters,
  fieldTowers,
  previewCharacterId,
  onPreviewCharacter,
  onPlace,
  onClose,
}: {
  scoutWave?: number;
  threats: EnemyKind[];
  rangeBonus: number;
  frosting: number;
  availableCharacters: TowerCharacter[];
  fieldTowers: readonly { characterId: string }[];
  previewCharacterId: string | null;
  onPreviewCharacter: (characterId: string | null) => void;
  onPlace: (characterId: string) => void;
  onClose: () => void;
}) {
  const preview = availableCharacters.find((candidate) => candidate.id === previewCharacterId);
  const { language, t } = useLanguage();
  // 跟模擬層扣款走同一個函式：同一隻場上越多座，下一座越貴。
  const choices = threats.map((kind) => ({
    kind,
    pets: availableCharacters.filter((pet) => counters(pet, getEnemy(kind))),
  })).filter((choice) => choice.pets.length > 0);
  const previewCost = preview ? getPlacementCost(fieldTowers, preview) : 0;

  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="td-preview-heading text-sm font-semibold text-slate-800">
          <span aria-hidden={!!preview}><T k="defenders.tower.pick" /></span>
          {availableCharacters.map(pet => (
            <span key={pet.id} aria-hidden={pet !== preview} className="flex flex-wrap items-center gap-1">
              <CharacterName character={pet} />
              {scoutWave && <small className="text-teal-800"><T k="defenders.hud.wave" params={{ n: scoutWave }} /></small>}
              {choices.filter(({ pets }) => pets.includes(pet)).map(({ kind }) => (
                <span key={kind} className="flex items-center text-xs text-teal-800">
                  ×2 <img className="size-6 object-contain" src={getEnemy(kind).sprite} alt={t(enemyNameKey(kind))} />
                </span>
              ))}
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 shrink-0 rounded-[8px] px-3 text-sm font-medium text-slate-500 transition hover:bg-black/5"
        >
          <T k="defenders.tower.cancel" />
        </button>
      </div>

      <div
        className={`td-candidates ${TUTORIAL_HIGHLIGHT.pickCharacter}`}
      >
        {availableCharacters.map((candidate) => {
          const cost = getPlacementCost(fieldTowers, candidate);
          const affordable = frosting >= cost;
          const isPreviewing = candidate.id === previewCharacterId;

          return (
            <button
              key={candidate.id}
              type="button"
              // 買不起的也要能點開來看——不然玩家在存到錢之前根本不知道這隻
              // 是幹嘛的，也就無從決定要不要存。只有「放上去」才擋。
              aria-disabled={!affordable}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") onPreviewCharacter(candidate.id);
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) onPreviewCharacter(candidate.id);
              }}
              onClick={() => {
                if (!isPreviewing) {
                  onPreviewCharacter(candidate.id);
                  return;
                }
                if (affordable) onPlace(candidate.id);
                else playSfx("denied");
              }}
              aria-pressed={isPreviewing}
              title={characterName(candidate, language)}
              className="td-candidate"
            >
              <img
                src={candidate.sprite}
                alt={candidate.name}
                className="h-11 w-11 object-contain"
              />
              <span className="mt-0.5 text-[11px] font-medium leading-tight text-slate-700">
                <CharacterName character={candidate} />
              </span>
              <span className="text-[11px] font-bold">
                {t(`defenders.archetype.${ARCHETYPE_BY_ELEMENT[candidate.elements[0]]}`)}
              </span>
              <span
                className={`mt-1 flex items-center gap-0.5 text-[11px] font-semibold ${
                  affordable ? "text-amber-600" : "text-slate-400"
                }`}
              >
                <Candy size={12} strokeWidth={2} aria-hidden="true" />
                {cost}
              </span>
            </button>
          );
        })}
      </div>

      {/* 同一格疊放各夥伴的說明，依隊伍、語言和可用寬度自動取最高值。 */}
      <div className="td-placement">
        <div className="td-preview-note" aria-hidden={!!preview}>
          <strong><T k="defenders.field.hint" /></strong>
          {rangeBonus > 0 && <span className="ml-2 text-teal-800"><T k="defenders.stat.range" /> +{Math.round(rangeBonus * 100)}%</span>}
          {choices.length ? (
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {choices.map(({ kind, pets }) => (
                <span key={kind} className="inline-flex items-center gap-1 rounded-xl bg-orange-50 px-2 py-1">
                  <img className="size-7 object-contain" src={getEnemy(kind).sprite} alt={t(enemyNameKey(kind))} />
                  <span className="font-bold text-teal-800">×2</span>
                  {pets.map((pet) => <img key={pet.id} className="size-7 object-contain" src={pet.sprite}
                    alt={characterName(pet, language)} title={characterName(pet, language)} />)}
                </span>
              ))}
            </div>
          ) : <p className="mt-2"><T k="defenders.guide.build" /></p>}
        </div>
        {availableCharacters.map(pet => (
          <PetDetails key={pet.id} hidden={pet !== preview} rangeBonus={rangeBonus} pet={pet} level={1} />
        ))}
        {availableCharacters.some(pet => fieldTowers.some(tower => tower.characterId === pet.id)) && (
          <p className="td-surcharge mt-1.5 text-[11px] leading-snug text-amber-700"
            aria-hidden={!preview || previewCost <= getPlaceCost(preview)}>
            <T k="defenders.tower.duplicateHint" />
          </p>
        )}
        {preview && (
          <button
            type="button"
            onClick={() => onPlace(preview.id)}
            disabled={frosting < previewCost}
            className="td-purchase sticky bottom-0 mt-2 min-h-11 w-full rounded-[10px] text-sm leading-tight font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.99] disabled:opacity-45"
          >
            <span className="flex items-center justify-center gap-1">
              {frosting < previewCost ? (
                <T k="defenders.tower.short" />
              ) : (
                <T
                  k="defenders.tower.place"
                  params={{ name: characterName(preview, language) }}
                />
              )}
              <Candy size={14} strokeWidth={2} aria-hidden="true" />
              {frosting < previewCost
                ? previewCost - frosting
                : previewCost}
            </span>
          </button>
        )}
      </div>
    </>
  );
}

function UpgradeStats({ pet, level, rangeBonus, spec }: {
  pet: TowerCharacter;
  level: TowerLevel;
  rangeBonus: number;
  spec?: SpecPath;
}) {
  const next = getTowerStats(pet, level, spec);
  return (
    <span className="mt-1 block text-[11px] font-semibold text-teal-800">
      <T k="defenders.elite.up" /> · <T k="defenders.stat.range" /> {Math.round(next.range * (1 + rangeBonus))}
      {next.damage > 0 && <> · <T k="defenders.stat.attack" /> {next.damage.toFixed(1)}</>}
      {next.cooldownMs > 0 && <> · <T k="defenders.stat.interval" /> {(next.cooldownMs / 1000).toFixed(2)}s</>}
    </span>
  );
}

function OccupiedSlot({
  rangeBonus,
  tower,
  pet,
  frosting,
  onLearn,
  onUpgrade,
  onRedeploy,
  onSell,
  onSetTargeting,
  onClose,
}: {
  rangeBonus: number;
  tower: TowerSummary;
  pet: TowerCharacter;
  frosting: number;
  onLearn?: (track: keyof Mastery) => void;
  onUpgrade: (spec?: SpecPath) => void;
  onRedeploy?: () => void;
  onSell: () => void;
  onSetTargeting: (mode: TargetingMode) => void;
  onClose: () => void;
}) {
  const [selling, setSelling] = useState(false);
  const maxed = tower.level >= 4;
  const upgradeCost = maxed ? 0 : getUpgradeCost(pet, tower.level as 1 | 2 | 3);
  // 3 → 4 是分岔：不再是一顆「升級」，而是兩條路線二選一。
  const choosingSpec = tower.level === 3;
  const archetype = ARCHETYPE_BY_ELEMENT[pet.elements[0]];
  const { t } = useLanguage();

  return (
    <>
      <div className="flex items-center gap-3">
        <img
          src={pet.sprite}
          alt={pet.name}
          className="h-14 w-14 shrink-0 object-contain"
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <CharacterName character={pet} />
            <span className="text-xs font-medium text-slate-400">
              Lv.{tower.level}
            </span>
          </p>
          <div className="mt-1">
            <CharacterTags pet={pet} />
          </div>
        </div>
        {onRedeploy && (
          <button type="button" className="td-secondary td-move-start px-2 text-xs disabled:opacity-50"
            title={t("defenders.move.help")} disabled={frosting < redeployCost(false)} onClick={onRedeploy}>
            <T k="defenders.move.title" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[8px] px-2 text-slate-500 transition hover:bg-black/5"
          aria-label={t("defenders.popup.close")}
        >
          <X size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <PetDetails rangeBonus={rangeBonus} pet={pet} level={tower.level} spec={tower.spec} mastery={tower.mastery} />

      {tower.spec && onLearn && (
        <section className="mt-3">
          <h4 className="text-xs font-bold text-teal-900"><T k="defenders.skill.name" /></h4>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {TRACKS.map((track) => {
              const rank = tower.mastery?.[track] ?? 0;
              const cost = MASTERY_COST[rank];
              const ability = track === "reach" ? track : perk(archetype, tower.spec!);
              return (
                <button type="button" key={track}
                  className="flex min-h-11 flex-col justify-between gap-1 rounded-xl border border-teal-800/25 bg-teal-50 p-2 text-left text-xs font-semibold text-teal-950 enabled:hover:bg-teal-100 disabled:opacity-65"
                  disabled={cost === undefined || frosting < cost}
                  onClick={() => onLearn(track)}>
                  <span><T k={`defenders.skill.${ability}`} /></span>
                  <span className="flex w-full items-center justify-between">
                    {rank}/{MAX_RANK}
                    {cost === undefined ? <T k="defenders.skill.cap" /> : (
                      <span className="inline-flex items-center gap-1 text-amber-800">
                        <Candy size={14} /> {cost}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      {tower.level < 3 && (
        <UpgradeStats pet={pet} level={tower.level === 1 ? 2 : 3} rangeBonus={rangeBonus} />
      )}

      {usesTargeting(archetype) && (
        <div className="td-targets" role="group" aria-label={t("defenders.tower.priority")}>
          {targetingModesFor(archetype).map(mode => (
            <button
              key={mode}
              type="button"
              className="min-h-11"
              aria-pressed={tower.targeting === mode}
              aria-label={t("defenders.tower.targeting", { mode: t(`defenders.targeting.${mode}`) })}
              onClick={() => {
                if (tower.targeting === mode) return;
                playSfx("select");
                onSetTargeting(mode);
              }}
            >
              <T k={`defenders.targeting.${mode}`} />
            </button>
          ))}
        </div>
      )}

      {choosingSpec && (
        <div className="mt-2">
          <p className="mb-1 text-[11px] font-semibold text-slate-500">
            <T k="defenders.tower.choosePath" />
          </p>
          <div className="flex gap-2">
            {SPEC_PATHS.map((path) => {
              return (
                <button
                  key={path}
                  type="button"
                  onClick={() => onUpgrade(path)}
                  disabled={frosting < upgradeCost}
                  className="flex min-h-11 flex-1 flex-col items-start rounded-[10px] border border-teal-800/30 bg-[#fff7e3] px-3 py-2 text-left shadow-sm transition hover:bg-teal-50 disabled:opacity-45"
                >
                  <span className="flex items-center gap-1 text-sm font-semibold text-teal-800">
                    <T k={specNameKey(archetype, path)} />
                    <Candy size={12} strokeWidth={2} aria-hidden="true" />
                    {upgradeCost}
                  </span>
                  <span className="text-[11px] leading-snug text-slate-500">
                    <T k={specDescKey(archetype, path)} />
                    <UpgradeStats pet={pet} level={4} spec={path} rangeBonus={rangeBonus} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selling ? (
        <div className="td-actions">
          <strong className="text-xs"><T k="defenders.field.sell" /></strong>
          <button type="button" onClick={() => setSelling(false)}><T k="defenders.tower.cancel" /></button>
          <button type="button" className="td-confirm" onClick={onSell}>
            <T k="defenders.field.confirm" /> +{getSellRefund(tower.paid)}
          </button>
        </div>
      ) : (
      <div className="td-actions">
        <button
          type="button"
          onClick={() => onUpgrade()}
          disabled={maxed || choosingSpec || frosting < upgradeCost}
          className={`td-purchase min-h-11 flex-1 rounded-[10px] px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.98] disabled:opacity-45 ${
            choosingSpec || (maxed && onLearn) ? "hidden" : ""
          }`}
        >
          {maxed ? (
            <T k="defenders.tower.maxed" />
          ) : (
            <span className="flex items-center justify-center gap-1">
              <T k="defenders.tower.upgrade" />
              <Candy size={14} strokeWidth={2} aria-hidden="true" />
              {upgradeCost}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSelling(true)}
          className="min-h-11 rounded-[10px] border border-[#d4b27d] bg-[#fff8e5] px-3 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50"
        >
          <T
            k="defenders.tower.sell"
            params={{ n: getSellRefund(tower.paid) }}
          />
        </button>
      </div>
      )}
    </>
  );
}
