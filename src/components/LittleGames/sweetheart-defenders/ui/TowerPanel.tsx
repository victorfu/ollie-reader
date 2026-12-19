import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { getTowerStats, getTrait } from "../engine/combat";
import { CharacterTags } from "./CharacterTags";
import {
  getPlaceCost,
  getPlacementCost,
  getSellRefund,
  getUpgradeCost,
} from "../engine/economy";
import {
  nextTargetingMode,
  usesTargeting,
  type TargetingMode,
} from "../engine/targeting";
import { Candy, Crosshair, X } from "lucide-react";
import { playSfx } from "../audio";
import { SPEC_PATHS, type SpecPath } from "../data/specialisations";
import type { LiveTower, TowerCharacter, TowerLevel } from "../types";
import type { MessageKey } from "../../../../i18n/translate";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import { CharacterName } from "./CharacterName";
import { characterName, specDescKey, specNameKey } from "./names";
import { TUTORIAL_HIGHLIGHT } from "./tutorial";

/** TowerPanel 只需要知道塔的等級，不需要冷卻、傷害那些每幀都在動的欄位。 */
type TowerSummary = Pick<
  LiveTower,
  "slotId" | "characterId" | "level" | "spec" | "paid" | "targeting"
>;

type Props = {
  tower: TowerSummary | undefined;
  pet: TowerCharacter | undefined;
  frosting: number;
  availableCharacters: TowerCharacter[];
  /** 場上所有的塔；同一個角色越放越貴，價錢要照這份名單算。 */
  fieldTowers: readonly { characterId: string }[];
  previewCharacterId: string | null;
  onPreviewCharacter: (characterId: string | null) => void;
  onPlace: (characterId: string) => void;
  onUpgrade: (spec?: SpecPath) => void;
  onSell: () => void;
  onSetTargeting: (mode: TargetingMode) => void;
  onClose: () => void;
};

/**
 * 點塔位後開的面板。
 *
 * 桌機放右側直欄、手機放底部——底部滿版在桌機會蓋住地圖下緣的塔位，那正是
 * 打到後面最需要看清楚的地方。
 */
export function TowerPanel({
  tower,
  pet,
  frosting,
  availableCharacters,
  fieldTowers,
  previewCharacterId,
  onPreviewCharacter,
  onPlace,
  onUpgrade,
  onSell,
  onSetTargeting,
  onClose,
}: Props) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center p-2 landscape:inset-x-auto landscape:bottom-0 landscape:right-0 landscape:top-0 landscape:items-start">
      <div className="pointer-events-auto max-h-[52vh] w-full max-w-3xl overflow-y-auto rounded-[16px] border border-black/5 bg-white/92 p-3 shadow-[0_-8px_40px_rgba(150,110,130,0.22)] backdrop-blur-xl landscape:max-h-full landscape:w-80 lg:shadow-[0_8px_40px_rgba(150,110,130,0.22)]">
        {tower && pet ? (
          <OccupiedSlot
            tower={tower}
            pet={pet}
            frosting={frosting}
            onUpgrade={onUpgrade}
            onSell={onSell}
            onSetTargeting={onSetTargeting}
            onClose={onClose}
          />
        ) : (
          <EmptySlot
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

function PetDetails({
  pet,
  level,
  spec = null,
}: {
  pet: TowerCharacter;
  level: TowerLevel;
  spec?: SpecPath | null;
}) {
  const element = pet.elements[0];
  const archetype = ARCHETYPE_BY_ELEMENT[element];
  const trait = getTrait(pet);
  const stats = getTowerStats(pet, level, spec);

  return (
    <div className="mt-2 space-y-1.5 rounded-[10px] bg-slate-50/80 p-2">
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
        <Metric label="defenders.stat.range">{Math.round(stats.range)}</Metric>
        {stats.damage > 0 && (
          <Metric label="defenders.stat.attack">{stats.damage.toFixed(1)}</Metric>
        )}
        {stats.cooldownMs > 0 && (
          <Metric label="defenders.stat.interval">{(stats.cooldownMs / 1000).toFixed(2)}s</Metric>
        )}
      </dl>
    </div>
  );
}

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
  frosting,
  availableCharacters,
  fieldTowers,
  previewCharacterId,
  onPreviewCharacter,
  onPlace,
  onClose,
}: {
  frosting: number;
  availableCharacters: TowerCharacter[];
  fieldTowers: readonly { characterId: string }[];
  previewCharacterId: string | null;
  onPreviewCharacter: (characterId: string | null) => void;
  onPlace: (characterId: string) => void;
  onClose: () => void;
}) {
  const preview = availableCharacters.find((candidate) => candidate.id === previewCharacterId);
  const { language } = useLanguage();
  // 跟模擬層扣款走同一個函式：同一隻場上越多座，下一座越貴。
  const previewCost = preview ? getPlacementCost(fieldTowers, preview) : 0;

  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-800">
          {preview ? (
            <CharacterName character={preview} />
          ) : (
            <T k="defenders.tower.pick" />
          )}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 shrink-0 rounded-[8px] px-3 text-sm font-medium text-slate-500 transition hover:bg-black/5"
        >
          <T k="defenders.tower.cancel" />
        </button>
      </div>

      <div
        className={`flex flex-wrap gap-2 rounded-[12px] lg:justify-start ${TUTORIAL_HIGHLIGHT.pickCharacter}`}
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
              onPointerEnter={() => onPreviewCharacter(candidate.id)}
              onFocus={() => onPreviewCharacter(candidate.id)}
              onClick={() => {
                if (!isPreviewing) {
                  onPreviewCharacter(candidate.id);
                  return;
                }
                if (affordable) onPlace(candidate.id);
                else playSfx("denied");
              }}
              className={`flex w-[88px] shrink-0 flex-col items-center rounded-[12px] border p-1.5 text-center transition [overflow-wrap:anywhere] ${
                isPreviewing
                  ? "border-[#ff6f9f] bg-rose-50 shadow-sm"
                  : "border-black/5 bg-white hover:bg-slate-50"
              } ${affordable ? "" : "opacity-55"}`}
            >
              <img
                src={candidate.sprite}
                alt={candidate.name}
                className="h-11 w-11 object-contain"
              />
              <span className="mt-0.5 text-[11px] font-medium leading-tight text-slate-700">
                <CharacterName character={candidate} />
              </span>
              <div className="mt-1">
                <CharacterTags pet={candidate} />
              </div>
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

      {preview && (
        <>
          <PetDetails pet={preview} level={1} />
          {previewCost > getPlaceCost(preview) && (
            <p className="mt-1.5 text-[11px] leading-snug text-amber-700">
              <T k="defenders.tower.duplicateHint" />
            </p>
          )}
          <button
            type="button"
            onClick={() => onPlace(preview.id)}
            disabled={frosting < previewCost}
            className="sticky bottom-0 mt-2 min-h-11 w-full rounded-[10px] bg-[#ff6f9f] text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.99] disabled:opacity-45"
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
        </>
      )}
    </>
  );
}

