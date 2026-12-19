import { useState } from "react";
import { BookOpen, CakeSlice, Candy } from "lucide-react";
import { useLanguage } from "../../../../hooks/useLanguage";
import { T } from "../../../common/T";
import { ARCHETYPE_BY_ELEMENT, getEffectiveness } from "../data/elements";
import { ENEMIES } from "../data/enemies";
import { canHitFlying } from "../engine/targeting";
import { ELEMENTS, type EnemyKind, type TowerCharacter } from "../types";
import { characterName, enemyNameKey } from "./names";
import { Popup } from "./Popup";

type Props = {
  initial: EnemyKind | "basics";
  squad: TowerCharacter[];
  onClose: () => void;
};

const lessons = ["goal", "build", "time", "syrup", "aim", "power"] as const;
const choice =
  "flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-black/5 bg-white p-1 hover:bg-violet-50 aria-pressed:border-violet-500 aria-pressed:bg-violet-100";

export function BattleGuide({ initial, squad, onClose }: Props) {
  const [page, setPage] = useState(initial);
  const { t, language } = useLanguage();
  const enemy = page === "basics" ? null : ENEMIES[page];
  const counters = enemy
    ? squad.filter(({ elements: [element] }) => {
        const archetype = ARCHETYPE_BY_ELEMENT[element];
        if (archetype === "cheer" || (enemy.flying && !canHitFlying(archetype)))
          return false;
        return getEffectiveness(element, enemy.element) === 2;
      })
    : [];

  return (
    <Popup
      titleKey="defenders.guide.title"
      panelClassName="max-w-2xl"
      onClose={onClose}
    >
      <div className="mb-3 flex flex-wrap gap-1">
        <button
          type="button"
          className={choice}
          aria-label={t("defenders.guide.basics")}
          aria-pressed={!enemy}
          onClick={() => setPage("basics")}
        >
          <BookOpen size={20} className="text-violet-700" />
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
          className="flex flex-wrap items-center gap-4 rounded-2xl bg-white p-4 shadow-sm"
        >
          <img
            src={enemy.sprite}
            alt=""
            className="mx-auto size-28 object-contain sm:size-40"
          />
          <div className="min-w-0 flex-1 basis-52 text-sm text-slate-700">
            <h3 className="text-xl font-bold text-slate-900">
              <T k={enemyNameKey(enemy.id)} />
              <span className="ml-2 text-sm text-violet-700">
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
            <p className="mt-3 font-semibold text-violet-800">
              <T k="defenders.guide.strong" />{" "}
              {ELEMENTS.filter((e) => getEffectiveness(e, enemy.element) === 2)
                .map((e) => t(`defenders.element.${e}`))
                .join(" / ")}
            </p>
            {counters.length > 0 && (
              <p className="mt-1">
                <T k="defenders.guide.pick" />{" "}
                {counters
                  .map((pet) => characterName(pet, language))
                  .join(" · ")}
              </p>
            )}
          </div>
        </div>
      ) : (
        <ol className="grid gap-2 sm:grid-cols-2">
          {lessons.map((lesson, i) => (
            <li
              key={lesson}
              className="rounded-xl bg-white p-3 text-sm leading-relaxed text-slate-700 shadow-sm"
            >
              <h3 className="mb-1 font-bold text-violet-800">
                {i + 1} · <T k={`defenders.guide.${lesson}Title`} />
              </h3>
              <T k={`defenders.guide.${lesson}`} />
            </li>
          ))}
        </ol>
      )}
    </Popup>
  );
}
