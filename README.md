# Ollie Reader

Ollie Reader 是給英語學習者使用的 Web 應用程式。閱讀 PDF 時可以選字查義、聽發音、保留原句，再到生詞本搜尋，或到單字練習完成作業。也支援 Podcast、字幕、口說課程、演講跟讀、試題與遊戲。

## English Buddy

[Chrome 擴充功能與家長設定](extension/README.md)提供 NativeCamp 課堂的英文接話建議。Chrome 142 以上，在擴充功能選項獨立登入，無須開啟 Reader Web。從專案根目錄執行 `npm ci --prefix extension` 安裝相依套件。真課預設關閉，先核對兒童隱私、平台與老師同意，再依序更新 API、載入擴充功能。Firebase Hosting 只發布 Web 的 `dist/`。

## 本機開發

使用 Node.js 24 和 npm，在專案根目錄執行。Web、API 與 Chrome 擴充功能各有自己的 lockfile。

```sh
npm ci
npm run setup:server
cp -n .env.development.example .env.development
cp -n server/.env.example server/.env.local
```

填妥下列設定後執行 `npm run dev`，一起啟動 [Web](http://localhost:5173) 與 [API](http://localhost:3000/api/version)。只跑其中一端用 `npm run dev:web` 或 `npm run dev:server`。已有設定檔時對照範本補欄位即可。

| 設定 | 用途 |
| --- | --- |
| [Web 範本](.env.development.example) | 填入 Firebase Web 設定與 reCAPTCHA v3 site key。啟用 Google 登入、Firestore、App Check 及 Firebase AI Logic。登入帳號須有 `allowedUsers/{email}` 文件。 |
| [Supabase 用戶端](src/utils/supabaseClient.ts) | 設定 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_PUBLISHABLE_KEY`。私人音訊使用 `ollie-reader` bucket、Firebase 第三方驗證與依 UID 隔離的 Storage RLS。 |
| [雲端匯入](src/services/cloudPicker.ts) | 選填，沒設定的服務不會顯示。Google：在 Firebase 同一個 Google Cloud 專案啟用 Picker API 與 Drive API，建立網頁用的 OAuth 用戶端和 API 金鑰。金鑰限制網站時須加入 `https://docs.google.com/*`。OneDrive 只支援個人帳號：在 Microsoft Entra 註冊單頁應用程式，重新導向 URI 填 `<網址>/ms-auth.html`，委派權限加入 `Files.Read`。兩邊都要登記本機與正式網址。 |
| [API 範本](server/.env.example) | `FIREBASE_PROJECT_ID` 需與 Web 一致。OpenAI、OIKID 和 Podcast 字幕代理的設定見 [API 說明](server/README.md)。 |

`VITE_*` 會進入瀏覽器。OpenAI 金鑰、OIKID 帳密和 Supabase 特權金鑰不得放在 Web 環境檔。修改前端設定後重啟 Vite 或重新建置。

若本機登入後讀不到資料，先核對白名單信箱和兩端的 Firebase 專案。開發模式下，App Check debug token 留空時會自動產生，需在 Firebase Console 登記。字串 `true` 會被當成 token 本身，詳見[解析邏輯](src/utils/appCheckDebug.ts)。

## 從哪裡開始

- **閱讀器與生詞本**　[路由](src/App.tsx) → [PDF 閱讀器](src/components/PdfReader.tsx) 或 [生詞本](src/components/Vocabulary/VocabularyBook.tsx)。PDF.js 在瀏覽器解析文字。選字預覽使用離線字典與已收藏的釋義，按查詢才會為新字要求 AI 詳解。
- **翻譯**　[模型設定](src/services/translationPreferences.ts) 存在 Firestore。Gemini 由 Firebase AI Logic 提供，透過[共用佇列](src/services/geminiClient.ts)控管請求，預設每分鐘 4 次。OpenAI 經後端呼叫。兩者共用[提示詞](server/src/shared/translationPrompts.ts)。
- **語音與網路**　[API 路由設定](src/constants/api.ts) 決定一般 API、Edge TTS 和 Podcast 的位址。Web 不會自動探測桌面服務。[macOS 伴隨程式](desktop/README.md) 可獨立提供 Piper、Kokoro 和 Edge TTS。
- **練習與遊戲**　[單字作業](src/components/WordPractice/WordPracticePage.tsx)、[遊戲入口](src/components/LittleGames/GameHub.tsx)、[夥伴驗收](docs/companion-preview.md)、[塔防驗收](docs/sweetheart-defenders-gameplay.md)。

## 測試與部署

| 工作 | 從根目錄執行 |
| --- | --- |
| Web 測試、檢查、建置 | `npm test`、`npm run lint`、`npm run build` |
| 單一測試 | `npm test -- src/services/wordLookup.test.ts` |
| Firestore 規則 | `npm run test:rules`，需 Java，使用 `demo-ollie-reader` 模擬器 |
| API | `make server-test`、`make server-lint`、`make server-build` |
| Desktop | `make desktop-setup`、`make desktop-test` |

`make help` 列出全部目標。`make setup` 安裝 Web 和 Desktop，`make test` 測試這兩端。API 和 Firestore 規則須另外執行。

本機正式建置使用 [.env.production.example](.env.production.example) 建立 `.env.production`，App Check debug token 留空。`npm run preview` 只預覽已建置的 `dist/`。

[同庫 PR](.github/workflows/firebase-hosting-pull-request.yml) 建立 Hosting 預覽。[master 推送](.github/workflows/firebase-hosting-merge.yml) 部署正式站，僅變更 Markdown、`docs/` 或 `desktop/` 時略過。兩者使用 GitHub Actions 變數建置 Web。API、[Firestore 規則](firestore.rules)和[索引](firestore.indexes.json)分開部署。新 API 應先於依賴它的前端上線。

## 更新教材與字典

- `npm run fetch-transcripts` 更新字幕，`make exam-images` 從試卷 PDF 裁出題圖。執行前先確認要更新的來源，完成後檢查產物差異。
- `npm run build-cefr` 重建 CEFR 詞表。英漢短釋另用 `python3 scripts/build-reader-dictionary.py /path/to/ecdict.csv /path/to/wordnet.zip` 重建，需安裝 `opencc-python-reimplemented==0.1.7`。手動校正放在建置腳本中，避免重建時遺失。

## 資料與授權

專案程式碼採 [MIT](LICENSE)。隨附資料與資產保留各自的授權。

- [CEFR 詞表](src/data/cefr/README.md) 的 A1–B2 來自 The CEFR-J Wordlist Version 1.5，編者 Yukio Tono，Tokyo University of Foreign Studies。C1–C2 來自 Octanove Vocabulary Profile。合併資料採 CC BY-SA 4.0。
- [離線字典建置腳本](scripts/build-reader-dictionary.py) 使用 [ECDICT](public/licenses/ECDICT.txt) 與 [WordNet](public/licenses/WordNet.txt)。[3D 模型授權](src/assets/games/cinnamoroll-companion/cinnamoroll.LICENSE.txt)另列。

開發慣例見 [AGENTS.md](AGENTS.md)。過去的設計、試玩紀錄與實作計畫見[歷史索引](docs/history.md)。
