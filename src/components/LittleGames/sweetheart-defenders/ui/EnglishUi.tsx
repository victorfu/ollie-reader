import type { ReactNode } from "react";
import { LanguageContext } from "../../../../contexts/LanguageContextType";
import {
  translate,
  type MessageKey,
  type MessageParams,
} from "../../../../i18n/translate";

/**
 * 測試用：把子樹包進英文介面（含中文提示），不必整個掛上 LanguageProvider。
 * 沒包的元件拿到的是預設值（純中文），既有測試就是靠那個預設值在跑。
 */
export function EnglishUi({ children }: { children: ReactNode }) {
  return (
    <LanguageContext.Provider
      value={{
        mode: "en",
        language: "en",
        showHints: true,
        setMode: () => {},
        t: (key: MessageKey, params?: MessageParams) =>
          translate("en", key, params),
        tZh: (key: MessageKey, params?: MessageParams) =>
          translate("zh-TW", key, params),
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}
