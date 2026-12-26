# turn-timer 專案交接

> 狀態：**已完成本機交付與驗收，待 GH 發布員統一建倉發布**（本對話嚴守單線解耦原則，未執行 `gh repo create`、`git push` 或等待 `gh-throttle.mjs` 冷卻）。

## 目標與使用情境

- **產品名稱**：Turn Timer／輪流計時器（slug: `turn-timer`）
- **地區分類**：通用型工具（非硬地區限定，公開清單不加 `data-region`）
- **解決痛點**：補足雙人象棋鐘無法應付 3–8 人桌遊、辯論、會議輪流發言與共用設備的痛點。
- **公開清單建議介紹（供 PR／`webApps` 參考）**：
  - 繁中：「2–8 人共用的離線輪流計時器：支援每人總時間池加秒與單回合固定倒數，單手大觸控區切下一位、最後 10 秒提示與耗時統計。」
  - 英文：`"Offline turn timer for 2–8 players with time pool + increment or fixed turn countdown, huge tap pad, 10s cues, and session stats."`

## 使用者已確認的偏好、專案例外及原因

- 首版標記為 **`v001 · Beta`**（`version.js` 嚴守 `const RELEASE = 'v001';`，頁首顯示 `v001 · Beta · by TaiOne`）。
- 嚴守 `webapp-kit/docs/TASTE.md`：明快低彩度實體工具美學、零 emoji 按鈕（全手寫線條 SVG）、等寬數字 `tabular-nums` 防抖動、80/20 主頁克制、手機單手大拇指熱區、100% 本機零上傳。
- 依 **R053 分享二分原則**：純共用設備即時工具，主頁不放分享按鈕，統一收進「？」說明頁頂端。
- 全站統一許願箱連結：位於「？」說明頁底部，精確前綴 `https://peterkuo.github.io/webApps/feedback/?app=turn-timer&v=v001&lang=...`，並於 `tools/verify.mjs` 與 `tools/history.mjs` 僅放行該前綴。
- **多語系狀態**：首版介面即已完成全 18 語系（含 `ar` RTL 與 `de` 長字串排版檢查）及完整 18 語系 `tools/directory-names.json`。

## 檔案分工、資料保存、版本與快取機制

- `index.html`：語意化三態畫面（`#setupView`、`#playView`、`#doneView`）、`#statsDialog`、`#helpDialog`、`#toast`（`popover="manual"`，R098）。
- `style.css`：暖紙低彩度設計系統、8 組礦物色帶、安全區頂部間距、響應式桌機／手機直橫向／RTL、`prefers-reduced-motion`。
- `timer-core.js`：純邏輯狀態機與計時計算（無 DOM／網路／儲存依賴），支援 `pool`（含每回合加秒）與 `turn`（單回合重置累計總耗時）、牆上時間防漂移、超時計數、提示音去重、安全序列化與還原。
- `app.js`：介面綁定、Web Audio API 溫和提示音合成（`suspend()`／`close()` 回收）、Wake Lock 選用支援、背景分頁輕量音訊輪詢、`localStorage`（`turn-timer.prefs` / `turn-timer.session` / `turn-timer.language`）容錯存取。重新整理時進行中場次自動凍結為 `paused`，防止無預期扣秒。
- `locales.js`：全 18 語系介面與說明字典。
- `site.js`：已對齊 `canApplyUpdate()`（僅 `!session || session.phase === 'finished'` 可自動重載）與 `#helpDialog?.open` 判斷；正式站 GoatCounter 固定路徑 `/turn-timer/`。
- `sw.js`：已收錄 `./timer-core.js`，維持瀏覽器／獨立安裝版雙快取隔離。
- `version.js`：`const RELEASE = 'v001';`（頁首顯示 `v001 · Beta`）。

## 單檔離線版產生與驗收、授權和素材來源

- 執行 `node tools/prepare-preview.mjs` 產生 `offline.html`（內嵌 `timer-core.js`、`app.js`、`locales.js`、`style.css`、`version.js` 與 MIT 授權，保留許願箱連結白名單）。
- 主圖示 `icons/app-180.png`、`192`、`512` 由 `tools/icons.mjs` 3x 反鋸齒程式生成（分段計時圓盤），零外部素材。
- 詳見 `docs/RIGHTS.md`。

## 本次更新的通用偏好與範本同步狀態

- 2026-12-26 開工前已查閱 `../AGENTS.md`、`../webapp-kit/AGENTS.md`、`../webapp-kit/publishing.md`、`../webapp-kit/docs/TASTE.md`、`../webapp-kit/languages.md`、`../webapp-kit/docs/LOCKING.md`。
- 以 `webapp-kit/tools/new.mjs turn-timer` 初始化並保留 `.webapp-kit` 與 `docs/WEBAPP-RULES.md`。

