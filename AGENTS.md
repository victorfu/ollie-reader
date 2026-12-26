# Ollie Reader 開發規則

[README](README.md) 說明安裝與設定。先確認要改的是 Web、[API](server/README.md) 或 [macOS 伴隨程式](desktop/README.md)，各自使用獨立相依與測試。

## 工作流程

- 開始前查看 `git status --short`，保留既有修改。審查或規劃時先回報發現，取得實作指示再改檔。
- 改行為時補可重現的測試。只改文件時核對指令、路徑、連結並執行 `git diff --check`。
- 程式變更依範圍從根目錄執行下表。跨 Web 與 API 的合約要測兩端，說明未執行或受限的驗證。
- 使用者要求提交時採 Conventional Commits，每次一個主題，標題用祈使句、限 72 字元。推送、部署、發布須有明確指示。

| 範圍 | 驗證 |
| --- | --- |
| Web | `npm test`、`npm run lint`、`npm run build` |
| API | `npm test --prefix server`、`npm run lint --prefix server`、`npm run build --prefix server` |
| Firestore 規則 | `npm run test:rules`，使用 demo 模擬器 |
| Desktop | `make desktop-test`，Python 指令用 `uv run --directory desktop` |
| macOS 打包 | 核對版本和模型，建置後執行 `make desktop-verify` |

## 程式與資料

- Web 用 React 函式元件、嚴格 TypeScript、兩格縮排。元件 PascalCase，hook 用 useName，工具函式 camelCase。共用型別放 `src/types/`。
- 路由在 `src/App.tsx` 延遲載入。共用狀態用 Context，流程放 `src/hooks/`，外部服務放 `src/services/`。記錄錯誤用 `src/utils/logger.ts`，避免記錄憑證與私人內容。
- Firestore 透過 `src/utils/firestore.ts` 存取。私人音訊走 Supabase Storage。快取依 UID 隔離，切換帳號後忽略舊請求結果。
- Gemini 經 `src/services/geminiClient.ts` 排程。翻譯沿用 `translationClient.ts`、使用者選定的模型及 `server/src/shared/translationPrompts.ts`。
- Web 可見的 `VITE_*` 只放前端設定。金鑰、帳密、實際環境檔、簽章材料與 `desktop/models/` 不入版控。打包只帶模型清單指定的檔案，禁止夾帶機密。

## UI 與效能

- 沿用 `src/index.css` 的 Tailwind、DaisyUI 主題與 OKLCH 色彩。優先用共用元件、工具類別和 Lucide 圖示。內容區維持實色與細邊框，模糊效果限浮動層。
- 支援亮暗模式、鍵盤焦點與減少動態效果。手機觸控區至少 44px，驗證手機、平板與桌面配置。
- UI 文案在 `src/i18n/messages/` 同步維護繁中與英文。閱讀器單字預覽預設英文，單次中文提示不改全域設定。
- 單筆變更只更新該筆。無限列表用 IntersectionObserver，可取消的非同步工作使用 AbortController 並清理訂閱。

## 瀏覽器與圖片

- 瀏覽器自動化、UI 驗證和除錯只用 `playwright-cli`。先讀同名技能並執行 `playwright-cli --help`。重用工作階段，優先局部快照與 `--raw`，互動後確認實際狀態。
- CLI 無法使用或失敗時回報問題。只有使用者明確指定時才使用 Playwright MCP 或其他瀏覽器 MCP。
- 產生或編輯圖片使用 Codex 內建 imagegen。可選模型時優先最新正式版，否則用預設值。無法確認版本時如實說明。不得使用需 API key 的圖片 API、CLI 或程式生成 SVG 代替。
