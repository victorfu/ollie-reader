# 口說課(AI 老師)設計

日期:2026-11-28

## 目的與動機

Ollie 在 OIKID 上真人英文課,每堂的教材 PDF 已用 `npm run oikid` 抓到 `server/oikid-materials/`(目前 228 份,其中 2 份教材重複出現在兩堂真人課)。這個功能讓使用者**上傳一份教材 PDF,就產生一堂額外的口說課**:AI 老師用語音跟學生對話約 25 分鐘。

**教材只是話題,重點是讓她多開口。** 不是預習,也不是複習測驗。成功的標準是她說話的時間與句子長度,而不是記住多少單字。

## 目標

- 新增「口說課」頁面:上傳教材 PDF → 自動備課 → 出現在課程列表。
- 每堂課有一位 AI 老師(OpenAI `gpt-realtime-2.1`),全程即時語音對話,約 25 分鐘。
- 上課畫面以教材為主,老師帶著她看圖、聊故事、延伸到她自己的生活。
- 上完課得到一份結果;同一堂課可以重複上,每次都留下逐字稿與錄音。

## 非目標

- 不做家長/小孩分開的模式或權限:所有資料屬於目前登入的 Firebase 帳號,誰登入就看到誰的課程與紀錄。
- 不做打字聊天;不做評分或考試。
- 不做多學生、不做真人老師介入。
- 不改 OIKID 抓取 CLI,也不做本機批次備課腳本。
- 不自動匯入 `server/oikid-materials/`;使用者自己挑要上傳哪幾份。

## 反目標(技術上可行但算失敗)

- AI 老師講得比學生多、或一直講課而不是問問題。
- 她講錯時被停下來糾正,導致越講越不敢講。
- 每一輪等待好幾秒,節奏斷掉,她失去興趣。
- 忘了關的連線一直計費。
- 付費教材或孩子的聲音資料能被其他帳號讀到。

## 限制

- 前端:React 19 + Vite + Tailwind v4 + DaisyUI,遵守 `CLAUDE.md` 的 macOS HIG 設計系統;路由一律 `React.lazy`。
- 後端:`server/` 是 Next.js,部署在 Vercel;不能維持長連線,所以語音**不經過**後端。單次請求的 body 上限約 4.5 MB。
- `OPENAI_API_KEY` 只存在後端(Vercel 環境變數;本機 `server/.env.local` 目前沒有)。
- 身分:Firebase Auth。後端路由比照 `server/src/app/api/openai/translate/route.ts`,用 `verifyFirebaseToken` + `verifyTranslationAccess`(查 `allowedUsers/{email}`)。
- 資料:Firestore(`users/{uid}/...` 規則已允許本人讀寫)+ Supabase Storage(私有 bucket `ollie-reader`,前端用 Firebase Third-Party Auth 直連,RLS 依 token 的 `sub` = Firebase uid)。
- **不改 Firebase 規則或部署**:本設計的 Firestore 路徑都在既有 `users/{uid}/{document=**}` 規則下。若實作發現需要改規則、索引或部署,先問 Victor。
- 教材 PDF 是 PowerPoint 匯出,文字可抽出。每份 PDF 前幾頁通常有 OIKID 的「上課規則」頁,要濾掉。

## 方案

### 教材怎麼變成「可以聊的課」

| 方案 | 做法 | 取捨 |
|---|---|---|
| **A1. 上傳時備課(採用)** | 使用者在 App 上傳 PDF;瀏覽器拆頁、上傳圖片,後端呼叫模型產生話題卡 | 品質穩定、25 分鐘節奏好控制;不需要管理員憑證或本機腳本;只為要上的課付費;代價是每堂第一次要等約 1 分鐘備課 |
| A2. 本機腳本批次備課 | 本機 CLI 一次處理所有 PDF 並上傳 | 開課零等待;但需要 Firebase Admin / Supabase service role 之類的憑證與本機 OpenAI key,且 228 份全部要付費 |
| B. 上課時臨場讀教材 | 開課時把 PDF 內容丟給 AI 老師自己決定怎麼聊 | 資料處理最少;但容易講太多或聊偏,開課慢,時間難控 |

Victor 先選 A(事先備課),之後提議改成上傳後才備課(A1)。理由:讓她多開口靠的是好問題與好節奏,事先備好比臨場發揮可靠;而上傳觸發讓所有寫入都用使用者自己的登入,省掉憑證問題。

### 即時對話模型

