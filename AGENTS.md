# turn-timer 專案規則

此為獨立的 GitHub Pages 純靜態 Web App（通用型工具，非硬地區限定，無 `data-region`）。先讀相鄰的 `../webapp-kit/AGENTS.md` 及其共用章節。無法存取時，讀 [完整規則快照](docs/WEBAPP-RULES.md)。用繁體中文溝通。

- 每次施工依固定順序查本專案 `README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`（先讀完第一、二層，絕不擅改真人原話與憲法）、`docs/RIGHTS.md` 與 Git 工作區。
- 預設嚴格隔離不讀其他專案。保留既有修改。
- App 交付內容修改後執行 `node tools/prepare-preview.mjs`、`node --test tools/verify.mjs` 並確認 `offline.html` 同步。

## 本專案特有需求與決策

- **產品定位**：補足雙人象棋鐘無法應付 3–8 人桌遊、辯論、會議輪流發言與共用設備的痛點。
- **Beta 標記**：首版為 `v001 · Beta`（`version.js` 嚴守 `const RELEASE = 'v001';`，頁首顯示 `v001 · Beta · by TaiOne`）。
- **分享二分（R053）**：純共用設備即時工具，主頁不放分享按鈕，統一收進「？」說明頁頂端。
- **許願箱連結**：位於「？」說明頁底部，精確前綴 `https://peterkuo.github.io/webApps/feedback/?app=turn-timer&v=v001&lang=...`，並於 `tools/verify.mjs` 與 `tools/history.mjs` 僅放行該前綴。
- **多語系**：首版介面即完整支援 18 語系（含 `ar` RTL）並填妥 `tools/directory-names.json`。
- **儲存隔離**：`localStorage` 僅直接呼叫 `.getItem` / `.setItem` / `.removeItem`（皆包在 `try/catch`），不使用 `localStorage.clear()`，以相容 `tools/history.mjs` 封存隔離改寫。
