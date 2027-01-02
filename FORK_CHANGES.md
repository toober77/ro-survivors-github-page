# Fork 自訂修改說明（FORK_CHANGES）

這份文件記錄 HY 的 fork 相對於上游額外加了什麼、改了哪些檔案，方便其他人或 AI agent 接手時快速了解。

## 1. 概覽與原則

| 項目 | 內容 |
| --- | --- |
| 上游 repo | `Unknown-ai-game/ro-survivors-github-page`（remote 名稱 `upstream`，分支 `main`） |
| 本 fork | `toober77/ro-survivors-github-page`（remote 名稱 `origin`，分支 `main`） |
| 部署 | 推送到 `origin/main` 後，由 GitHub Actions workflow `Deploy RO Survivors to GitHub Pages`（`.github/workflows/pages.yml`）自動部署到 <https://toober77.github.io/ro-survivors-github-page/> |
| 遊戲資料夾 | `ro-survivors-frontend-2026-12-02/` |
| Auto Sync | **刻意停用**。上游的 `.github/workflows/auto-sync.yml` 原本會自動合併上游，HY 已在 GitHub 上手動停用（`disabled_manually`）。上游更新由 HY 決定後才手動合併，**不要重新啟用**。 |

原則：

- **不要直接修改 `build/` 裡的檔案**（例如 `ro-survivors-frontend-2026-12-02/build/main-*.js`）。上游每次發版幾乎都會重新打包這些檔案，改了每次合併都會衝突。自訂功能一律用獨立檔案，或只在上游檔案裡加最少的幾行。
- 不要 force-push。
- 合併或修改後，所有測試通過才能推送 `main`。
- 合併上游時指定已檢查過的 commit，不要順手帶進還沒看過的新 commit。

## 2. 版號規則

格式：`<上游版本>+hy.<N>`

- 目前版本：`2.18.1+hy.1`（上游 2.18.1 ＋ fork 第 1 次修改）。
- 在同一個上游版本上再做一次 fork 修改時，N 加 1，例如 `1.6.0+hy.2`。
- 合併新的上游版本時，N 從 1 重新算，例如上游升到 1.6.1 就變成 `1.6.1+hy.1`。
- 如果只是合併上游、fork 本身沒有新修改，仍然用 `+hy.1`，讓版號和上一版不同。

為什麼用 `+`：

- `+` 後面是 SemVer 的 build metadata，不會像 `-` 預先發布版那樣被排在 `1.6.0` 之前，也不會和上游可能出現的四段式版號搞混。
- 一眼就能看出上游基底和 fork 的修改次數。

更新通知的運作方式：

- `scripts/precache.py` 會把 `ro-survivors-frontend-2026-12-02/release.json` 的 `"version"` 寫進部署時產生的 `sw.js`（`const RELEASE = ...`）。
- 遊戲只比較版本字串是否相同（`e === t`），沒有解析版號格式，所以 `+hy.N` 可以正常運作。
- 只要 `release.json` 的 `"version"` 字串有變，玩家就會看到「有新版本」的通知。因此每次 fork 修改都要更新版號。
- 版本字串也會顯示在首頁「今日更新」和「最新消息」裡。已用瀏覽器測試確認 `1.6.0+hy.1` 顯示正常。

## 3. 自訂功能清單

### 3.1 雲端存檔（GitHub Gist）

