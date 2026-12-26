# Ollie Reader Desktop

選用的 macOS 選單列程式。PySide6 管理 FastAPI sidecar，預設監聽 `127.0.0.1:8765`。Web 預設連接[獨立 API](../server/README.md)，不會自動切到 sidecar。

## 開發與測試

需要 uv，執行環境為 Python 3.10 以上，打包使用 3.11 以上。以下從專案根目錄執行。

```sh
make desktop-setup
make desktop-run
```

只開 API 時改用 `make desktop-serve`。自訂埠可執行 `uv run --directory desktop python main.py --serve --port 8877`。本機可查看 [API 文件](http://127.0.0.1:8765/docs)或用 `curl -fsS http://127.0.0.1:8765/api/version` 確認 `engine` 是 `local-sidecar`。

- 完整測試用 `make desktop-test`。單檔範例為 `uv run --directory desktop python -m pytest tests/test_app.py -q`。
- 托盤預設開啟本機 5173 的 Web 開發站，可用 `OLLIE_WEB_APP_URL` 覆寫。另開終端機按[根目錄說明](../README.md)啟動 Web。
- 托盤只保留一個實例，會接管已在執行的 sidecar。開機自啟只啟動服務。排錯時先查版本、埠及系統暫存目錄的 `ollie-reader-sidecar.log`。

## 服務與模型

TTS 以 JSON 傳入 `text`、選填 `speed` 和 `voice`。路由見 [app.py](server/app.py)，預設值與允許來源見 [config.py](server/config.py)。

| 引擎 | 端點 | 執行需求 |
| --- | --- | --- |
| Piper | POST `/api/tts` | 本機 WAV，`voice` 是 speaker ID。模型位置用 `PIPER_MODEL_PATH` 覆寫 |
| Kokoro | POST `/api/ktts` | 本機 WAV，支援 `KOKORO_MODEL_PATH`、`KOKORO_VOICES_PATH`、`KOKORO_DEFAULT_VOICE`、`KOKORO_LANG` |
| Edge | POST `/api/etts` | 需網路，輸出 MP3。用 `EDGE_TTS_VOICE` 選聲音，上游拒絕時檢查 edge-tts 版本 |

`GET /api/tts/voices` 用 `engine=piper`、`kokoro` 或 `edge` 查清單。從原始碼啟動會在背景補下載缺少的模型，可查 `GET /api/models/status`。打包版不會下載。執行 `make desktop-models` 可預先下載並校驗[清單](server/model_download.py)中的四個檔案。

`GET /api/oikid/booking-records` 使用設定視窗寫入系統 Keychain 的帳密，服務名稱為 `ollie-reader-oikid`。這與雲端 API 的共用帳號分開。

**僅限本機使用。** Sidecar 沒有 API 登入驗證。`GET /api/fetch-url` 會把回應讀入記憶體，沒有雲端版的私有網路過濾和大小限制，只能抓可信任的 URL。保持 loopback 綁定。`OLLIE_CORS_ORIGINS` 可追加明確來源，CORS 無法限制非瀏覽器用戶端。

## 打包與發布

正式目標為 macOS 12 以上、Apple Silicon。使用 arm64 Mac 和 arm64 Python，腳本不強制架構。版本須同步更新 [pyproject.toml](pyproject.toml) 和 [server/config.py](server/config.py)。

1. **本機建置**　依序執行 `make desktop-models`、`make desktop-icon`、`make desktop-package`、`make desktop-verify`。產物為 `desktop/dist/ollie-reader.app`。需要排除 PyInstaller 快取時改用 `make desktop-package-clean`。
2. **發布前檢查**　確認工作樹乾淨、模型完整、第三方授權隨附。安裝 Xcode Command Line Tools。只在根目錄受 Git 忽略的 `.env.package` 設定 `APPLE_ID`、`APPLE_TEAM_ID`、`APPLE_APP_PASSWORD`、`APPLE_CERTIFICATE_PASSWORD` 及 Base64 編碼的 Developer ID Application 憑證 `APPLE_CERTIFICATE`。憑證和環境檔不得入包或提交。
3. **簽署與公證**　`make desktop-dmg` 會重建、掃描、簽署、送 Apple 公證並 staple。核對 `desktop/dist/ollie-reader-<version>.dmg`、`.dmg.sha256` 和 `.dmg.commit`。[靜態掃描](release/verify_bundle.py)有檔案格式與大小限制，仍須檢查實際包裝內容。
4. **對外發布**　僅在確定要發布時執行 `make desktop-release`。它會重新執行 DMG 流程並以已登入的 `gh` 建立 `desktop-v<version>`。來源 commit 須已推至 origin，既有標籤須指向同一 commit，既有 release 不會被覆寫。

細節見[打包腳本](release/package_macos.sh)與[發布腳本](release/release_github.sh)。
