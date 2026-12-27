import { NavLink, Outlet } from "react-router-dom";
import { useLanguage } from "../../hooks/useLanguage";
import type { MessageKey } from "../../i18n/translate";
import { T } from "../common/T";

const tabs: { to: string; emoji: string; labelKey: MessageKey }[] = [
  { to: "/english-speech", emoji: "✍️", labelKey: "speechHub.write" },
  { to: "/speech-practice", emoji: "🎤", labelKey: "speechHub.practice" },
  { to: "/audio-uploads", emoji: "🎵", labelKey: "speechHub.audio" },
];

/** 「演講」入口：上方切換英文演講 / 演講練習 / 音訊庫，下方顯示對應頁面。 */
export function SpeechHub() {
  const { t } = useLanguage();
  return (
    <>
      <nav aria-label={t("speechHub.label")} className="mx-auto mb-4 flex max-w-4xl">
        <div className="inline-flex w-full max-w-full gap-1 sm:w-auto rounded-lg bg-base-200 p-1">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `btn btn-sm h-auto min-h-11 min-w-0 flex-1 whitespace-normal border-0 px-2 py-1 text-center text-xs sm:flex-auto sm:px-3 sm:text-sm ${
                  isActive ? "bg-base-100 shadow-soft" : "btn-ghost bg-transparent"
                }`
              }
            >
              <span aria-hidden className="hidden sm:inline">{tab.emoji}</span> <T k={tab.labelKey} />
            </NavLink>
          ))}
        </div>
      </nav>
      <Outlet />
    </>
  );
}