- 在角色選擇畫面的存檔區新增三個按鈕：「上傳到雲端」、「從雲端下載」、「雲端設定」。
- 使用只有 `gist` 權限的 GitHub token，token 只存在該裝置的瀏覽器（localStorage 鍵 `ro-survivors.cloud-token.v1`，記住的 Gist id 存在 `ro-survivors.cloud-gist.v1`）。
- 存檔存在使用者帳號下的 secret Gist，檔名 `ro-survivors-save.json`。
- 上傳到雲端時，按鈕顯示旋轉 spinner 與進度條動畫並鎖定避免重複點擊，上傳視窗也會顯示進度條直到完成。
- 從雲端下載時改為**單次確認直接覆蓋**（不提示本機備份，無第二層確認）；從檔案「匯入存檔」時仍然一律先備份。
- 進入遊戲城鎮畫面（`#lobby-ui`）後，若已設定 Gist token，右上角會自動顯示 `Restore` 按鈕（由獨立檔案 `save-cloud-ui.js` 動態注入 DOM 與 CSS，不修改 `index.html` 與 `standalone-content.css`，首頁零額外請求）。點擊後會先抓取雲端存檔並顯示**雲端存檔時間**與角色清單，確認後直接覆蓋並自動重新進入當前角色。

### 3.2 啟動載入優化（素材下載自動重試與並發限制）

- 背景：上游在 GitHub Pages 上啟動時會同時發出大量素材請求，而且本機以外的環境不限制同時下載數（程式裡是 `location.hostname==="127.0.0.1"?DA(8):...`）。只要有一個 JSON 請求遇到網路錯誤或暫時性的 5xx，整個載入就會失敗，出現「無法載入」。
- 做法：新增獨立檔案 `fetch-retry.js`，在 `index.html` 裡、遊戲主程式之前用一般 `<script>` 載入，先包住 `window.fetch`。
- 只處理同源、位於 `./assets/` 底下的 GET/HEAD 請求：
  - 同時最多 12 個素材下載，其餘排隊。
  - 遇到網路錯誤或 HTTP 429/500/502/503/504 時最多重試 4 次，間隔約 300、700、1500、3000 ms，並加上 ±20% 的隨機抖動。
  - 404 和其他 4xx 不重試；被中止（abort）的請求不重試。
- `api.github.com`、`gist.githubusercontent.com`、`release.json`、POST 等其他請求完全不經過處理，直接交給原本的 `fetch`。
- 沒有修改 `build/`。

### 3.3 本 fork 新增的檔案（上游沒有，合併時不會衝突）

| 檔案 | 用途 |
| --- | --- |
| `ro-survivors-frontend-2026-12-02/save-cloud.js` | 雲端存檔的 Gist API 邏輯 |
| `ro-survivors-frontend-2026-12-02/save-cloud-ui.js` | 雲端存檔載入轉圈／進度條樣式與遊戲城鎮右上角 `Restore` 按鈕（延遲載入，動態注入 DOM 與 CSS） |
| `ro-survivors-frontend-2026-12-02/fetch-retry.js` | 素材下載的自動重試與並發限制 |
| `tests/save-cloud.test.mjs` | 雲端存檔單元測試 |
| `tests/save-cloud-browser.mjs` | 雲端存檔瀏覽器測試 |
| `tests/fetch-retry.test.mjs` | `fetch-retry.js` 單元測試 |
| `FORK_CHANGES.md` | 本文件（在 repo 根目錄，不在遊戲資料夾內，不影響 precache 或測試） |

### 3.4 本 fork 修改過的上游檔案（合併時可能需要留意）

