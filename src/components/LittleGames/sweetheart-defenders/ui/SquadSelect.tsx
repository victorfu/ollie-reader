import "./campaign.css";
import { BattleIcon } from "./BattleIcon";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { ENEMIES } from "../data/enemies";
import { counters } from "./matchup";
import { useState } from "react";
import { useAutoSquad } from "../useAutoSquad";
import { SHOP_CHALLENGE } from "../data/shopChallenge";
import {
  ArrowLeft,
  Search,
  Check,
  ChevronDown,
  Crosshair,
  Eraser,
  Heart,
  Info,
  Sparkles,
  Swords,
} from "lucide-react";
import { playSfx } from "../audio";
import { MAX_SQUAD_SIZE } from "../constants";
import { getTowerStats } from "../engine/combat";
import { getPlaceCost } from "../engine/economy";
import { recommendSquad, validateSquad } from "../squad";
import type { LevelSpec, TowerCharacter } from "../types";
import { CharacterDetail, PowerMeter, RangePips } from "./CharacterDetail";
import { CharacterTags } from "./CharacterTags";
import { Popup } from "./Popup";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import type { ReactNode } from "react";
import { CharacterName } from "./CharacterName";
import { characterName, enemyNameKey, levelStrategyKey } from "./names";
import { FOCUS_RING_SCOPE } from "./a11y";

type Props = {
  level?: LevelSpec;
  autoMode?: boolean;
  onAutoModeChange?: (enabled: boolean) => void;
  /** 關卡名。通常是一個 <T>，英文介面才會帶中文提示。 */
  levelName: ReactNode;
  /** 已擁有的角色（預設班底 ∪ 扭蛋收藏），照 CHARACTERS 順序 */
  availableCharacters: TowerCharacter[];
  /** 上次帶的隊伍（已 sanitize），空陣列表示第一次玩 */
  initialSquadIds: string[];
  onChallenge?: (ids: string[]) => void;
  onStart: (squadIds: string[]) => void;
  onBack: () => void;
};

/**
 * 進關前的選隊畫面：從收藏裡挑最多 MAX_SQUAD_SIZE 種角色帶進這一場。
 *
 * 收藏全上陣的話，佈塔面板會長到要一直捲，「賽前搭配」也就不存在了；
 * 隊伍上限逼玩家在八種打法之間做取捨，這正是塔防好玩的那一半。
 */
