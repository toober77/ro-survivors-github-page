# RO Survivors github page 網頁版

RO Survivors 是一款受《Ragnarok Online》啟發的生存動作遊戲。選擇職業、迎戰一波波怪物，並在升級時挑選技能。這個版本可直接在瀏覽器用訪客模式單機遊玩，免安裝、免註冊。
此版本主打每個人可自架網站，存檔可自由匯入匯出帶著走，不怕關服。

**[開始遊戲](https://ro.philforge.com/)**

**[加入 Discord 討論區](https://discord.com/invite/gnExqbfnj)**

## 存檔

- 角色和進度會儲存在瀏覽器的本機儲存空間（Local Storage）。重開機後，用同一個瀏覽器設定檔開啟相同網址即可繼續遊玩。
- 存檔會在清除網站資料時移除，換瀏覽器或裝置時也會使用各自的存檔。
- 要備份或轉移進度，請在角色選擇畫面按「匯出存檔」，預覽角色與裝備後再按「下載 JSON」。選擇「匯入存檔」後可先預覽，按「備份並匯入」會下載原有存檔，再以選取的檔案取代目前進度。
- **雲端存檔（GitHub Gist）**：在角色選擇畫面按「雲端設定」，照說明建立一組只有 `gist` 權限的 GitHub token（或 Gists 讀寫的 fine-grained token）並貼上，token 只存在這台裝置的瀏覽器。之後按「上傳到雲端」會把和「匯出存檔」相同的 JSON 存到你帳號下的私人（secret）Gist（檔名 `ro-survivors-save.json`），再次上傳會更新同一個 Gist；換裝置只要貼上同一組 token，按「從雲端下載」就會自動找到存檔，預覽（含雲端更新時間）後按「備份並匯入」，和匯入檔案一樣會先下載備份。雲端下載的預覽另有「直接匯入（不備份）」按鈕，確認「本機進度會被取代且不會備份，確定嗎？」後會直接以雲端存檔取代本機進度，不下載備份；檔案「匯入存檔」仍一律先備份。「清除 token」只清除這台裝置的 token，不會刪除雲端存檔。Secret Gist 不會公開列出，但知道網址的人看得到，請不要分享網址，也不要在公用電腦設定 token。

<img width="255" height="114" alt="截圖 2026-12-07 晚上8 01 35" src="https://github.com/user-attachments/assets/152c29d4-9e0c-4f1f-89d8-9cedfa9b5d68" />


## 遊玩方式

1. 開啟網頁後等素材載入，按「開始遊戲」，選擇職業並建立角色。
2. 進入普隆德拉的噴泉廣場，靠近遠征隊長並與他交談。
3. 選擇第一關「普隆德拉原野」，按「出發」並確認難度。
4. 戰鬥中攻擊和技能會自動施放。移動角色避開怪物，升級時選擇要新增或強化的技能。

## 開放內容

- **擴充職業**：建立角色時可直接選擇跆拳、忍者、神槍手。
- **二轉技能與天賦**：沿用普隆德拉城堡的轉職流程，開放 14 個二轉職業的 84 個技能與 42 棵天賦樹。
- **坐騎與獵鷹**：騎士點了天賦「騎乘術」、十字軍點了「神聖大嘴鳥」（各自第一棵天賦樹的第一格）後騎上大嘴鳥，換成騎乘外觀並啟用坐騎天賦。

## 南門多人聊天室

在首頁按「開始遊戲」右側的「南門組隊聊天」後選擇人物，或在角色選擇畫面、噴泉廣場「好友」左側按「南門組隊聊天」，即可用目前角色進入同一個普隆德拉南門入口廣場。從噴泉廣場進入時，離開南門會返回噴泉廣場。

### 遠征隊長與三人組隊

- 與南門的遠征隊長交談，可選「單人遠征」或「組隊」。單人遠征沿用原本的關卡、難度、解鎖與未完成存檔，結算或儲存退出後返回南門；已在隊伍時會先詢問是否離隊。
- 點南門的玩家名字可「邀請組隊」或「密語」；對方以目前角色接受即可入隊，邀請 60 秒內有效。沒有隊伍時會先自動建立。
- 點南門的玩家名字選「查看裝備」，可打開該玩家的裝備視窗，查看身上裝備（精煉、卡片、品質與裝備分數）、屬性和職業天賦。
- 戰鬥服務使用 `party.philforge.com`，上游網頁版與各玩家的 GitHub Pages fork 共用，不需要另外設定。自行架設的方法見 [server/README.md](server/README.md)。

## Fork 後發佈自己的網頁版

用 GitHub 網頁介面就能完成。先 Fork 一份，再設定 GitHub Pages，並執行一次 Auto Sync。以下步驟都在**你自己的 fork** 操作。

### 1. 建立自己的 fork

1. 在右上角按 **Fork**。在 **Owner** 選自己的帳號，**Repository name** 可保留原名或改名。
2. 保留 **Copy the main branch only**，再按 **Create fork**。

![GitHub 儲存庫右上角的 Fork 按鈕](https://docs.github.com/assets/cb-34352/images/help/repository/fork-button.png)

### 2. 設定 GitHub Pages

1. 在你的 fork 上方按 **Settings**，再從左側選單點 **Pages**。
2. 在 **Build and deployment** 底下打開 **Source** 選單，選 **GitHub Actions**。

![GitHub 儲存庫上方的 Settings 分頁](https://github.com/user-attachments/assets/d8148cc3-a834-4b39-905b-039ae3b50829)

### 3. 執行第一次部署

在你的 fork 上方按 **Actions**。如果 GitHub 提示工作流程尚未啟用，先按畫面上的啟用按鈕。

![GitHub 儲存庫上方的 Actions 分頁](docs/images/github-actions-tab.png)

1. 左側選 **Auto Sync**。若有停用提示，先按 **Enable workflow**。
2. 按 **Run workflow**，在 **Branch** 保留 `main`，再按選單中的 **Run workflow**。
3. 完成後會接著啟動 **Deploy RO Survivors to GitHub Pages**。到 Actions 點開這個流程，等 **deploy** 出現綠色勾勾。

![在 Actions 左側選擇 Auto Sync](docs/images/github-enable-workflow.png)

### 4. 開啟自己的遊戲網址

部署成功後，回到 **Settings → Pages**，按 **Visit site** 就能開始玩。

如果保留原本的儲存庫名稱，網址會是 `https://你的帳號.github.io/ro-survivors-github-page/`；改名後，網址最後一段會使用新的儲存庫名稱。

![GitHub Pages 發布成功後的網站網址和 Visit site 按鈕](https://github.com/user-attachments/assets/61e44a0a-001b-435a-8226-959319f3d812)

### 之後如何更新？

Auto Sync 啟用後，約每 20 分鐘會檢查一次（GitHub 排程可能延遲）。上游的 `main` 只放正式版本，有新版本時 Auto Sync 會把你的 `main` 更新到這個版本並重新部署。想立即更新時，到 **Actions → Auto Sync → Run workflow**，保留 `main` 執行即可。也可以直接在 **Code** 按 **Sync fork → Update branch**，網站會自動重新部署。

想改自己的版本，直接改 `main` 就好，改完會自動部署。之後有新版本時，Auto Sync 會像 Sync fork 一樣把正式版合併進來；如果和你的修改衝突，會停下並在紀錄中提示，不會覆蓋你的修改。

<details>
<summary>已經有舊 fork？先更新一次同步工具</summary>

在自己的 fork 回到 **Code**，按 **Sync fork → Update branch**，再照上面的第 3 步執行 Auto Sync。新版直接從 `main` 部署，不再需要設定 `published` 分支的部署許可；舊的 `published` 分支可以留著，也可以刪除。

舊版的檢查排程是每 6 小時一次，更新後才會改成每 20 分鐘。

![GitHub fork 首頁檔案列表上方的 Sync fork 選單](docs/images/github-sync-fork.png)

如果有自己的修改而發生衝突，請先處理衝突；不要用 **Discard commits** 捨棄修改。詳細處理方式見[發布與同步說明](docs/ci-publication.md)。

</details>

### 問題排除

- **找不到 Run workflow**：確認 Actions 已啟用，並在左側選擇 **Auto Sync**。
- **部署失敗**：點開失敗紀錄查看原因；修正後，再執行一次 **Auto Sync → Run workflow**。若訊息指出 `published` 分支不允許部署，表示 fork 還是舊版同步工具，先照上方「已經有舊 fork？」更新一次。
- **Auto Sync 失敗，紀錄寫 `without workflows permission`**：fork 還是舊版同步工具，而這次正式版更新了 workflow 檔，舊版無法自行更新，每次排程都會失敗。照上方「已經有舊 fork？」按一次 **Sync fork → Update branch**。
- **Auto Sync 提示「更新了自動化設定」**：GitHub 不允許自動流程替你更新 workflow 檔。到 **Code → Sync fork → Update branch** 更新一次即可。
- **Auto Sync 顯示「等待你處理」**：同一個正式版需要你處理（衝突、workflow 更新）時，只會失敗並寄通知一次，之後的排程顯示成功並在摘要提醒。按 **Sync fork** 處理後就會恢復。
- **網站暫時顯示 404**：確認 deploy 已成功，等幾分鐘後再從 **Settings → Pages → Visit site** 開啟。

其他情況見[發布與同步說明](docs/ci-publication.md)。

## 參與開發

主專案在 `dev` 分支開發，`main` 只放已發布的正式版本。Pull request 請選 `dev` 作為目標分支；送到 `main` 的 PR 若包含尚未上線的遊戲內容，檢查會失敗。

`ro-survivors-frontend-2026-12-02/sw.js` 裡的 `SHELL`、`ASSETS`、`PRECACHE` 在 git 中是佔位值，由 `scripts/precache.py` 依實際檔案計算：本機伺服器 `serve_local.py` 每次送出 `sw.js` 時計算，部署時寫進發布的副本。修改遊戲檔案不必更新 `sw.js`，也不要提交算好的值，`npm run check:light` 會擋下。新增的頂層 `.js`、`.css`、`.json` 會自動列入離線快取。