| 檔案 | 修改內容 |
| --- | --- |
| `ro-survivors-frontend-2026-12-02/index.html` | (1) 在 `#save-transfer-actions` 裡、`#save-import` 按鈕後面、上游 1.7 新增的 `#save-history` 前面加 3 個雲端按鈕：`#save-cloud-upload`、`#save-cloud-download`、`#save-cloud-settings`。(2) 在 `<head>` 中所有遊戲 `<script type="module">`（上游 2.1 起先是 `./standalone-phone.js`，再來是 `./build/main-*.js`）之前加註解和**內嵌**的 `<script data-fork="fetch-retry">…</script>`，內容與 `fetch-retry.js` 完全相同（`tests/fetch-retry.test.mjs` 會比對）。2.2.0 起改成內嵌，是因為上游首頁請求數上限是 125，上游本身已用到 124–125，多一個 `fetch-retry.js` 請求就會超過。注意：上游重新打包後主程式檔名的 hash 會變，這一行要維持在主程式 `<script>` 之前。(3) 上游 2.0 起 `<head>` 裡有一批自動產生的 `<link data-startup-module rel="modulepreload" ...>`（由 `scripts/build-startup-packs.mjs` 的 `startupModules` 依 import 關係算出，`tests/entry-media.test.mjs` 會檢查完全一致）。因為 `save-transfer.js` 會 import `save-cloud.js`，fork 在 `save-code-ui.js` 之前手動加了 `./save-cloud.js` 那一行；之後若上游重新產生這批 link，要確認這行仍在（或直接跑 `npm test` 看這個測試）。 | 
| `ro-survivors-frontend-2026-12-02/save-transfer.js` | 開頭 `import {CloudError, cloudMessages, createCloudSave, tokenHelpUrl} from "./save-cloud.js";`；`installSaveTransfer` 多一個 `cloud` 參數；`importSave` 同時支援上游的還原模式與 fork 的 `{backup: false, title}`（不備份時連存檔紀錄也跳過）；`preview` 第三個參數同時支援上游的還原旗標與 fork 的雲端預覽物件和額外按鈕；新增雲端上傳、下載、設定、token 處理等函式，以及「直接匯入（不備份）」（`noBackupLabel`）。檔案「匯入存檔」的行為不變。 | 2.2.0 起不再靜態 `import` `save-cloud.js`，改成第一次按 Gist 雲端按鈕時才 `import("./save-cloud.js")`（一樣是為了首頁請求數上限）；`installSaveTransfer` 的參數同時保留 fork 的 `cloud` 和上游 2.1 新增的 `setPlayBlocked, checkpointRun, friendGame`；備份流程改用上游的 `applySave`，只有「直接匯入（不備份）」直接呼叫 `replaceProgress`。
| `ro-survivors-frontend-2026-12-02/standalone-content.css` | 新增 `.ro-btn.save-danger` 樣式（不備份直接匯入的紅色按鈕）。 |
| `serve_local.py` | CSP 的 `connect-src` 加上 `https://api.github.com https://gist.githubusercontent.com`（只影響本機伺服器）。 |
| `package.json` | 新增 script `"test:cloud"`。 |
| `ro-survivors-frontend-2026-12-02/release.json` | `"version"` 改成 fork 版號（例如 `1.6.0+hy.1`），並在 `"changes"` 最前面加上 `[自訂]` 開頭的說明。上游每次發版都會改這個檔案，**合併後要重新套用 fork 版號**。 |
| `README.md` | 在存檔說明段落加一條「雲端存檔（GitHub Gist）」說明。 |
| `ro-survivors-frontend-2026-12-02/release-translations.json` | 上游 2.10+ 將多語更新說明獨立成此檔。fork 將當期上游版號鍵改為 fork 版號（例如 `2.14.1+hy.1`），並在 `en`、`es`、`pt-BR`、`ja` 最前面加上對應的 fork 說明。 |
| `tests/standalone-pt-br.test.mjs` | 上游 2.7／2.8 的測試。fork 做了最小調整，讓它接受 fork 版號 `+hy.N` 和 `[自訂]` 說明（見 3.5）。 |
| `tests/standalone-news.test.mjs` | 最小放寬：略過 `[自訂]` 行的多語標籤檢查。 |
| `tests/guide.test.mjs` | 最小放寬：查詢圖書館員更新紀錄時去掉版號的 `+hy.N` 後綴。 |
| `tests/startup-browser.mjs` | 最小放寬：首頁解碼位元組上限由 `9_150_000` 放寬至 `9_230_000`（+30 KB，反映內嵌 `fetch-retry.js`、`save-transfer.js` Gist hook 與自訂更新說明的固定體積；上游本身已達 9,142,371）。 |
| `tests/startup-recovery-browser.mjs` | 上游 2.0 的測試。fork 在 `verifyBattleRecovery` 加了一段 `addInitScript`：攔截 `window.fetch` 的設定，如果遊戲裝上 fork 的重試包裝（帶 `__roOriginalFetch`），就改回原本的 `fetch`。原因是這個測試要故意讓素材請求失敗 2 次來檢查遊戲自己的錯誤對話框，而 fork 的自動重試會把這些失敗吃掉。2.2.0 把 `fetch-retry.js` 改成內嵌後，原本「把 `fetch-retry.js` 換成空檔」的做法失效，所以改成這個做法。 |

