import { useState } from "react";
import {
  ArrowLeft,
  Candy,
  Check,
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
import type { TowerCharacter } from "../types";
import { CharacterDetail, PowerMeter, RangePips } from "./CharacterDetail";
import { CharacterTags } from "./CharacterTags";
import { Popup } from "./Popup";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import type { ReactNode } from "react";
import { CharacterName } from "./CharacterName";
import { characterName } from "./names";
import { FOCUS_RING_SCOPE } from "./a11y";

type Props = {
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
  levelName,
  availableCharacters,
  initialSquadIds,
  onStart,
  onChallenge,
  onBack,
}: Props) {
  // 第一次玩（沒有存過隊伍）直接給一隊打法齊全的推薦，按「出發」就能玩。
  const [squadIds, setSquadIds] = useState<string[]>(() =>
    initialSquadIds.length > 0
      ? initialSquadIds
      : recommendSquad(availableCharacters, []),
  );
  const [detailId, setDetailId] = useState<string | null>(null);
  const { t, language } = useLanguage();

  const isFull = squadIds.length >= MAX_SQUAD_SIZE;
  // 全員應援打不掉任何怪：擋住出發並說明原因（規則在 squad.ts）。
  const validation = validateSquad(squadIds);
  const detail = availableCharacters.find(
    (character) => character.id === detailId,
  );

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
    <div
      className={`relative flex h-screen w-full flex-col overflow-y-auto px-4 pt-8 sm:px-6 ${FOCUS_RING_SCOPE}`}
      style={{
        background:
          "radial-gradient(circle at 18% 18%, rgba(255,200,224,0.5), transparent 42%), radial-gradient(circle at 82% 12%, rgba(198,222,255,0.45), transparent 38%), #fff7fb",
      }}
    >
      <button
        type="button"
        onClick={onBack}
        className="absolute left-4 top-4 z-20 flex min-h-11 items-center gap-1.5 rounded-full bg-white/90 px-4 py-2 text-sm font-semibold text-slate-900 shadow-lg backdrop-blur transition hover:-translate-y-0.5 hover:shadow-xl sm:left-6 sm:top-6"
      >
        <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
        <T k="defenders.squad.back" />
      </button>

      <header className="mt-10 flex flex-col items-center sm:mt-2">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
          <T k="defenders.squad.heading" />
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {levelName}
        </p>
        {onChallenge && (
          <button
            type="button"
            disabled={!validation.ok}
            onClick={() => onChallenge(squadIds)}
            className="mt-3 flex min-h-11 items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-left text-amber-950 shadow-sm transition hover:bg-amber-100 disabled:opacity-50"
          >
            <img src="/sweetheart/captain.webp" alt="" className="size-12 object-contain" />
            <span>
              <strong className="block text-sm"><T k="defenders.elite.start" /></strong>
              <span className="text-xs"><T k="defenders.elite.info" /></span>
            </span>
            <Swords size={18} aria-hidden="true" />
          </button>
        )}
      </header>

      {/* 五個隊伍欄位。點已上場的角色可以直接請下場。 */}
      <div className="mt-5 flex items-center justify-center gap-2">
        {Array.from({ length: MAX_SQUAD_SIZE }, (_, index) => {
          const member = availableCharacters.find(
            (character) => character.id === squadIds[index],
          );

          return member ? (
            <button
              key={member.id}
              type="button"
              onClick={() => toggle(member.id)}
              aria-label={t("defenders.squad.removeLabel", {
                name: characterName(member, language),
              })}
              className="flex size-14 items-center justify-center rounded-full border-2 border-[#ff6f9f] bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <img
                src={member.sprite}
                alt=""
                className="size-11 object-contain"
              />
            </button>
          ) : (
            <span
              key={`empty-${index}`}
              aria-hidden="true"
              className="size-14 rounded-full border-2 border-dashed border-slate-300 bg-white/40"
            />
          );
        })}
      </div>

      <p className="mt-2 text-center text-xs text-slate-500">
        {isFull ? (
          <T k="defenders.squad.full" />
        ) : (
          <T
            k="defenders.squad.slotsLeft"
            params={{ n: MAX_SQUAD_SIZE - squadIds.length }}
          />
        )}
      </p>
      {!validation.ok && validation.reason === "noAttacker" && (
        <p
          role="alert"
          className="mt-1 text-center text-xs font-semibold text-rose-600"
        >
          <T k={validation.messageKey} />
        </p>
      )}
      {/* 圖例：每個圖示後面接自己的標籤，不把一句話拆成好幾段來翻譯。 */}
      <p className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center text-[11px] text-slate-400">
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

      <div className="mx-auto mt-5 grid w-full max-w-4xl grid-cols-3 gap-2 pb-28 sm:grid-cols-5 lg:grid-cols-6">
        {availableCharacters.map((character) => {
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
                className={`flex w-full flex-col items-center rounded-[12px] border p-1.5 shadow-sm transition ${
                  picked
                    ? "border-[#ff6f9f] bg-rose-50 ring-2 ring-[#ff6f9f]/25"
                    : "border-black/5 bg-white/80 hover:-translate-y-0.5 hover:shadow-md"
                } ${!picked && isFull ? "opacity-55" : ""}`}
              >
                {picked && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-[#ff6f9f] text-white"
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
                <img
                  src={character.sprite}
                  alt={character.name}
                  className="h-12 w-12 object-contain"
                />
                <span className="mt-0.5 text-center text-[11px] font-medium leading-tight text-slate-700 [overflow-wrap:anywhere]">
                  <CharacterName character={character} />
                </span>
                <div className="mt-1">
                  <CharacterTags pet={character} />
                </div>
                <span className="mt-1 flex items-center gap-0.5 text-[11px] font-semibold text-amber-600">
                  <Candy size={12} strokeWidth={2} aria-hidden="true" />
                  {getPlaceCost(character)}
                </span>
                {/* 應援不攻擊：那一排放「加速夥伴」而不是空劍或留白——
                    每張卡的列數一樣，高度才會一致。 */}
                <span className="mt-1 flex h-[13px] items-center">
                  {stats.damage > 0 ? (
                    <PowerMeter damage={stats.damage} />
                  ) : (
                    <span className="flex items-center gap-1 text-[10px] font-semibold text-[#ff6f9f]">
                      <Heart
                        size={13}
                        strokeWidth={2.25}
                        fill="currentColor"
                        aria-hidden="true"
                      />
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
                className="absolute left-0.5 top-0.5 flex size-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-black/5 hover:text-slate-600 pointer-coarse:-left-1 pointer-coarse:-top-1 pointer-coarse:size-11"
              >
                <Info size={15} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      {detail && (
        <Popup
          titleKey="defenders.squad.detailsTitle"
          panelClassName="max-w-lg"
          onClose={() => setDetailId(null)}
          // 看完就能直接決定要不要帶，不用關掉面板再回去清單裡找同一張卡。
          footer={
            <div className="shrink-0 border-t border-black/5 bg-white/70 p-3">
              <button
                type="button"
                disabled={isFull && !squadIds.includes(detail.id)}
                onClick={() => {
                  toggle(detail.id);
                  setDetailId(null);
                }}
                className={`flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[10px] px-4 text-sm font-semibold shadow-sm transition disabled:opacity-45 ${
                  squadIds.includes(detail.id)
                    ? "border border-[#ff6f9f]/40 bg-white text-[#d94f7d] hover:bg-rose-50"
                    : "bg-[#ff6f9f] text-white hover:brightness-105"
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

      {/* 固定在底部的行動列：清單再長，出發鍵都在手邊。 */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center p-4">
        <div className="pointer-events-auto flex w-full max-w-xl items-center gap-2 rounded-[16px] border border-black/5 bg-white/90 p-2 shadow-[0_8px_40px_rgba(150,110,130,0.25)] backdrop-blur-xl">
          <button
            type="button"
            onClick={autoFill}
            disabled={isFull}
            className="flex min-h-11 items-center gap-1 rounded-[10px] border border-black/5 bg-white px-3 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-45"
          >
            <Sparkles size={15} strokeWidth={2} aria-hidden="true" />
            <T k="defenders.squad.recommend" />
          </button>
          <button
            type="button"
            onClick={clear}
            disabled={squadIds.length === 0}
            className="flex min-h-11 items-center gap-1 rounded-[10px] border border-black/5 bg-white px-3 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-45"
          >
            <Eraser size={15} strokeWidth={2} aria-hidden="true" />
            <T k="defenders.squad.clear" />
          </button>
          <button
            type="button"
            onClick={() => onStart(squadIds)}
            disabled={!validation.ok}
            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#ff6f9f] px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.99] disabled:opacity-45"
          >
            <Swords size={16} strokeWidth={2} aria-hidden="true" />
            <T
              k="defenders.squad.go"
              params={{ count: squadIds.length, max: MAX_SQUAD_SIZE }}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
