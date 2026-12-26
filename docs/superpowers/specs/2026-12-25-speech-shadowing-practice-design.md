# 演講跟讀驗收與後續工作

[跟讀畫面](../../../src/components/SentencePractice/ShadowingPractice.tsx)與[單句流程](../../../src/hooks/useShadowingTurn.ts)負責播放示範、錄音、回放及取得 AI 建議。音訊格式、權限與上限見 [API 說明](../../../server/README.md)。

## 進入第二階段前

須由使用者確認真人試讀結果。請 Ollie 各錄一句故意念錯、語調平板和表現良好的句子。檢查教練能否指出錯誤、避免硬挑毛病、語氣是否適合孩子，並記錄等待時間，目標 10 秒內。合成語音與自動測試不能代替這次確認。

另在 iPad Safari 檢查麥克風授權、拒絕授權、音訊解碼及重錄。測試音訊不清楚、API 失敗重試、切換句子與關閉畫面後的清理。

## 確認後才實作的範圍

- 每次錄音建立一筆 `users/{uid}/shadowingAttempts/{attemptId}`，保留當時句子、講稿與句子 ID、時長、建立時間、音檔路徑及回饋。依講稿查詢，在前端分組排序。
- 錄音放在私人 bucket 的 `speech-practice/{uid}/shadowing/{speechId}/`。分開處理上傳與 AI 失敗，允許重試並支援歷史回放、接續進度。
- 刪除紀錄、句子或講稿時清理對應資料和音檔。修改句子保留舊文字，複製講稿不複製歷史。
- 更動 Firebase 設定、規則、索引或部署前先確認。完整驗收與失敗處理見[歷史索引](../../history.md)中的原始規格。