| 方案 | 取捨 |
|---|---|
| **OpenAI Realtime `gpt-realtime-2.1`(採用)** | 語音直進直出、約一秒內回應、可插話打斷;每堂成本較高(約 US$1–3) |
| Gemini Live | 較便宜、可透過 Firebase AI Logic;Victor 選擇 OpenAI |
| 現有零件串接(瀏覽器 STT → 模型 → Edge TTS) | 幾乎免費,但每輪等 2–4 秒、不能打斷、小孩口音辨識差,違反反目標 |

### 連線方式(唯一合理做法)

瀏覽器以 **WebRTC 直連 OpenAI**,後端只發短效的臨時金鑰(ephemeral client secret)。由後端轉送語音會撞上 Vercel 的連線時間限制,且延遲更高,不採用。

## 已決定的設計

### 1. 上傳與備課

**流程**

1. 課程列表按「新增課程」,選一份或多份 PDF(可多選;多份時排隊依序處理)。
2. **瀏覽器端**(沿用 PdfReader 已有的 pdf.js / worker):
   - 解析檔名。OIKID 檔名格式 `YYYYMMDD_HHMM_<classId>_<title>.pdf` → 上課日期、classId、標題;不符合格式的 PDF 也能上傳,標題用檔名、日期用上傳時間、分類為「其他」。
   - 逐頁渲染成 WebP(寬約 1280px)並抽出文字。
   - 頁面圖用使用者登入身分上傳到 Supabase。
3. 呼叫後端 `POST /api/speaking/prepare`,送出每頁文字與縮小版頁面圖(必須在 4.5 MB 以內;太大時降解析度或只送有圖的頁),後端用一般看圖模型產生話題卡並回傳 JSON(包含哪些頁是「上課規則」要略過)。
4. 瀏覽器把課程文件寫入 Firestore,卡片出現在列表上。

**分類**(依標題,在瀏覽器端判斷)
- `Lv3/Lv4/Lv5 NCL ... Unit N` → `regular`(正課),記錄 level 與 unit
- `[FW 寓言童話]`、`[FW 歷史人文]`、`[FW 自然科學]`、`[FW 旅遊生活]` → `story`(故事)
- `[FW 會話討論] Conversation Corner ...` → `conversation`(會話)
- `[FW 發音] Phonics Corner ...` → `phonics`(發音)
- 其他 → `other`
- 中英雙語標題拆成 `titleEn` / `titleZh`

**一份教材 = 一堂口說課**(我的決定):`lessonId` 由標題正規化產生(例如 `lv4-ncl-a4-unit-88`)。重複上傳同一份教材時,不重新備課,只把新的 classId/日期加進 `classIds[]` / `classDates[]`;卡片上提供「重新備課」來強制重做。

**備課狀態**:卡片顯示「上傳中 / 備課中… / 失敗(重試)」。關掉分頁會中斷尚未完成的備課;重新打開時,狀態停在中途的課可以按重試(已上傳的頁面圖可重用)。

### 2. 話題卡(每堂課的備課內容)

```
summary          一兩句主題說明(給老師的背景)
pages[]          每頁 { pageIndex, skip, visualDescription }:
                 skip = 上課規則等不用聊的頁;
                 visualDescription = 看圖模型寫下「圖裡有什麼」,讓老師能說「你看這張圖…」
keywords[]       5–8 個關鍵字 { word, meaningZh, pageIndex? }
segments[4]      依 25 分鐘節奏分段,每段:
  - phase        warmup | picture-talk | personal | wrapup
  - minutes      建議時長(約 3 / 10 / 9 / 3)
  - pageIndexes  這段要顯示的教材頁
  - questions[]  開放式問題(不要是非題),每題可附:
                 - hint      她卡住時可給的句型開頭(例:"I want a ... because ...")
                 - followUp  她回得很短時的追問
```

會話/發音類教材也走同樣結構,只是 `picture-talk` 段的內容換成情境對話或含目標音的詞語遊戲。

### 3. AI 老師的教法(系統指令要點)