### 3.5 上游 2.8 新增的巴西葡萄牙文更新說明與 fork 版號

- 上游 2.7／2.8 在 `release.json` 加上 `translations["pt-BR"]`，內容和 `changes` 逐行對應。fork 在 `changes` 最前面加了 `[自訂]` 行，所以也要在 `translations["pt-BR"]` 最前面加一行對應的葡萄牙文 `[Personalizado] …`，否則葡萄牙文說明會錯位一行，最後一行退回中文。
- 上游測試 `tests/standalone-pt-br.test.mjs` 會檢查翻譯行數和標籤，並用 `version === "2.8.0"` 找目前版本。fork 做了最小調整：`[自訂]` 行不檢查巴西標籤（仍檢查沒有中文）、找版本時接受 `2.8.0+hy.N`、計算上游翻譯行數時略過 `[Personalizado]` 行。之後合併時，如果上游改了這個測試，要保留這幾處調整。

查看目前 fork 和上游的差異：

```bash
git diff <上游 commit> HEAD --stat
```

## 4. 合併上游與驗證清單

1. 確認工作區乾淨，並更新遠端：
   ```bash
   git status
   git checkout main
   git fetch origin
   git fetch upstream main
   ```
2. 確認 `main` 和 `origin/main` 一致，並查看上游要合併的 commit：
   ```bash
   git rev-parse --short main origin/main
   git log --oneline main..upstream/main
   ```
3. 合併指定的上游 commit（不要用 `upstream/main`，以免帶進沒檢查過的新 commit）：
   ```bash
   git merge --no-ff <上游 commit> -m "Merge upstream <版本> into fork"
   ```
4. 有衝突時，保留雙方的修改：上游的新內容，加上第 3.4 節列出的 fork 修改。特別檢查：
   - `index.html`：3 個雲端按鈕，以及在主程式之前載入的 `fetch-retry.js`。如果上游改了主程式檔名，確認 `<script src="./fetch-retry.js">` 仍在它前面。
   - `save-transfer.js`：雲端功能和「直接匯入（不備份）」。
   - `release.json`：改成新的 fork 版號（新上游版本 `+hy.1`），並保留 `[自訂]` 說明。
   - `package.json`：保留 `test:cloud`。
5. 執行所有測試（在 repo 根目錄）：
   ```bash
   npm test
   npm run test:cloud
   node --test tests/fetch-retry.test.mjs
   npm run check:light
   npm run test:splash    # 選擇性：確認版號在首頁正常顯示
   npm run test:update    # 選擇性：確認更新通知
   ```
6. 全部通過才提交並推送（不要 force-push）：
   ```bash
   git add -A
   git commit -m "..."
   git push origin main
   ```
7. 部署後驗證：
   ```bash
   gh run list -R toober77/ro-survivors-github-page --limit 3
   curl -s https://toober77.github.io/ro-survivors-github-page/release.json | head -3
   curl -s -o /dev/null -w '%{http_code}\n' https://toober77.github.io/ro-survivors-github-page/fetch-retry.js
   curl -s https://toober77.github.io/ro-survivors-github-page/ | grep -E 'fetch-retry|save-cloud-upload'
   gh workflow list -R toober77/ro-survivors-github-page --all   # 確認 Auto Sync 仍是 disabled_manually
   ```
   GitHub Pages 有 CDN 快取，剛部署完可能要等一兩分鐘才會看到新內容。玩家的瀏覽器有離線快取，通常要重新整理兩次才會換到新版。

