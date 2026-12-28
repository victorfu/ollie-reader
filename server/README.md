# Ollie Reader API

獨立的 Next.js App Router 服務，使用 Node.js 24。從本目錄執行以下指令。已按[根目錄說明](../README.md)安裝並啟動兩端時，無需再啟動一次。

```sh
npm ci
cp -n .env.example .env.local
# 填妥設定後啟動
npm run dev
```

用 `curl -fsS http://localhost:3000/api/version` 確認服務已啟動。這只檢查本機版本回應，不會測試外部供應商。

## 設定與存取

在 `server/.env.local` 或部署環境設定，參考 [.env.example](.env.example)。變更後重新啟動或部署。

- **登入**　`FIREBASE_PROJECT_ID` 與前端一致。需要登入的路由接收 `Authorization: Bearer <Firebase ID token>`。[驗證程式](src/lib/firebaseAuth.ts)對缺少 token 回傳 401，無效 token 回傳 403。
- **AI 權限**　OpenAI 與口說備課另查[已驗證信箱及 Firestore 白名單](src/lib/translationAccess.ts)。前端傳送 `X-Firebase-AppCheck`，後端轉交給 Firestore。
- **OpenAI**　`OPENAI_API_KEY` 只放伺服器。省略 `OPENAI_MODELS` 時自動探索翻譯模型，快取 5 分鐘。可改用逗號分隔的允許清單。使用者選擇存於 [Firestore 設定](../src/services/translationPreferences.ts)。
- **口說與跟讀**　可選覆寫 `OPENAI_SPEAKING_PREP_MODEL`、`OPENAI_REALTIME_MODEL`、`OPENAI_REALTIME_TRANSCRIBE_MODEL`、`OPENAI_REALTIME_VOICE`、`OPENAI_SHADOWING_MODEL`。
- **其他服務**　OIKID 使用伺服器共用的 `OIKID_USERNAME`、`OIKID_PASSWORD`。字幕音訊代理需要至少 32 個隨機字元的 `PODCAST_AUDIO_SECRET`。另可設定 `API_VERSION`、`EDGE_TTS_VOICE`。
- **瀏覽器**　[預設來源](src/lib/cors.ts)包含本機 5173 和正式站。`OLLIE_CORS_ORIGINS` 以逗號追加完整 origin，不含路徑、結尾斜線或萬用字元。

## 路由

下表的「AI」包含登入與額外白名單檢查。實際參數、驗證與錯誤以[路由和相鄰測試](src/app/api/)為準。

| 方法與路徑 | 存取 | 用途 |
| --- | --- | --- |
| GET `/api/version` | 公開 | 服務版本 |
| POST `/api/etts` | 公開 | Edge TTS，JSON 傳入 `text`、選填 `voice` 和 `speed`，最多 5,000 字元，回傳 MP3 |
| GET `/api/fetch-url` | 登入 | 串流下載公開 HTTP(S) 網址，限制 50 MiB，每次重新導向都要驗證目的地 |
| GET `/api/oikid/booking-records` | 登入 | 共用帳號的第一頁預約紀錄，不依 Firebase 使用者切換帳號 |
| POST `/api/podcasts/resolve` | 登入 | 傳入 Apple Podcasts 的 `url`，解析節目或單集與 RSS 音訊 |
| GET `/api/podcasts/audio` | 簽名連結 | 字幕用音訊代理，連結有效 12 小時，每次最多 4 MiB |
| GET `/api/openai/models` | AI | 可選的翻譯模型與設定狀態 |
| POST `/api/openai/translate` | AI | `action`、`text`、`model`。單字詳解可加 `stream: true` |
| POST `/api/openai/speech` | AI | 最多 1,000 字元，選填 `style: "competition"`，回傳 24 kHz 單聲道 WAV |
| POST `/api/openai/shadowing` | AI | 跟讀回饋，multipart 傳送 `text`、`demo`、`recording` |
| POST `/api/speaking/prepare` | AI | 從教材文字和選填圖片產生口說課程卡 |
| POST `/api/openai/realtime-session` | AI | 建立即時口說連線用的短效 client secret |
| POST `/api/openai/english-buddy-session` | AI、指定擴充功能來源、功能開關 | 僅接受 `{"version":1}`，發給獨立文字建議工作階段的短效 client secret |

單字串流使用 NDJSON。收到 `done: true` 才算完整，連線中斷不能當作完成。舊式 JSON 回應仍可用。格式變更時一起檢查[共用提示詞](src/shared/translationPrompts.ts)、[串流處理](src/lib/openaiTranslation.ts)和[前端解析](../src/services/translationClient.ts)。

跟讀的句子最多 300 字元。兩份音訊都用 16 kHz 單聲道 PCM16 WAV，示範 0.5–45 秒、錄音 0.5–31 秒，整體上限 3,500,000 bytes。詳見[路由](src/app/api/openai/shadowing/route.ts)。

## English Buddy 發證

先核對[家長設定與啟用條件](../extension/README.md)。先更新 API，再重建及載入擴充功能。沿用 `FIREBASE_PROJECT_ID`、`OPENAI_API_KEY`、Firebase ID token、已驗證信箱與 Firestore `allowedUsers/{email}`。只在符合條件時設 `ENGLISH_BUDDY_ENABLED=true`。用 `ENGLISH_BUDDY_EXTENSION_IDS` 設定逗號分隔的 32 字元小寫 a–p ID，無前綴。正式環境只填正式 ID。選填 `OPENAI_ENGLISH_BUDDY_MODEL`，預設 `gpt-realtime-2.1-mini`，不會切換其他模型。

- [新路由](src/app/api/openai/english-buddy-session/route.ts)的 POST 和 OPTIONS 獨立核對完整 extension Origin，缺漏或 null 都拒絕。不要加到 `OLLIE_CORS_ORIGINS`。請求用 JSON，最多 128 bytes。可帶 Authorization、Content-Type、X-Firebase-AppCheck。沿用 [App Check 轉交](src/lib/translationAccess.ts)，強制執行但缺少有效證明時保留拒絕。
- 成功傳回 `{clientSecret, expiresAt, model}`，到期時間為 Unix 秒。與原口說課共用[發證、清理及 25 秒 deadline](src/lib/realtimeSecret.ts)，兩套 session 設定獨立。憑證 60 秒，回應 no-store。單一服務實例每 UID 每分鐘最多 5 次，重啟、冷啟動或多實例之間不共用計數。正式多實例需另外配置共用配額。
- 伺服器只在每次發證時驗證，無法核實分頁聲音來源或即時結束既有 WebRTC。關閉開關、撤權或金鑰到期後請同時在側欄按停止。切勿記錄請求標頭、回應或模型內容。

## 驗證與發布

- `npm test`、`npm run lint`、`npm run build`。建置後用 `npm run test:runtime` 檢查正式模式的預檢與 token 驗證，預設本機埠 3012，可用 `SMOKE_PORT` 覆寫。
- `npm start` 啟動已建置的 API。Vercel 的專案根目錄設為 `server/`。先部署 API，再依[前端位址設定](../src/constants/api.ts)重建 Web。
- OIKID 教材下載是獨立的本機工具。`npm run oikid -- --help` 查看選項，`npm run oikid -- list --page 1` 會登入真實帳號。避免提交下載檔、登入資訊或帶簽名的網址。
