import { HintText } from "../../../common/HintText";
import { translate, type Language } from "../../../../i18n/translate";
import { useState } from "react";
import { BookOpen, CakeSlice, Candy } from "lucide-react";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import { ELEMENT_COLOR, getEffectiveness } from "../data/elements";
import { ENEMIES } from "../data/enemies";
import { counters as canCounter } from "./matchup";
import { ELEMENTS, type Element, type EnemyKind, type TowerCharacter } from "../types";
import { characterName, enemyNameKey } from "./names";
import { Popup } from "./Popup";

type Props = {
  initial: EnemyKind | "basics";
  squad: TowerCharacter[];
  onClose: () => void;
};

const lessons = ["goal", "build", "time", "syrup", "aim", "power"] as const;
const choice = "td-entry flex size-11 shrink-0 items-center justify-center p-1";

export function BattleGuide({ initial, squad, onClose }: Props) {
  const [page, setPage] = useState(initial);
  const { t, language } = useLanguage();
  const enemy = page === "basics" ? null : ENEMIES[page];
  const counters = enemy ? squad.filter((pet) => canCounter(pet, enemy)) : [];

  return (
    <Popup titleKey="defenders.guide.title" panelClassName="max-w-2xl" onClose={onClose}>
      <div className="td-guide-tabs">
        <button
          type="button"
          className={choice}
          aria-label={t("defenders.guide.basics")}
          aria-pressed={!enemy}
          onClick={() => setPage("basics")}
        >
          <BookOpen size={20} className="text-[#165844]" />
        </button>
        {Object.values(ENEMIES).map(({ id, sprite }) => (
          <button
            type="button"
            key={id}
            aria-label={t(enemyNameKey(id))}
            aria-pressed={id === page}
            className={choice}
            onClick={() => setPage(id)}
          >
            <img src={sprite} alt="" className="size-9 object-contain" />
          </button>
        ))}
      </div>
      {enemy ? (
        <div
          aria-live="polite"
          className="flex flex-wrap items-center gap-4 td-guide-page rounded-2xl p-4 shadow-sm"
        >
          <img src={enemy.sprite} alt="" className="mx-auto size-28 object-contain sm:size-40" />
          <div className="min-w-0 flex-1 basis-52 text-sm text-slate-700">
            <h3 className="text-xl font-bold text-slate-900">
              <T k={enemyNameKey(enemy.id)} />
              <span className="ml-2 text-sm text-[#165844]">
                <T k={`defenders.element.${enemy.element}`} />
              </span>
            </h3>
            <div className="my-2 flex flex-wrap items-center gap-1 text-xs font-semibold">
              <CakeSlice size={15} className="text-rose-600" />
              <T k="defenders.guide.steal" params={{ n: enemy.cakeSteal }} />
              <Candy size={15} className="ml-2 text-amber-600" />
              <T k="defenders.guide.reward" params={{ n: enemy.reward }} />
            </div>
            <p className="leading-relaxed">
              <T k={`defenders.guide.tip.${enemy.id}`} />
            </p>
            <p className="mt-3 font-semibold text-[#165844]">
              <T k="defenders.guide.strong" />{" "}
              {ELEMENTS.filter((e) => getEffectiveness(e, enemy.element) === 2)
                .map((e) => t(`defenders.element.${e}`))
                .join(" / ")}
            </p>
            {counters.length > 0 && (
              <p className="mt-1">
                <T k="defenders.guide.pick" />{" "}
                {counters.map((pet) => characterName(pet, language)).join(" · ")}
              </p>
            )}
          </div>
        </div>
      ) : (
        <ol className="grid gap-2 sm:grid-cols-2">
          {lessons.map((lesson, i) => (
            <li
              key={lesson}
              className="td-guide-page rounded-xl p-3 text-sm leading-relaxed text-slate-700 shadow-sm"
            >
              <h3 className="mb-1 font-bold text-[#165844]">
                {i + 1} · <T k={`defenders.guide.${lesson}Title`} />
              </h3>
              <T k={`defenders.guide.${lesson}`} />
            </li>
          ))}
          <li className="td-guide-page rounded-xl p-3 text-sm text-slate-700 shadow-sm sm:col-span-2">
            <ElementGuide squad={squad} />
          </li>
          <li className="td-guide-page rounded-xl p-3 text-sm leading-relaxed text-slate-700 shadow-sm sm:col-span-2">
            <h3 className="mb-1 font-bold text-[#165844]">
              <T k="defenders.hero.title" />
            </h3>
            <T k="defenders.hero.move" />
          </li>
          <li className="td-guide-page rounded-xl p-3 text-sm text-amber-950 sm:col-span-2">
            <h3 className="mb-1 font-bold">
              <T k="defenders.field.shortcuts" />
            </h3>
            <T k="defenders.field.keys" />
          </li>
        </ol>
      )}
    </Popup>
  );
}

function ElementGuide({ squad }: { squad: TowerCharacter[] }) {
  const { language, showHints } = useLanguage();
  const elements = squad.length ? [...new Set(squad.map((pet) => pet.elements[0]))] : ELEMENTS;
  return (
    <>
      <h3 className="mb-1 font-bold text-[#165844]">
        <T k="defenders.tutorial.elements.title" />
      </h3>
      <p>
        <T k="defenders.tutorial.elements.body" />
      </p>
      <ul className="mt-2 space-y-1">
        {elements.map((element) => {
          const text = matchupLine(element, language);
          return (
            <li key={element} className="flex items-baseline gap-1.5 text-xs leading-snug text-slate-700">
              <span
                className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-slate-800"
                style={{ backgroundColor: ELEMENT_COLOR[element] }}
              >
                <T k={`defenders.element.${element}`} />
              </span>
              {showHints ? <HintText hint={matchupLine(element, "zh-TW")}>{text}</HintText> : text}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** 「剋 A、B（×2）· 打 C、D 只有 ×0.5」。相剋表直接問 getEffectiveness。 */
function matchupLine(element: Element, language: Language): string {
  const names = (multiplier: number) =>
    ELEMENTS.filter((other) => getEffectiveness(element, other) === multiplier)
      .map((other) => translate(language, `defenders.element.${other}`))
      .join(language === "zh-TW" ? "、" : ", ");

  return [
    translate(language, "defenders.tutorial.elements.strong", {
      targets: names(2),
    }),
    translate(language, "defenders.tutorial.elements.weak", {
      targets: names(0.5),
    }),
  ].join(" · ");
}