- 對象是說中文、程度約 CEFR A2 的小孩;語速稍慢、用詞簡單、句子短。
- **少講多問**:每次發言盡量短,以開放式問題結尾;目標是她說話的時間比老師多。
- **卡住時搭鷹架**:她沉默數秒或說「I don't know」,先給提示字或句型開頭,而不是直接換題。
- **回答太短時拉長**:追問「Why?」「What happened next?」「Tell me more」。
- **改錯用示範,不糾正**:在回應裡自然說出正確版本(「Oh, you *went* to the park!」),不停下來講文法。
- 她用中文時,溫和地用英文幫她說一次,再請她試著說。
- 可以被她隨時打斷。
- 用工具呼叫(function call)翻頁:`show_page(pageIndex)`,讓教材跟著老師的話題翻。
- **老師怎麼「看到」圖**(我的決定):上課時不把頁面圖片送進 Realtime 連線,而是把話題卡裡每頁的 `visualDescription` 與頁面文字放進指令。沒有每次翻頁的圖片 token 費用與延遲;若試用後覺得老師對圖的掌握不夠,再改成翻頁時送圖。

### 4. 節奏控制(App 主導)

- App 依話題卡的 `segments` 計時;每段時間到,送一則系統訊息給老師「進入下一段:...」並附該段的問題。
- 25 分鐘到,通知老師自然收尾(說再見、稱讚她一件具體的事)。
- **硬上限 30 分鐘**:以實際經過時間計算,分頁被隱藏也照算;時間到強制斷線,不會一直計費。
- 隨時可按「結束」,照樣進結果頁。
- 網路斷線:提示重新連線;重連後老師從目前這一段接著聊(細節留給實作)。

### 5. 後端路由

兩條路由都比照翻譯路由:`verifyFirebaseToken` + `verifyTranslationAccess`,不記錄金鑰、教材內容、逐字稿或語音。

**`POST /api/speaking/prepare`**
- 收:標題、分類、每頁文字、縮小版頁面圖。
- 用一般看圖模型(OpenAI;模型名稱做成設定值)產生話題卡,用 JSON schema 約束輸出格式,回傳給前端。
- 不寫資料庫(寫入由前端以使用者身分完成)。

**`POST /api/openai/realtime-session`**
- 收:話題卡(前端從 Firestore 讀出後帶上)與課程標題。
- 用 `OPENAI_API_KEY` 申請臨時金鑰,同時設定 session:模型、老師聲音、系統指令(教法 + 話題卡)、`show_page` 工具、輸入/輸出逐字稿、回音與語音偵測設定。
- 只回傳臨時金鑰與必要的連線資訊。
- **模型名稱做成設定值**(例如 `OPENAI_REALTIME_MODEL`,預設 `gpt-realtime-2.1`)。實作的第一步先用 OpenAI 的模型清單確認帳號可用的實際名稱;`gpt-realtime-2.1` 目前只從第三方資料確認過。

### 6. 前端頁面與流程

新路由(`React.lazy`)與側邊欄項目「口說課」。

**課程列表 `/speaking`**(Victor 選:封面卡片牆)
- 封面用教材第一張非略過頁的圖,卡片網格;手機兩欄、桌面三欄以上。
- 工具列:「新增課程」按鈕、分類 segmented control(全部 / 正課 / 故事 / 會話 / 發音 / 其他)、搜尋。
- 最上方 hero:推薦「最近上的真人課」(`latestClassDate` 最新的那堂),一鍵開始。
- 上過的課顯示「✓ 說了 N 分鐘」(最近一次)與上過幾次。
- 預設依上課日期新到舊排序。
- 空狀態:說明可以上傳 OIKID 教材 PDF。

**課前卡 `/speaking/:lessonId`**
- 封面、主題說明、關鍵字、「開始上課」按鈕。
- 提示「戴耳機效果最好」。
- 在這一步要麥克風權限;拒絕時顯示如何開啟。
- 列出這堂課過去每一次的上課紀錄,可點進結果頁;可「再上一次」。

**上課畫面**(Victor 選:A 教材為主)

```
┌──────────────────────────────────────────────────────────┐
│ Cindy Gets A New Pet     [▓▓][▓▓][  ][  ]       [結束]  │ ← 四段進度條(暖身/看圖聊/聊自己/收尾),不顯示倒數
├──────────────────────────────────────────────────────────┤
│                                                          │
│                 教材頁面(大,跟著老師翻頁)              │
│                                                          │
├──────────────────────────────────────────────────────────┤
│ (●) Teacher: What animal do you see in this picture?  🎙 │ ← 老師小圓球(說話時發光) + 最近一來一回字幕 + 麥克風狀態
│     Ollie:   A dog… a small dog                          │
└──────────────────────────────────────────────────────────┘
```

- 老師圓球隨老師音量發光;麥克風狀態:綠色脈動 = 正在聽她。
- 字幕只顯示最近一來一回,避免她「讀」而不是「說」。
- 她可以手動左右翻教材頁,但老師的 `show_page` 會把頁面帶回話題。
- 動畫遵守 `prefers-reduced-motion`。