## 5. 合併紀錄

| 日期 | 上游版本 | 說明 |
| --- | --- | --- |
| 2026-12-12 | 1.6.0 | 合併上游 1.6.0（`edf7052`），加入 `fetch-retry.js` 與 fork 版號（`a48e223`）。 |
| 2026-12-14 | 1.8.1 | 合併上游 1.8.1（`d6c60e2`，含 1.7.0、1.8.0、1.8.1）。衝突檔案：`README.md`、`index.html`、`release.json`、`save-transfer.js`，皆保留雙方修改。上游 1.7 改寫了存檔匯入（備份改寫入「存檔紀錄」），雲端存檔已改接到新流程；「備份並匯入」會先寫入存檔紀錄，「直接匯入（不備份）」連存檔紀錄也跳過。主程式檔名仍是 `build/main-B5fPZH1M.js`（內容有更新），`fetch-retry.js` 仍在它之前載入，素材路徑仍是 `assets/...`。雲端測試 `tests/save-cloud*.mjs` 配合上游新的備份方式調整。 |
| 2026-12-16 | 2.0.0 | 合併上游 2.0.0（`2417e37`，含 1.8.1 之後的研究所遠征、技能寶石、按需載入素材等）。衝突檔案只有 `release.json`（取上游版本再套 fork 版號與 `[自訂]` 行）和 `serve_local.py`（CSP 取上游新的 `connect-src 'self' data: ...`，再補上 `https://api.github.com https://gist.githubusercontent.com`）。`index.html`、`save-transfer.js`、`package.json` 自動合併成功。主程式檔名仍是 `build/main-B5fPZH1M.js`（內容有更新），`fetch-retry.js` 仍在它之前；素材路徑仍是 `assets/...`（新的 `startup-packs.json`、`packs/*.bin` 也在這底下，已實測會被重試）。存檔格式（`format`/`version`）、localStorage 鍵與 `save-transfer.js` 上游都沒變。另外加了 `save-cloud.js` 的 startup preload link，並調整 `tests/startup-recovery-browser.mjs`（見 3.4）。 |
| 2026-12-18 | 2.2.0 | 合併上游 2.2.0（`2284125`，含 2.1.0、2.2.0 與 12/18 00:16 的組隊戰利品結算修正）。衝突檔案：`README.md`（取上游新版存檔說明，補回 Gist 雲端存檔那條）、`index.html`（保留 fork 的 `fetch-retry` 載入，並保留上游新增的 `standalone-phone.js`）、`release.json`（取上游後套 fork 版號與 `[自訂]` 行）、`save-transfer.js`（保留上游 2.1 官方帳號雲端存檔的改動，再接回 Gist 雲端存檔與「直接匯入（不備份）」）。上游 2.1 新增官方「登入／雲端存檔」（按鈕 `#save-cloud`，localStorage 鍵 `ro-survivors.cloud-auth.v1:…`），和 Gist 雲端存檔（`#save-cloud-upload/download/settings`，鍵 `ro-survivors.cloud-token.v1`、`ro-survivors.cloud-gist.v1`）的 ID 與鍵都不衝突；手機版兩者都在頂部「存檔」面板裡。Gist 匯入也會觸發上游的 `ro-local-save-replaced`，登入官方帳號時官方雲端同步會把它當成一次匯入，要求玩家決定保留哪一份。為了符合首頁請求數上限 125：`fetch-retry.js` 改為內嵌，`save-cloud.js` 改為按需載入並拿掉它的 `data-startup-module` preload。更新 `tests/fetch-retry.test.mjs`、`tests/startup-recovery-browser.mjs`、`tests/save-cloud-browser.mjs`（按鈕清單多了上游的登入／雲端存檔、好友、公會）。主程式檔名仍是 `build/main-B5fPZH1M.js`，素材路徑仍是 `assets/...`。 |
| 2026-12-20 | 2.4.0 | 合併上游 2.4.0（`6e047ab`，含 2.3.0、2.4.0 與之後的分站登入修正）。衝突檔案：`release.json`（取上游後套 fork 版號與 `[自訂]` 行）、`save-transfer.js`（`installSaveTransfer` 同時保留 fork 的 `cloud` 參數與上游新增的 `pauseProgressSync`；`importSave` 保留 fork 的「直接匯入（不備份）」分支，備份分支改用上游新的 `() => prefix === savePrefix() && isSelecting()` 檢查）。`index.html`、`standalone-content.css`、`package.json`、`README.md` 自動合併成功，fork 的內嵌 `fetch-retry`、3 個 Gist 雲端按鈕等都還在。上游 2.3 把訪客與各帳號進度分開存（`save-slots.js` 的 `savePrefix()`），`save-transfer.js` 的 `readProgress`／`replaceProgress` 會自動加上目前存檔槽的前綴，Gist 雲端存檔透過這兩個函式讀寫，因此上傳、下載的是目前使用中的那份進度，不需另外修改。上游改了檔案匯入的寫法（讀檔後確認存檔槽沒變才預覽），fork 測試 `tests/save-cloud.test.mjs` 的字串比對已配合放寬，仍確認檔案匯入一定會備份。主程式檔名仍是 `build/main-B5fPZH1M.js`，素材路徑仍是 `assets/...`。 |
| 2026-12-22 | 2.6.0 | 合併上游 2.6.0（`8ff255c4`，含 2.5.0、2.6.0）。衝突檔案：`index.html`（上游在同一個位置新增內嵌的啟動載入看門狗 `window.roBoot`；保留 fork 內嵌的 `fetch-retry` 並補上它的 `</script>`，接著放上游的 `roBoot` 腳本，兩者都在 `standalone-phone.js` 與主程式之前）、`release.json`（取上游後套 fork 版號與 `[自訂]` 行）、`save-transfer.js`（`importSave` 保留 fork 的 `{backup: false}` 選項與標題覆寫，備份分支改用上游新的 `await applySave(...)` 與 `replacementError`）。上游 2.5 把本機進度從 localStorage 搬到 IndexedDB（`save-storage.js` 的 `progressStorage`），fork 的「直接匯入（不備份）」改為 `await replaceProgress(progressStorage, previous, save.data, stillCurrent)`，Gist「上傳到雲端」改讀 `readProgress(progressStorage)`，否則會讀寫到已搬走的舊 localStorage。fork 瀏覽器測試 `tests/save-cloud-browser.mjs` 原本直接讀寫 localStorage 裡的角色資料，已改成透過 `progressStorage` 讀寫。其他 fork 檔案自動合併成功。 |
| 2026-12-23 | 2.8.0 | 合併上游 2.8.0（`daa21bbf`，含 2.7.0、2.8.0），合併 commit `58e382a0`。衝突檔案只有 `release.json`（取上游後套 fork 版號 `2.8.0+hy.1` 與 `[自訂]` 行）。`index.html`、`save-transfer.js`、`package.json`、`README.md` 自動合併成功，fork 的內嵌 `fetch-retry`、3 個雲端按鈕、Gist 延遲載入、「直接匯入（不備份）」、`serve_local.py` CSP、`test:cloud` 都保留。上游 2.7 改了 `save-storage.js`（寫入失敗時重新開啟 IndexedDB 再試一次，新增 `progressSaved()` 給更新前檢查用）和官方 `cloud-save.js`（進度還沒寫入磁碟前不記錄同步版本），但沒改 `save-transfer.js`，fork 的匯入和 Gist 程式透過 `progressStorage` 讀寫，自動受惠於寫入重試，不需調整。上游把首頁請求數上限從 127 提高到 130，fork 實測 130/130。上游新增巴西葡萄牙文更新說明，`npm test` 有 2 個 `tests/standalone-pt-br.test.mjs` 測試因 fork 版號和 `[自訂]` 行失敗，已在 `release.json` 補上 `[Personalizado]` 葡萄牙文行並最小調整該測試（見 3.5）。核心測試：`npm test` 1284/1284、`test:cloud` 17/17 加瀏覽器檢查通過、fetch-retry 9/9、`test:startup` 通過（130/130）。 |
| 2026-12-25 | 2.8.0+hy.2 | 改善 Gist 雲端存檔 UX：新增獨立檔案 `save-cloud-ui.js`（延遲載入，不改 `index.html` 與 `standalone-content.css`），包含：(1) 上傳雲端時按鈕轉圈／進度條鎖定與上傳進度視窗；(2) 雲端下載改為單次確認直接覆蓋（不提示本機備份），檔案匯入維持先備份；(3) 進入遊戲城鎮畫面（`#lobby-ui`）後在右上角顯示 `Restore` 按鈕（有設定 token 才顯示，桌機與手機版皆避開原有按鈕），點擊顯示雲端存檔時間，確認後覆蓋並自動回到當前角色。同步更新 `release.json`（含 `pt-BR`）與 `tests/save-cloud.test.mjs`、`tests/save-cloud-browser.mjs`。 |
| 2026-12-29 | 2.14.1 | 合併上游 2.14.1（`c28f0df4`，含 2.9.0～2.14.1 共 338 個 commit）。僅 `release.json` 發生衝突（取上游 2.14.1 後套 fork 版號 `2.14.1+hy.1` 與 `[自訂]` 行）；`index.html`、`save-transfer.js`、`standalone-content.css`、`serve_local.py`、`package.json`、`README.md`、`tests/standalone-pt-br.test.mjs` 全部自動合併成功。上游將多語更新說明拆至 `release-translations.json`，已把 `2.14.1` 鍵改為 `2.14.1+hy.1` 並補上 `en`/`es`/`pt-BR`/`ja` 的 fork 說明行。確認 `#lobby-ui`、`#lobby-actions`、`#lobby-options`、`#lobby-pvp-build`、`#charselect`、`#slots .slot[data-i]`、`progressStorage` 與手機版 `--ph-top`/`--ph-right` 皆相容，`save-cloud.js`、`save-cloud-ui.js`、`fetch-retry.js` 不需改動。因 fork 版號、`[自訂]` 標籤與首頁解碼位元組上限（上游已用到 9,142,371 / 9,150,000，fork 約 9,171,728），對 `tests/standalone-news.test.mjs`、`tests/guide.test.mjs`、`tests/startup-browser.mjs` 做了最小放寬。核心測試全部通過：首頁請求數 142/142。 |
| 2027-01-02 | 2.18.1 | 合併上游 2.18.1（`23a8ede4`，含 2.15.0～2.18.1 共 267 個 commit）。共 3 個檔案衝突：`release.json`（取上游 2.18.1 並套用 `2.18.1+hy.1` 與 `[自訂]` 行）、`release-translations.json`（將 `2.18.1` 鍵改為 `2.18.1+hy.1` 並於 `en`/`es`/`pt-BR`/`ja` 開頭補上 fork 說明行）、`tests/startup-browser.mjs`（上游將解碼位元組上限調至 9,200,000，fork 實測為 9,205,881，故放寬 +30 KB 至 `9_230_000`）。`index.html`、`save-transfer.js`、`standalone-content.css`、`standalone-phone.js`、`serve_local.py`、`package.json` 等皆自動合併成功；`#lobby-ui` 等城鎮 DOM 與 API 均相容，`save-cloud.js`、`save-cloud-ui.js`、`fetch-retry.js` 不需修改。核心測試全數通過：`npm test` 1887/1892（5 略過，0 失敗）、`test:cloud` 18/18 含瀏覽器檢查、`fetch-retry` 9/9、`test:startup` 通過（首頁請求數 147/148，解碼位元組 9,205,881/9,230,000）。 |