## 共用測試清單與 GitHub 公開目錄狀態

- **Local 測試清單**：已執行 `node C:\projects\webApp\webapp-kit\tools\catalog.mjs --add turn-timer "輪流計時器"` 登記完成（exit code 0）。
- **公開目錄 18 語系名稱（`tools/directory-names.json`）**：已填齊全部 18 語系並通過 `validateDirectoryNames`。
- **GitHub 公開目錄（`webApps`）**：**待 GH 發布員統一建倉、啟用 Pages、線上驗收並投遞 `directory-queue`（Beta 標籤同步）**。

## 本機預覽、測試、建置及發布指令

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

共用庫檢查：
```sh
node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs turn-timer --strict
node C:\projects\webApp\webapp-kit\tools\stability-smoke.mjs turn-timer --wait 180
```

## GitHub 儲存庫、分支、Pages 來源、正式網址（待 GH 發布員建立）

- 預計儲存庫：`peterkuo/turn-timer`（公開，無 `web` 前綴）
- 分支與來源：`main` 根目錄
- 預計正式網址：`https://peterkuo.github.io/turn-timer/`
- 建議英文 About：`Offline multi-player turn timer (2–8 players) for board games, debates, and meetings — time pool with increment or per-turn countdown.`
- 目前遠端狀態：**尚未建立遠端、尚未推送**（本機 `main` 工作區乾淨）。

## 統計、搜尋驗證及索引狀態

- GoatCounter：已在 `site.js` 設定端點 `https://taione.goatcounter.com/count?p=/turn-timer/&t=turn-timer`，單元測試驗證本機、離線、iframe 與私人參數皆不計數。後台收件待正式站上線後獨立查核。
- Google Search Console／Sitemap：待正式建倉上線與 `webApps` 收錄後由 R044 流程同步。

## 已測項目與結果、實機待測項目

- **已通過自動化與無頭瀏覽器驗證（2026-12-26）**：
  - `node tools/prepare-preview.mjs` → `Preview v001`（PASS）
  - `node --test tools/verify.mjs` → **21/21 PASS**（含 18 語、許願箱白名單、`directory-names.json`、SW 雙快取、GoatCounter 隔離、孤兒控件、`timer-core.js` 模式／加秒／略過／超時／提示音去重／序列化測試）
  - `stability-lint.mjs turn-timer --strict` → **PASS: 0 error(s), 0 warn(s)**
  - `stability-smoke.mjs turn-timer`（走 `concurrency-gate.mjs`）→ **PASS: 5/5 gates**（clean-load、corrupt-storage、3 viewports overflow、offline-mode、rapid-clicks）
  - 專案 E2E 無頭 Edge 驗證（走 `concurrency-gate.mjs`）→ **PASS: 0 console/page/HTTP error**，涵蓋 setup→play→next→pause→resume不誤跳→reload還原paused→stats彈窗與雙擊確認→done結算表→replay/back、桌面 `1280×800`、手機直向 `390×844`、手機橫向 `844×390`、`de` 最長字、`ar` RTL、`zh-TW` 全可見控件 `elementFromPoint` 中心點 Hit-Test 與 ≥44px 觸控尺寸、`file://` 實開 `offline.html` 互動與許願箱連結檢查。
  - `icons/app-192.png` 已以圖片檢視確認分段計時盤外觀清晰。
- **待實機驗證（不影響本機 Beta 交付）**：
  - iPhone/iPad Safari 與 Android Chrome 實機安全區頂端間距、鎖屏／切換 App 後音效與 Wake Lock 行為、加入主畫面圖示名稱與離線啟動。
  - Beta 轉正式版前，依 `webapp-kit/docs/PERSONA-QA.md` 補做 5 角色黑盒假人驗貨。

## 已知限制與下一步

- iOS Safari 在部分背景狀態下會暫停 Web Audio 與計時器，回到前景時本工具以牆上時間（`Date.now()`）立即校正顯示，無累積誤差。
- **下一步**：由常駐窗口「**GH 發布員**」接手執行建倉（`peterkuo/turn-timer`）、推送 `main`、啟用 Pages、線上驗收與投遞 `directory-queue`（標註 `Beta`）。

## GitHub 發布紀錄（GH 發布員）
- **發布時間**：2026-12-26T16:04:49.144Z
- **GitHub 儲存庫**：https://github.com/peterkuo/turn-timer（Public，分支 `main`）
- **Pages 來源**：`main` 根目錄（`/`）
- **正式網址**：https://peterkuo.github.io/turn-timer/
- **發布版號**：v001
- **公關佇列**：已透過 `publish-app.mjs turn-timer --sync --queue` 投遞至 `webApps` 待合批收錄。