**結果頁 `/speaking/:lessonId/sessions/:sessionId`**(上課結束後自動進入;也可從課前卡的歷史紀錄進入)
- 上半部:「你今天說了 N 分鐘!」、用到的關鍵字、一句具體的鼓勵、「再上一次」。不給分數、不列錯誤清單。
- 下半部「上課紀錄」(同一頁,不另設權限):
  - 完整逐字稿,學生 / 老師分兩色。
  - 標出老師「示範正確說法」的地方。
  - 整堂錄音播放器;點逐字稿任一句跳到該時間點。
  - 刪除這次紀錄(錄音與逐字稿一起刪,需確認)。

### 7. 資料模型與存放

所有資料屬於目前登入的 Firebase 帳號(`uid`)。

| 資料 | 位置 |
|---|---|
| 課程 + 話題卡 | Firestore `users/{uid}/speakingLessons/{lessonId}` |
| 教材頁面圖 | Supabase `speaking-lessons/{uid}/materials/{lessonId}/{pageIndex}.webp` |
| 每次上課紀錄 | Firestore `users/{uid}/speakingSessions/{sessionId}` |
| 上課錄音 | Supabase `speaking-lessons/{uid}/sessions/{sessionId}.{webm\|mp4}` |

`speakingLessons/{lessonId}`:`classIds[], classDates[], latestClassDate, category, level?, unit?, titleEn, titleZh?, sourceFileName, pageCount, coverPath, pagePaths[], pageTexts[], topicCard, status ('uploading'|'preparing'|'ready'|'failed'), preparedAt, preparedWithModel, lastSession? { sessionId, endedAt, studentSpeakingSec }, sessionCount`。

`speakingSessions/{sessionId}`:`lessonId, startedAt, endedAt, durationSec, studentSpeakingSec, studentUtteranceCount, keywordsUsed[], transcript[] { speaker: 'student'|'teacher', text, startMs, endMs }, corrections[], audioPath, model`。

- 課程文件很大時(頁數多),`pageTexts` 可移到子集合;Firestore 單一文件上限 1 MB。
- Storage 路徑存 **path**,播放時取 signed URL(沿用專案慣例)。
- 逐字稿直接用 Realtime 連線附帶的轉寫,不另外付費。
- 「說了幾分鐘」= 她實際說話的累計時間(由轉寫段落的起訖時間或語音偵測事件計算),不是上課總時長。
- 錄音:麥克風 + 老師的聲音用 Web Audio 混成單聲道,用 `MediaRecorder` 錄音;支援 Opus/WebM 的瀏覽器用 WebM,Safari 退回 MP4/AAC(專案上傳程式已接受這兩種)。約 24–32 kbps,25 分鐘約 5–6 MB,在既有 10 MB 上限內。下課後上傳;上傳失敗時保留在記憶體並提供重試,逐字稿仍會先存。
- 保存:預設永久,每次紀錄可手動刪除。刪除課程時,連同它的頁面圖、所有上課紀錄與錄音一起刪(需確認)。

### 8. 裝置與音訊(我的決定,Victor 未指定)

- 支援 Mac/Windows 的 Chrome、Edge、Safari 與 iPad Safari;版面以平板/筆電橫向為主,手機可用但不是主要目標。
- 麥克風開啟瀏覽器的回音消除、降噪、自動增益;Realtime 的語音偵測用偏保守的設定,避免沒戴耳機時老師的聲音觸發打斷。
- 課前卡建議戴耳機。

### 9. 安全與隱私

- `OPENAI_API_KEY` 不出後端;瀏覽器只拿到短效金鑰。
- 後端路由需要登入 + allow-list,沒有權限的人不能申請金鑰或呼叫備課。
- 付費教材與孩子的聲音只存在登入帳號自己的路徑;不寫進 log。

## 前置確認(實作開始前)

