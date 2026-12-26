# 歷史文件索引

使用 [README](../README.md) 設定環境。這裡列出舊計畫的主題與目前應查閱的位置。舊文件中的待辦、測試數、服務位址和發布指令只反映當時狀態。

| 主題 | 現行入口 |
| --- | --- |
| PDF、查詞、停靠面板、生詞本 | [閱讀器](../src/components/PdfReader.tsx)、[查詞流程](../src/services/wordLookup.ts)、[生詞本](../src/components/Vocabulary/VocabularyBook.tsx) |
| Web 連線、Storage 遷移、OIKID | [API 路由](../src/constants/api.ts)、[Supabase](../src/utils/supabaseClient.ts)、[API 設定](../server/README.md) |
| 桌面殼、模型下載、單一實例、DMG | [Desktop](../desktop/README.md) |
| 單字作業、口說備課、演講跟讀 | [作業服務](../src/services/wordPracticeService.ts)、[口說課程](../src/hooks/useSpeakingLessons.ts)、[跟讀驗收](superpowers/specs/2026-12-25-speech-shadowing-practice-design.md) |
| 單字大冒險與題庫 | [學習迴圈待決事項](superpowers/specs/2026-12-18-word-adventure-learning-loop-design.md) |
| 遊戲移植、Wonder Academy、Cloud Cottage、扭蛋、甜心防衛隊 | [現行遊戲入口](../src/components/LittleGames/GameHub.tsx)、[3D 夥伴](companion-preview.md)、[塔防驗收](sweetheart-defenders-gameplay.md) |

舊檔名沿用當時的功能名稱。查連線模式用 `connection-mode`，查課程教材用 `oikid`，查新加坡旅行情境用 `travel-singapore`。其中 `wonder-academy` 系列包含 45 份歷史計畫與規格。

## 查閱整理前的版本

整理前的 Git 快照為 `1960c422fe3c20bc871a356acd80a495553a4333`。在根目錄執行以下唯讀指令，可列出 61 份計畫、24 份規格與進度紀錄，或直接閱讀指定檔案，不必切換分支。

```sh
rev=1960c422fe3c20bc871a356acd80a495553a4333
git ls-tree -r --name-only "$rev" -- docs/superpowers progress.md
git show "${rev}:docs/sweetheart-defenders-gameplay.md"
git show "${rev}:docs/superpowers/specs/2026-06-21-storage-client-direct-supabase-design.md"
git show "${rev}:progress.md"
```

淺層複製若沒有此 commit，請使用有完整歷史的 checkout。更新現行做法時直接改對應指南，短期進度記在 issue 或 PR。
