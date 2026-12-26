# 3D 夥伴驗收

從遊戲大廳開啟 `/games/cottage`。目前入口是[3D 夥伴](../src/components/LittleGames/cinnamoroll-companion/CompanionPage.tsx)，舊 Cloud Cottage 的流程和存檔格式不適用。

## 互動與存檔

- 點頭部或使用動作按鈕摸頭，拖曳旋轉。確認拖曳不會誤觸摸頭，鍵盤可以操作，減少動態效果時仍有回饋。
- 試穿只改本機畫面。離開面板後確認未購買的配件不會寫入存檔，訪客不能購買。
- 已登入時測試餘額不足、重複點擊、跨分頁購買及失敗重試。核對共用代幣只扣一次，裝備均為已擁有的配件。
- 執行 `npm test -- src/components/LittleGames/cinnamoroll-companion`。發布前另以實機驗證觸控、Safari 與行動裝置效能，保留[模型署名](../src/assets/games/cinnamoroll-companion/cinnamoroll.LICENSE.txt)。

## 權限與價格

[交易程式](../src/components/LittleGames/cinnamoroll-companion/companionWardrobeStorage.ts)使用 `gameProgress/{uid}` 餘額及其 `littleGames/companionWardrobe` 文件。[商品目錄](../src/components/LittleGames/cinnamoroll-companion/logic/outfit.ts)變更時，同步檢查[規則草稿](../companion-wardrobe-firestore-rules.fragment)。

目前 [firestore.rules](../firestore.rules) 允許擁有者寫入該子樹。草稿未整合，不能把前端交易檢查當成伺服器端的扣款保證。更動規則時用 `npm run test:rules` 驗證實際生效的規則。