1. **OpenAI 模型名稱**:用帳號的 key 查模型清單,確認 `gpt-realtime-2.1`、轉寫模型、備課用看圖模型的實際名稱。
   - **帳號模型清單查詢待辦**:本機沒有 `OPENAI_API_KEY`,尚未用帳號 key 列出 `/v1/models`,等 Victor 提供 key 後再確認帳號實際可用(以下僅為官方文件查證,2026-11-28)。
   - **官方文件已確認**:
     - 鑄造臨時金鑰:`POST https://api.openai.com/v1/realtime/client_secrets`(Bearer 標準 key、JSON),body `{expires_after?:{anchor:"created_at",seconds:10..7200,預設600}, session:{type:"realtime",model,instructions,...}}`;回應 `value`(`ek_...`)、`expires_at`(Unix 秒)、`session`。
     - SDP 交換:瀏覽器 `POST https://api.openai.com/v1/realtime/calls`,`Content-Type: application/sdp`,`Authorization: Bearer <ephemeral value>`,回應為 SDP answer;資料通道 label `oai-events`。
     - 即時模型 `gpt-realtime-2.1`(另有 `gpt-realtime-2.1-mini`)文件有列;聲音:alloy, ash, ballad, coral, echo, sage, shimmer, verse, marin, cedar(建議 marin/cedar)。
     - `turn_detection`:`{type:"semantic_vad", eagerness:"auto"|"low"|"high", create_response, interrupt_response}`(放在 `session.audio.input`)。
     - `audio.input.transcription.model` 可用:`whisper-1`、`gpt-transcribe`、`gpt-4o-transcribe-diarize`、`gpt-realtime-whisper`;串流轉寫建議 `gpt-live-transcribe`(但它不支援 VAD,屬 `type:"transcription"` 工作階段)。語音對話工作階段建議用 `gpt-transcribe`——**待實測**。
     - 事件:`conversation.item.input_audio_transcription.completed`(含 `item_id`、`transcript`;不同回合可能亂序,用 `item_id` 對應)、`response.output_audio_transcript.done`、`input_audio_buffer.speech_started/stopped`、`conversation.item.create`、`response.create`、`output_audio_buffer.clear`(僅 WebRTC/SIP)皆有文件。
     - `conversation.item.create` 允許 `role:"system"`,但只支援 `input_text` 內容。
     - 函式呼叫結果:送 `{type:"conversation.item.create", item:{type:"function_call_output", call_id, output:"<字串>"}}`,再送 `{type:"response.create"}`;`function_call` 項目出現在 `response.done`(含 `name`、`call_id`、`arguments` 字串)。
     - 備課(Responses API):`text.format = {type:"json_schema", name, strict:true, schema}`,讀 `response.output_text`;須處理 `incomplete`/refusal。目前最便宜的視覺模型 `gpt-6-luna`($0.10/$0.50 每百萬 token),次之 `gpt-6.1-terra`;所有最新模型皆支援圖片輸入。
   - **文件未能確認(不臆測)**:`output_audio_buffer.started/stopped`、`response.function_call_arguments.done`(文件只見 `.delta`)、`tools` 的 function 工具欄位形狀(依 Realtime 慣例 `{type:"function",name,description,parameters}`,待實測)、`session.update` 中途能否換 model/voice(文件未說)。實作 Task 4/7 時以 `response.done` 取 function_call 為保底。
   - 來源:https://developers.openai.com/api/docs/guides/realtime-webrtc 、 https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create 、 https://developers.openai.com/api/reference/resources/realtime 、 https://developers.openai.com/api/docs/guides/realtime-conversations 、 https://developers.openai.com/api/docs/guides/realtime-vad 、 https://developers.openai.com/api/docs/guides/realtime-transcription 、 https://developers.openai.com/api/docs/guides/structured-outputs 、 https://developers.openai.com/api/docs/models
2. ~~**Supabase RLS**~~ 已完成(2026-11-28):政策 `ollie own-folder rw (firebase tpa)` 的允許資料夾清單已加入 `speaking-lessons`,其餘條件(第二層 = `auth.jwt()->>'sub'`)不變。
3. ~~**Supabase 容量**~~ 已確認(2026-11-28):目前只用 11.6 MB;bucket 無單檔大小或 MIME 限制。全部 228 份上傳約 0.3–0.5 GB,在免費方案 1 GB 內。

## 留給實作者

- PDF 渲染與文字抽取的細節(沿用專案現有 pdf.js worker),送給備課 API 的圖片解析度與張數。
- 備課用哪個看圖模型、prompt 與 JSON schema 細節。
- 「示範正確說法」的標記方式:課後用一般模型分析逐字稿,或對話中以工具呼叫標記。
- 老師聲音的預設選擇,以及設定頁是否加入切換。
- 斷線重連、備課中斷後重試的細節。
- 元件拆分、hooks 命名、測試範圍(遵守專案慣例:Vitest + jsdom,後端路由比照 `translate/route.test.ts`)。
