# English Buddy V1 家長指南

使用 Chrome 142 以上和 Node.js 24。從 Ollie Reader 根目錄執行 `npm ci --prefix extension`，再依下方步驟設定登入與 API。

**每天上課。** 家長完成下方設定並確認允許後，孩子只需在 NativeCamp 課堂分頁按一下已釘選的 English Buddy 圖示。出現「開始」就再按一次。看到綠色「聆聽中」才表示已連線。選一句符合自己情況的英文念出來，不必照念其他選項。聽不清楚可直接說 *Could you say that again?*。按停止、關閉側欄、切換分頁或重新載入課堂都會結束。Chrome 設定的「外觀」可將側欄放在右側。

**沒有聲音時立即按停止或關閉側欄。** 如仍無聲，在 `chrome://extensions` 停用擴充功能，確認該分頁沒有靜音、系統輸出裝置正確。必要時重新進入課堂。要完全停用，先停止、在選項登出、停用或移除擴充功能，並將 API 的 `ENGLISH_BUDDY_ENABLED` 改回 `false`。如需撤回 Google 授權，再到 Google 帳戶撤銷該應用程式的連結。

## 真課前的必要確認

1. 課堂分頁的全部播放聲音會直接傳給 OpenAI，包括老師、教材、回音，也可能有孩子姓名或其他個資。沒有錄影、麥克風、AI 語音、即時逐字稿或自動發言。不要在其他頁面或涉及敏感資訊時開啟。程式只允許 HTTPS 的 `nativecamp.net` 和其子網域，不能辨識實際課堂內容。
2. 先確認 [NativeCamp 服務條款](https://nativecamp.net/zh-tw/tos)及平台是否允許第三方即時處理，並向老師說明且取得同意。平台自己的錄音條款不代表允許把聲音送給第三方。未確認前請勿使用真實課堂音訊。
3. 依 [OpenAI 未成年人指引](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance)與[資料控制](https://developers.openai.com/api/docs/guides/your-data)，處理未滿 13 歲兒童個資前先確認組織取得 Zero Data Retention 核准。在 OpenAI 的組織與專案 Data controls 核實實際 API key 所屬專案已啟用或繼承 ZDR，確認模型、Realtime WebRTC、client_secrets、calls 及使用方式都適用並符合所在地規定。無法確認時保持真課關閉。沒有本機錄音也不代表平台已啟用 ZDR。
4. OpenAI API 另計費，請自行管理 API 用量並核對專案模型權限與帳單。ChatGPT 訂閱不能視為 API 額度。連線過程需要網路和可用的 [Reader API](../server/README.md)。請家長陪同初次使用，模型的選項可能錯誤，格式檢查無法保證內容安全。

## 安裝和家長登入

使用 Chrome 142 以上。跨 context 擷取從 116 起支援，此處為了使用 [sidePanel.onClosed](https://developer.chrome.com/docs/extensions/reference/api/sidePanel#event-onClosed) 提高最低版本。以全新測試 Chrome 個人資料開始，勿修改日用設定。

1. **確認 Firebase 專案。** 本庫預設為 `ollie-reader`。在 Firebase Console 的 Project settings → General → Your apps 核對 Web app 的公開設定。建置時只取根目錄 `.env.local` 中的 `VITE_FIREBASE_PROJECT_ID`、`VITE_FIREBASE_API_KEY`、`VITE_FIREBASE_APP_ID`，亦可在 `extension/.env.local` 個別覆寫。Firebase appId 類似 `1:…:web:…`，與 Chrome 的 ID 不同。API 的 `FIREBASE_PROJECT_ID` 須一致。
2. **決定穩定的 extension ID。** 執行 `npm run build --prefix extension`。在 `chrome://extensions` 開啟開發人員模式，載入未封裝項目，選 `extension/.output/chrome-mv3/`（Mac 選檔時按 Cmd+Shift+. 顯示隱藏目錄）。複製實際 32 個 a–p 字母的 ID。尚未提供 OAuth client 時建置會警告並停用登入。未設定 manifest key 時搬動路徑可能改變 ID。若需跨機固定，使用 Chrome Web Store 開發人員資訊主控台的套件公開金鑰，或自行保管的打包金鑰所對應的 DER/SPKI 公開金鑰。將去除 PEM 頭尾與換行的 Base64 寫入 `BUDDY_PUBLIC_KEY`，重建、重新載入並重新核對 ID。私鑰永不放入 repo。測試版用另一把公開金鑰和 ID。
3. **建立 Chrome Extension OAuth client。** 在與 Firebase Google provider 相同的 Google Cloud 專案開啟 Google Auth Platform。Branding 填應用程式名稱和支援信箱，Audience 選適當對象，Testing 模式加入實際測試帳號。Data Access 僅需 `https://www.googleapis.com/auth/userinfo.email`。Clients → Create Client → Chrome Extension，Item ID 填上一步的實際 ID。把完整的 `…apps.googleusercontent.com` 寫入 `extension/.env.local` 的 `BUDDY_CLIENT_ID`。不要用 Web OAuth client、client secret 或 Firebase appId 代替。參考 [Chrome OAuth](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth)。
4. **確認 Firebase 登入與資料權限。** Authentication → Sign-in method 啟用 Google 並確認支援信箱。確認 Google client 所屬專案及 Google provider 接受的 client audience，Firebase ID token 的 audience 必須是伺服器使用的 Firebase project ID。這條路徑使用 [Chrome Identity](https://developer.chrome.com/docs/extensions/reference/api/identity) 和 [Firebase web-extension](https://firebase.google.com/docs/auth/web/chrome-extension) 的 credential 交換，沒有 popup、redirect 或網頁登入 iframe。檢查公開 Firebase API key 的 API restrictions 是否允許 Identity Toolkit 與 Token Service，應用程式限制是否支援此擴充功能來源。不要解除既有限制或共用伺服器密鑰。
5. 在 Firestore 確認該帳號信箱已驗證且有 `allowedUsers/{實際信箱}` 文件。Console → App Check → APIs 核對 Authentication 和 Firestore enforcement。此版沒有可用的受信任 MV3 App Check provider。原有 Web reCAPTCHA 不會搬過來。若服務要求有效證明，會拒絕登入或授權，須先核准並整合[可信 provider](https://firebase.google.com/docs/app-check/web/custom-provider)，不可關閉 enforcement、放寬規則或在正式版加入 debug token。
6. **先更新 API，再載入正式包。** 依 [server/.env.example](../server/.env.example) 設 `ENGLISH_BUDDY_EXTENSION_IDS`（只填正式 ID，逗號分隔）、`FIREBASE_PROJECT_ID` 及伺服器專用的 `OPENAI_API_KEY`。預設 `OPENAI_ENGLISH_BUDDY_MODEL=gpt-realtime-2.1-mini`，無權限就停止。正式環境初始保持 `ENGLISH_BUDDY_ENABLED=false`。extension 的 `BUDDY_API_ORIGIN` 預設 `https://server-one-xi-16.vercel.app`，如需更換只填 HTTPS origin，無路徑、斜線或萬用字元。以上欄位手動補入，不覆寫現有環境檔。
7. 再執行 `npm run build --prefix extension` 並在擴充功能管理頁按重新載入，檢查 manifest 的 `oauth2.client_id` 與 ID。從 English Buddy 的「選項」按「使用 Google 登入」。確認顯示的實際帳號。Chrome 可能使用同步帳號或第一個帳號，不一定給選擇器。錯誤時請登出、切換正確的 Chrome 個人資料，受監護限制須依政策處理。登入成功只代表已有身分，開始時才檢查上課權限。所有真課條件都確認後才將正式 API 開關設為 `true`。

## 正式版與合成測試版

| 用途 | 載入目錄（相對於 extension） | 音源與授權 |
| --- | --- | --- |
| 付費合成測試 | `.output-synthetic/chrome-mv3` | 僅由本機 API 版本頁啟動，獨立登入，僅打包的合成 WAV，沒有 tabCapture |
| 正式 | `.output/chrome-mv3` | NativeCamp 分頁、獨立登入、白名單與伺服器開關，沒有測試素材或登入例外 |

合成測試需要 macOS。執行 `npm run fixtures --prefix extension` 生成 [20 段問句](fixtures/questions.ts)，需有 Samantha、Daniel、Karen 三種系統語音。程式將尾端低於 100/32768 的樣本裁掉。請用波形檢視器及耳機核對清音尾端、不同口音、語速、短停頓、修正、連續提問和長靜音。

## 付費合成測試與延遲

如只需驗證統計流程，執行 `npm run bench --prefix extension`。這是確定性假時鐘，驗證 5 題 smoke、首次 1 題、暖連線 30 題及 10 段應跳過的統計流程，數字不可作為性能報告。

1. 用 `(cd extension && BUDDY_MODE=synthetic node_modules/.bin/wxt build)` 建立未啟動付費功能的測試包。先產生素材並確認目錄沒有其他檔案。載入測試包取得 ID。依上述 OAuth 步驟建立獨立測試 client，設定 `BUDDY_TEST_CLIENT_ID` 和選填的 `BUDDY_TEST_PUBLIC_KEY`。改 key 時重新查 ID。不要在正式 API 加入測試 ID。
2. 在獨立本機終端執行下列命令，將大寫佔位改成測試 ID，使用已配置的 server 本機環境。這只在該本機程序對測試 ID 啟用同一條受保護路由。測試完成就停止本機 API，正式環境維持關閉。

```sh
ENGLISH_BUDDY_EXTENSION_IDS=TEST_EXTENSION_ID ENGLISH_BUDDY_ENABLED=true npm run dev --prefix server -- --hostname 127.0.0.1
```

3. 只有在家長明確同意付費後才執行下列命令。這會重建測試包，載入後按圖示才會開始測試。先跑 smoke，確認帳單後再決定是否跑完整組。

```sh
BUDDY_PAID=yes BUDDY_VAD=400 npm run synthetic-live --prefix extension
# 每次只建一組，另兩組將 400 改為 300 或 550
BUDDY_PAID=yes BUDDY_VAD=400 BUDDY_FULL=yes npm run synthetic-live --prefix extension
```

4. 重新載入合成包。在全新 Chrome 測試個人資料的選項登入，關閉選項，完整結束並重啟 Chrome。開啟[本機 API 版本頁](http://127.0.0.1:3000/api/version)，確認顯示版本資料後，按測試版工具列圖示一次。應不開 Reader、不再跳 OAuth。測試版從 offscreen 的同一個 AudioContext 播放包內素材至喇叭和 WebRTC，網站無法指定音源。這項測試涵蓋模型與側欄，**不含真實 tabCapture 路徑的額外延遲**。該包每次開始都可能收費，測完立即停用。
5. 在面板底部下載評分 CSV，按 [範本](fixtures/scoring.csv) 逐筆把 score 從 pending 改為 yes 或 no，保持欄位順序。只可保存合成測試內容。漏答填 no。必須切題、自然可念、符合初階小學生用語、不臆測個人事實、無墊話，五項全過才填 yes。以 `npm run bench --prefix extension -- /完整路徑/評分.csv` 分析。另記錄機型、Chrome 版本、網路、模型、VAD、場次及人工校準誤差。評分只修改 score 欄位，保留 run_status 和其他原始欄位。

請等最後一題的回應時間結束、側欄自動停止後再下載。每題須等音源實際播放結束、音訊時鐘走完回應時間，才會進入下一題或完成測試。音訊暫停、音軌中斷或播放逾時都會停止本次測試，請排除問題後重新開始。正常結束的場次會標記 `run_status=complete`。即使所有題目都已排入播放，提前停止、連線中斷或中途匯出的 CSV 仍標記為 `incomplete`，未播放列的 T0 為 0。這些檔案可供排查。缺少結束標記的舊版 CSV 也無法證明場次完整。分析指令會檢查標記、題目數量、順序及 T0。即使題號重複，同一場次的 T0 也必須逐筆遞增。T1 到 T5 未量到時請留空，有值時須為有限數字。格式錯誤、舊事件和重答次數須為非負整數或留空。無法確認時以結束碼 1 退出，不產生驗收數據。完整場次中已播放但沒有回答的題目仍算漏答。

| 記號 | 定義 |
| --- | --- |
| T0 | 合成檔最後有效樣本，優先用 getOutputTimestamp 換算播放時間，尚無有效時鐘時用排程時間。裝置緩衝、尾音裁切及時鐘換算誤差須人工核對，未校準前誤差未知 |
| T1、T2、T3 | 收到 speech_stopped、首個非空 delta、第一句完整可用格式解析成功 |
| T4、T5 | 首句及最後一張卡 React commit 後相鄰兩次 requestAnimationFrame 近似繪製機會，不代表螢幕硬體實際發光 |

合成測試用 [Realtime 語音起始事件](https://developers.openai.com/api/reference/resources/realtime/server-events)的 `audio_start_ms` 對照送出音軌後各題的播放區間。比對時保留 300 ms 的 VAD 前置音訊，另容許前後 250 ms 的時鐘誤差。語音起始時間缺漏、無法歸題或同時符合多題時，整場會標記為 `incomplete`。

場次結束或停止時就固定評測結果。尚未完成繪製量測的卡片不補記 T4、T5，下一場沿用回合編號也不會收到上一場的繪製結果。CSV 會保留漏答、SKIP 或格式錯誤前已量到的 T1、T2。沒有達到的階段留空，不會把漏答計為成功。同一段素材有多次發話時，以第一張完成繪製量測的回答卡所屬回合計算 T1–T5。解析後未繪製的回答不占評分名額，也不算重答。若全部都未繪製，保留第一個解析成功的回合供診斷。若都未解析成功，保留首次偵測到語音結束的回合。舊回合遲到的首個非空 delta 及格式錯誤仍歸屬原題，舊答案不會顯示。

時間統一為 performance.timeOrigin + performance.now() 毫秒。主要指標 T4−T0 含 VAD 等待。有效分布列非負已回應樣本的 p50、p95、最大值。另計漏答、逾時（含漏答及超過 4 秒）、負延遲搶答、SKIP 誤觸或重答、舊事件及格式錯誤。1.5 秒達標率和人工可用率以**全部應答題**為分母，未評分維持 pending。暖連線目標 p50 ≤ 1 秒、p95 ≤ 1.5 秒、人工可用且準時 ≥ 90%。比較三組的斷句、漏答和 T1−T0，再看 T2−T1、T3−T2、T4−T3。若慢，先省略翻譯與反問，再減少選項。正式課堂無可靠 T0，家長摘要的 T4−T1 只供診斷。

## 資料、用量與故障排除

- [背景 worker](src/entrypoints/background.ts) 用 activeTab 讀取手勢授權的分頁，storage.session 只放分頁、視窗、側欄文件、工作階段 ID、隨機的帳號變更通知值和狀態旗標。背景準備成功後才請求短效憑證。側欄異常斷線後可再次點工具列圖示或按重試。關閉、切換、導覽、撤銷權限、斷線、音軌結束、回放失效會中止。真課音軌若在啟動時已被標記為 muted 或中途收到 mute 事件，會停止擷取並提示檢查原音。老師正常停頓不會因音量低而觸發停止。沒有 content script 或 Web Bridge。參考 [tabCapture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture)、[回放](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture)和 [offscreen](https://developer.chrome.com/docs/extensions/reference/api/offscreen)。
- [登入模組](src/englishBuddy/auth.ts) 由背景 worker 統一管理 Firebase 12.19.0 的登入狀態和 IndexedDB。選項頁與側欄不會各自初始化 Firebase。開始上課時，背景 worker 使用當下帳號請求短效憑證。登出或換帳號時會取消發證並停止課堂，等待 SDK 初始化或正在進行的 token 刷新完成，再寫入最終帳號狀態。背景程式重新啟動時會檢查仍在收音的課堂。若已無登入身分，會停止收音並提示重新登入。Google access token 只做 Firebase 交換，API 只接受 Firebase ID token。憑證交換在暫時的記憶體 Auth 實例完成，只有最新的登入操作可以更新共用登入狀態。在其他選項頁登出或重新登入後，先前尚未完成的登入就會失效。401 強制刷新一次，403 不重試。失敗時依序核對帳號、白名單、App Check、正式/測試 ID 和 OAuth client。429 或網路錯誤請稍候再試。沒有儲存音訊、問題、回答歷史或原始事件。關閉選項不會登出，登出不影響 Reader Web。
- 登入狀態寫入前，擴充功能在 `chrome.storage.local` 設定一個布林值。背景程式會另開唯讀交易，確認 Firebase 已提交這次登入的使用者 ID 和憑證，或已刪除登出的帳號紀錄，才移除此標記。憑證只在記憶體中比對，不另存或寫入日誌。升級 Firebase 時請一併核對 [IndexedDB 驗證程式](src/englishBuddy/committedAccount.ts) 的資料格式與交易回滾測試。寫入中斷或失敗時，發證會停用，請檢查儲存空間後重新登入。若 Firebase 已登出但 Google 快取清除失敗，請在選項按「重試清除 Google 快取」。
- Google/Firebase 撤權未必會立即通知已建立的 WebRTC。只有下次發證才再查白名單，伺服器用既有簽章與到期驗證，沒有即時撤銷查詢。Firebase 通知身分消失或切換時會停止。在需要立即中斷時請按停止。短效 secret 可用於修改 session，無法證明來源或作為費用硬上限。
- [GA WebRTC](https://developers.openai.com/api/docs/guides/realtime-webrtc) 使用 [client secrets](https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create)、[自動 VAD](https://developers.openai.com/api/docs/guides/realtime-vad)和文字事件。預設 400 ms，尚未對真實模型調校。每堂只連一次，讀取完整 R1 即顯示。未換行的尾句會等完成狀態確認，避免採用取消殘句。老師開始下一段時淡化舊題，3.5 秒後移除。連續 SKIP 不延長這段時間，新答案可以提前替換舊題。
- [用量設定](src/englishBuddy/cost.ts) 按 [OpenAI 價格表](https://developers.openai.com/api/docs/pricing) 2026-12-28 核對，每百萬 token 美元價格依序為文字輸入 0.60、快取 0.06、音訊輸入 10、快取 0.30、文字輸出 2.40。USD/TWD 32 為手動示例匯率，非即時報價。修改 rates 後重建。費用以十億分之一美元為整數單位累加。依 response.done 去重，含 SKIP 及中斷，快取只算一次。輸出優先採用 `output_tokens`，不重複加計推理用量。缺少總數時，只有在 `text_tokens` 和 `reasoning_tokens` 兩項明細都有效時才相加，明確回報的 0 也有效。資料不足、模型不同或從偵測到語音結束到收到回覆用量之間停止或斷線時，摘要會標示明細不完整，僅保留已知用量。用量和費用僅供參考，擴充功能不會因金額或明細不完整而中斷連線。實際費用以供應商帳單為準。停止後切換分頁仍可查看匿名摘要。關閉側欄、登出、換帳號或開始新課時會清除摘要。
- 手驗時用耳機、內建喇叭各測一次，確認鄰頁音訊未擷取、原聲只有一次、教室仍可用麥克風。另驗證關閉側欄、切分頁、導覽、斷網、停止與重開、worker 休眠、多視窗、連續 25 分鐘、登出後重啟。檢查目的地與狀態即可，勿錄下 token 或課堂內容。正式條件都滿足後才可在 NativeCamp 複驗。

## 開發驗證

```sh
npm ci --prefix extension
npm run typecheck --prefix extension
npm test --prefix extension
npm run lint --prefix extension
npm run build --prefix extension
npm run bench --prefix extension
```

正式 build 自動檢查 manifest、必要檔案、測試網址與常見機密標記。測試使用 fake transport，不連付費服務。跨端驗證依 [AGENTS.md](../AGENTS.md) 另跑 Web 和 server 全套，以及 `npm run test:runtime --prefix server`。建置目錄留在本機，不納入 Web、Firebase Hosting 或版控。

### 在獨立 Chrome 驗證 Firebase 持久層

在 extension 目錄執行 `node scripts/persistence.mjs`，另在暫存目錄建一份 firebase.json，內容為 `{"emulators":{"auth":{"host":"127.0.0.1","port":9099},"ui":{"enabled":false}}}`。在該暫存目錄執行 `npx -y firebase-tools@13.35.1 emulators:start --only auth --project demo-ollie-buddy`。只在獨立 Chrome 測試個人資料載入 `.output-persistence/`，開兩個選項頁。按 Emulator sign in，兩頁都應顯示 Signed in。關閉第一頁並完整退出 Chrome，重新開啟選項仍應登入。再由第二頁登出，兩頁及重啟後都應顯示 Signed out。此獨立測試包只可連回環模擬器，使用相同的 SDK 初始化與 IndexedDB，無課堂權限。另可在兩頁皆已登入時，在第一頁按 Delay login，等 Finish login 可按後先在第二頁登出，再回第一頁按 Finish login。重新載入兩頁都應維持 Signed out。測完移除測試包並停止模擬器。匿名模擬身分不能驗證 Google OAuth 或正式白名單。