function OccupiedSlot({
  tower,
  pet,
  frosting,
  onUpgrade,
  onSell,
  onSetTargeting,
  onClose,
}: {
  tower: TowerSummary;
  pet: TowerCharacter;
  frosting: number;
  onUpgrade: (spec?: SpecPath) => void;
  onSell: () => void;
  onSetTargeting: (mode: TargetingMode) => void;
  onClose: () => void;
}) {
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
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[8px] px-2 text-slate-500 transition hover:bg-black/5"
          aria-label={t("defenders.popup.close")}
        >
          <X size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <PetDetails pet={pet} level={tower.level} spec={tower.spec} />

      {/* 先打誰：按一下換下一個模式。應援與藤蔓沒有單一目標可選，不顯示。 */}
      {usesTargeting(archetype) && (
        <button
          type="button"
          data-testid="targeting-mode"
          onClick={() => {
            playSfx("select");
            onSetTargeting(nextTargetingMode(tower.targeting, archetype));
          }}
          aria-label={t("defenders.tower.targetingLabel", {
            mode: t(`defenders.targeting.${tower.targeting}`),
          })}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[10px] border border-black/5 bg-white px-3 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50"
        >
          <Crosshair size={15} strokeWidth={2} aria-hidden="true" />
          <T
            k="defenders.tower.targeting"
            params={{ mode: t(`defenders.targeting.${tower.targeting}`) }}
          />
        </button>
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
                  className="flex min-h-11 flex-1 flex-col items-start rounded-[10px] border border-[#ff6f9f]/40 bg-white px-3 py-2 text-left shadow-sm transition hover:bg-rose-50 disabled:opacity-45"
                >
                  <span className="flex items-center gap-1 text-sm font-semibold text-[#d94f7d]">
                    <T k={specNameKey(archetype, path)} />
                    <Candy size={12} strokeWidth={2} aria-hidden="true" />
                    {upgradeCost}
                  </span>
                  <span className="text-[11px] leading-snug text-slate-500">
                    <T k={specDescKey(archetype, path)} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onUpgrade()}
          disabled={maxed || choosingSpec || frosting < upgradeCost}
          className={`min-h-11 flex-1 rounded-[10px] bg-[#ff6f9f] px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.98] disabled:opacity-45 ${TUTORIAL_HIGHLIGHT.upgrade} ${
            choosingSpec ? "hidden" : ""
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
          onClick={onSell}
          className="min-h-11 rounded-[10px] border border-black/5 bg-white px-3 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50"
        >
          <T
            k="defenders.tower.sell"
            params={{ n: getSellRefund(tower.paid) }}
          />
        </button>
      </div>
    </>
  );
}