export function SquadSelect({
  level,
  autoMode = false,
  onAutoModeChange,
  levelName,
  availableCharacters,
  initialSquadIds,
  onStart,
  onChallenge,
  onBack,
}: Props) {
  // 第一次玩（沒有存過隊伍）直接給一隊打法齊全的推薦，按「出發」就能玩。
  const [manual, setManual] = useState<string[]>(() =>
    initialSquadIds.length > 0 ? initialSquadIds : recommendSquad(availableCharacters, []),
  );
  const [elite, setElite] = useState(false);
  const target = elite && onChallenge ? SHOP_CHALLENGE : level;
  const plan = useAutoSquad(autoMode ? target : undefined, availableCharacters);
  const squadIds = autoMode ? plan.ids : manual;
  const setSquadIds = (ids: string[]) => {
    if (autoMode) onAutoModeChange?.(false);
    setManual(ids);
  };
  const [detailId, setDetailId] = useState<string | null>(null);
  const { t, language } = useLanguage();

  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const roles = [...new Set(availableCharacters.map((pet) => ARCHETYPE_BY_ELEMENT[pet.elements[0]]))];
  const filtered = availableCharacters.filter((pet) => {
    const archetype = ARCHETYPE_BY_ELEMENT[pet.elements[0]];
    const words = [pet.name, pet.nameZh, t(`defenders.archetype.${archetype}`)];
    return (
      (!role || role === archetype) && words.join(" ").toLowerCase().includes(search.trim().toLowerCase())
    );
  });
  const threats = [...new Set(target?.waves.flatMap((wave) => wave.groups.map((g) => g.kind)))];
  const isFull = squadIds.length >= MAX_SQUAD_SIZE;
  // 全員應援打不掉任何怪：擋住出發並說明原因（規則在 squad.ts）。
  const validation = validateSquad(squadIds);
  const detail = availableCharacters.find((character) => character.id === detailId);

  const toggle = (id: string) => {
    if (squadIds.includes(id)) {
      playSfx("select");
      setSquadIds(squadIds.filter((memberId) => memberId !== id));
      return;
    }
    if (isFull) {
      playSfx("denied");
      return;
    }
    playSfx("select");
    setSquadIds([...squadIds, id]);
  };

  const autoFill = () => {
    playSfx("select");
    setSquadIds(recommendSquad(availableCharacters, squadIds));
  };

  const clear = () => {
    playSfx("sell");
    setSquadIds([]);
  };

  return (
    <div className={`td-menu td-workshop ${FOCUS_RING_SCOPE}`}>
      <header className="td-menu-bar">
        <button type="button" onClick={onBack} className="td-brass" aria-label={t("defenders.squad.back")}>
          <ArrowLeft size={18} />
          <span>
            <T k="defenders.squad.back" />
          </span>
        </button>
        <h1>
          <BattleIcon icon="horn" />
          <T k="defenders.squad.heading" />
        </h1>
        <strong className="td-destination">{levelName}</strong>
        {level && onAutoModeChange && (
          <button
            type="button"
            role="switch"
            aria-checked={autoMode}
            className="td-auto-switch"
            onClick={() => {
              playSfx("select");
              if (autoMode) setElite(false);
              onAutoModeChange(!autoMode);
            }}
          >
            <T k="defenders.auto.mode" />
            <i aria-hidden="true" />
          </button>
        )}
      </header>

      <main className="td-formation">
        <section className="td-roster">
          <div className="td-filters">
            <label>
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("defenders.menu.search")}
                aria-label={t("defenders.menu.search")}
              />
            </label>
            <div className="relative flex shrink-0 items-center">
              <select
                aria-label={t("defenders.menu.all")}
                value={role}
                onChange={(event) => setRole(event.target.value)}
              >
                <option value="">{t("defenders.menu.all")}</option>
                {roles.map((key) => (
                  <option key={key} value={key}>
                    {t(`defenders.archetype.${key}`)}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="pointer-events-none absolute right-3 text-[#fff0ce]"
              />
            </div>
          </div>
          {/* 圖例：每個圖示後面接自己的標籤，不把一句話拆成好幾段來翻譯。 */}
          <p className="td-legend">
            <span className="flex items-center gap-1">
              <Swords size={12} strokeWidth={2} aria-hidden="true" className="text-[#ff6f9f]" />
              <T k="defenders.squad.legend.power" />
            </span>
            <span className="flex items-center gap-1">
              <Crosshair size={12} strokeWidth={2} aria-hidden="true" className="text-sky-500" />
              <T k="defenders.squad.legend.range" />
            </span>
            <span>
              <T k="defenders.squad.legend.more" />
            </span>
            <span className="flex items-center gap-1">
              <Info size={12} strokeWidth={2} aria-hidden="true" />
              <T k="defenders.squad.legend.details" />
            </span>
          </p>

          <div className="td-cards" data-size={availableCharacters.length}>
            {!filtered.length && (
              <p role="status">
                <T k="defenders.menu.empty" />
              </p>
            )}
            {filtered.map((character) => {
              const picked = squadIds.includes(character.id);
              const stats = getTowerStats(character, 1);

              // 卡片本身是「選進隊伍」，ⓘ 是「看細節」——兩顆按鈕不能互相巢狀，
              // 所以外面包一層 div 而不是把 ⓘ 塞進卡片按鈕裡。
              return (
                <div key={character.id} className="relative">
                  <button
                    type="button"
                    onClick={() => toggle(character.id)}
                    aria-pressed={picked}
                    className="td-pick"
                    aria-disabled={!picked && isFull}
                  >
                    {picked && (
                      <span aria-hidden="true" className="td-chosen">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                    <img src={character.sprite} alt={character.name} className="td-portrait" />
                    <span className="td-pet-name">
                      <CharacterName character={character} />
                    </span>
                    <div className="mt-1">
                      <CharacterTags pet={character} />
                    </div>
                    <span className="td-price">
                      <BattleIcon icon="candy" />
                      {getPlaceCost(character)}
                    </span>
                    {/* 應援不攻擊：那一排放「加速夥伴」而不是空劍或留白——
                      每張卡的列數一樣，高度才會一致。 */}
                    <span className="mt-1 flex h-[13px] items-center">
                      {stats.damage > 0 ? (
                        <PowerMeter damage={stats.damage} />
                      ) : (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-[#ff6f9f]">
                          <Heart size={13} strokeWidth={2.25} fill="currentColor" aria-hidden="true" />
                          {/* 這一排固定 13px 高，放不下雙行提示，只換語言。 */}
                          {t("defenders.squad.cheer")}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 flex h-[13px] items-center">
                      <RangePips range={stats.range} />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playSfx("select");
                      setDetailId(character.id);
                    }}
                    aria-haspopup="dialog"
                    aria-label={t("defenders.squad.detailsLabel", {
                      name: characterName(character, language),
                    })}
                    className="td-detail"
                  >
                    <Info size={15} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
        {detail && (
          <Popup
            titleKey="defenders.squad.detailsTitle"
            panelClassName="max-w-lg"
            onClose={() => setDetailId(null)}
            // 看完就能直接決定要不要帶，不用關掉面板再回去清單裡找同一張卡。
            footer={
              <div className="td-sheet-footer shrink-0 p-3">
                <button
                  type="button"
                  disabled={isFull && !squadIds.includes(detail.id)}
                  onClick={() => {
                    toggle(detail.id);
                    setDetailId(null);
                  }}
                  className={`flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[10px] px-4 text-sm font-semibold shadow-sm transition disabled:opacity-45 ${
                    squadIds.includes(detail.id)
                      ? "td-secondary"
                      : "td-primary"
                  }`}
                >
                  <T
                    k={
                      squadIds.includes(detail.id)
                        ? "defenders.squad.remove"
                        : isFull
                          ? "defenders.squad.teamFull"
                          : "defenders.squad.add"
                    }
                  />
                </button>
              </div>
            }
          >
            <CharacterDetail character={detail} />
          </Popup>
        )}

        <aside className="td-party">
          <div className="td-party-head">
            <strong>
              <T k="defenders.menu.lineup" />
            </strong>
            <b>
              {squadIds.length} / {MAX_SQUAD_SIZE}
            </b>
          </div>
          <div className="td-lineup">
            {Array.from({ length: MAX_SQUAD_SIZE }, (_, index) => {
              const member = availableCharacters.find((character) => character.id === squadIds[index]);

              return member ? (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => toggle(member.id)}
                  aria-label={t("defenders.squad.removeLabel", {
                    name: characterName(member, language),
                  })}
                  className="td-member"
                >
                  {autoMode && <b aria-hidden="true">{index + 1}</b>}
                  <img src={member.sprite} alt="" className="size-11 object-contain" />
                </button>
              ) : (
                <span key={`empty-${index}`} aria-hidden="true" className="td-vacant" />
              );
            })}
          </div>

          <p className="mt-2 text-center text-xs text-slate-500">
            {autoMode ? (
              <span role="status">
                {plan.busy ? (
                  <T k="defenders.auto.testing" params={{ done: plan.done, total: plan.total }} />
                ) : plan.result?.cleared ? (
                  <T k="defenders.auto.clear" params={{ cakes: plan.result.cakes }} />
                ) : (
                  <T k={plan.result ? "defenders.auto.best" : "defenders.auto.fallback"} />
                )}
              </span>
            ) : isFull ? (
              <T k="defenders.squad.full" />
            ) : (
              <T k="defenders.squad.slotsLeft" params={{ n: MAX_SQUAD_SIZE - squadIds.length }} />
            )}
          </p>
          {!validation.ok && validation.reason === "noAttacker" && (
            <p role="alert" className="mt-1 text-center text-xs font-semibold text-rose-600">
              <T k={validation.messageKey} />
            </p>
          )}
          {threats.length > 0 && (
            <div className="td-scoutees">
              <h4>
                <T k="defenders.menu.enemies" />
              </h4>
              <div className="td-enemy-line">
                {threats.map((kind) => {
                  const enemy = ENEMIES[kind];
                  const strong = availableCharacters.filter(
                    (pet) => squadIds.includes(pet.id) && counters(pet, enemy),
                  );
                  const label =
                    t(enemyNameKey(kind)) +
                    (strong.length
                      ? " · ×2 " + strong.map((pet) => characterName(pet, language)).join(", ")
                      : "");
                  return (
                    <span key={kind} title={label}>
                      <img src={enemy.sprite} alt={label} />
                      {strong.length > 0 && <b>×2</b>}
                    </span>
                  );
                })}
              </div>
              <p>
                <T k="defenders.menu.matchup" />
              </p>
              <p className="mt-2 font-semibold">
                {target && <T k={target.elite ? "defenders.elite.info" : levelStrategyKey(target.id)} />}
              </p>
            </div>
          )}
          {onChallenge && (autoMode || elite) ? (
            <div className="td-auto-target">
              <button type="button" aria-pressed={!elite} onClick={() => setElite(false)}>
                <T k="defenders.auto.story" />
              </button>
              <button type="button" aria-pressed={elite} onClick={() => setElite(true)}>
                <img
                  src="/sweetheart/captain.webp"
                  className="mx-auto size-6 object-contain"
                  alt={t("defenders.hero.title")}
                />
                <T k="defenders.auto.practice" />
              </button>
            </div>
          ) : (
            onChallenge && (
              <button
                type="button"
                disabled={!validation.ok}
                onClick={() => onChallenge(squadIds)}
                className="td-challenge"
              >
                <img src="/sweetheart/captain.webp" alt="" className="size-12 object-contain" />
                <span>
                  <strong className="block text-sm">
                    <T k="defenders.elite.start" />
                  </strong>
                  <span className="text-xs">
                    <T k="defenders.elite.info" />
                  </span>
                </span>
                <Swords size={18} aria-hidden="true" />
              </button>
            )
          )}
          <div className="td-party-actions">
            <button
              type="button"
              onClick={autoMode ? () => setSquadIds([...squadIds]) : autoFill}
              disabled={autoMode ? plan.busy : isFull}
              className="td-brass"
            >
              <Sparkles size={15} strokeWidth={2} aria-hidden="true" />
              <T k={autoMode ? "defenders.auto.adjust" : "defenders.squad.recommend"} />
            </button>
            <button type="button" onClick={clear} disabled={squadIds.length === 0} className="td-brass">
              <Eraser size={15} strokeWidth={2} aria-hidden="true" />
              <T k="defenders.squad.clear" />
            </button>
            <button
              type="button"
              onClick={() => (elite && onChallenge ? onChallenge(squadIds) : onStart(squadIds))}
              disabled={!validation.ok || plan.busy}
              className="td-embark"
            >
              <BattleIcon icon="horn" />
              {elite ? (
                <T k="defenders.auto.eliteGo" />
              ) : (
                <T k="defenders.squad.go" params={{ count: squadIds.length, max: MAX_SQUAD_SIZE }} />
              )}
            </button>
          </div>
        </aside>
      </main>
    </div>
  );
}
