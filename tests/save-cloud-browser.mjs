import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// 在真實遊戲頁面上驗證雲端存檔：GitHub API 以假的伺服器取代，不會連到真的 GitHub。
const repo = fileURLToPath(new URL("../", import.meta.url));
const results = new URL("../test-results/", import.meta.url);
await mkdir(results, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Local test server did not start")), 10000);
  server.stdout.on("data", data => {
    output += data;
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timeout); resolve(match[0]); }
  });
  server.once("error", reject);
  server.once("exit", code => { if (code) reject(new Error(`Server exited: ${code}`)); });
});

const token = "ghp_browserTestToken0123456789abcdefgh";
const character = {
  id: "cloud-test", name: "雲端測試", job: "novice", slot: 0, level: 7, jobLevel: 3,
  look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 }, record: {},
};
const localSave = JSON.stringify({
  format: "ro-survivors-save", version: 1, exportedAt: "2026-12-08T01:00:00.000Z",
  data: { "ro-survivors.characters.v1": [character] },
});

const chrome = process.env.CHROME_PATH;
let browser;
try {
  browser = await chromium.launch({ ...(chrome && existsSync(chrome) ? { executablePath: chrome } : {}), headless: true, args: ["--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block", acceptDownloads: true, locale: "zh-TW" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  // 假的 GitHub Gist API
  const gists = new Map();
  const requests = [];
  let failNext = null;
  await context.route("https://api.github.com/**", async route => {
    const request = route.request();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PATCH" };
    const { pathname } = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    requests.push(`${request.method()} ${pathname}`);
    const reply = (status, body) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
    if (failNext) { const status = failNext; failNext = null; return reply(status, { message: status === 401 ? "Bad credentials" : "API rate limit exceeded" }); }
    if (request.headers().authorization !== `Bearer ${token}`) return reply(401, { message: "Bad credentials" });
    if (request.method() === "GET" && pathname === "/gists") return reply(200, [...gists.values()]);
    const id = pathname.split("/")[2];
    if (request.method() === "GET") return gists.has(id) ? reply(200, gists.get(id)) : reply(404, { message: "Not Found" });
    const body = request.postDataJSON();
    if (request.method() === "POST") {
      assert.equal(body.public, false, "cloud saves must be secret gists");
      const gist = { id: "gist-1", description: body.description, updated_at: "2026-12-08T02:00:00Z", files: { "ro-survivors-save.json": { content: body.files["ro-survivors-save.json"].content, truncated: false } } };
      gists.set(gist.id, gist);
      return reply(201, gist);
    }
    const gist = gists.get(id);
    gist.files["ro-survivors-save.json"].content = body.files["ro-survivors-save.json"].content;
    gist.updated_at = "2026-12-08T03:00:00Z";
    return reply(200, gist);
  });

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.querySelector("#sp-play")?.disabled, undefined, { timeout: 120000 });
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) localStorage.removeItem(key); });
  await page.click("#sp-play");
  await page.waitForSelector("#charselect:not(.hidden)", { timeout: 30000 });

  const labels = await page.locator("#save-transfer-actions button").allInnerTexts();
  assert.deepEqual(labels, ["匯出存檔", "匯入存檔", "上傳到雲端", "從雲端下載", "雲端設定", "存檔紀錄", "PVP 配置", "登入／雲端存檔", "好友", "公會"]);
  const dialogText = () => page.locator("#npc-dialog:not(.hidden)").innerText();
  // 上游 2.5 起本機進度存在 IndexedDB（save-storage.js 的 progressStorage），不再放在 localStorage。
  const readCharacters = () => page.evaluate(async () => {
    const {progressStorage} = await import("./save-storage.js");
    const {saveKey} = await import("./save-slots.js");
    return progressStorage.getItem(saveKey("ro-survivors.characters.v1"));
  });
  const clearProgress = () => page.evaluate(async () => {
    const {progressStorage} = await import("./save-storage.js");
    for (const key of [...progressStorage.keys()]) progressStorage.removeItem(key);
    await progressStorage.flush?.();
  });
  const press = label => page.locator("#npc-options button", { hasText: label }).click();

  // 沒有 token：引導到設定
  await page.click("#save-cloud-upload");
  assert.match(await dialogText(), /尚未設定 GitHub token/);
  assert.equal(await page.locator("#npc-text a").getAttribute("href"), "https://github.com/settings/tokens/new?scopes=gist&description=RO%20Survivors%20cloud%20save");
  await press("取消");

  // 錯誤的 token：不儲存
  await page.click("#save-cloud-settings");
  await page.fill("#cloud-token-input", "ghp_wrongTokenwrongTokenwrongToken12");
  await press("儲存並測試");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('401')");
  assert.equal(await page.evaluate(() => localStorage.getItem("ro-survivors.cloud-token.v1")), null);
  await press("確定");

  // 正確的 token
  await page.click("#save-cloud-settings");
  await page.fill("#cloud-token-input", token);
  await press("儲存並測試");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('雲端還沒有存檔')");
  await press("確定");
  assert.equal(await page.evaluate(() => localStorage.getItem("ro-survivors.cloud-token.v1")), token);

  // 先用既有的匯入流程放進一個角色
  await page.setInputFiles("#save-import-file", { name: "save.json", mimeType: "application/json", buffer: Buffer.from(localSave) });
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-options button:has-text('備份並匯入')");
  await press("備份並匯入");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('存檔已匯入')");
  // 上游 1.7 起備份寫入存檔紀錄，不自動下載；備份檔改由連結另存。
  assert.match(await dialogText(), /下載原有存檔備份/);
  await press("確定");

  // 上傳：預覽 → 確認 → 建立 secret gist
  await page.click("#save-cloud-upload");
  await page.waitForSelector("#npc-options button:has-text('上傳到雲端')");
  assert.match(await dialogText(), /雲端還沒有存檔/);
  await press("上傳到雲端");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('已建立雲端存檔')");
  await press("確定");
  assert.equal(await page.evaluate(() => localStorage.getItem("ro-survivors.cloud-gist.v1")), "gist-1");
  const uploaded = JSON.parse(gists.get("gist-1").files["ro-survivors-save.json"].content);
  assert.equal(uploaded.format, "ro-survivors-save");
  assert.equal(uploaded.data["ro-survivors.characters.v1"][0].name, "雲端測試");
  assert.ok(!JSON.stringify(uploaded).includes(token), "the token is never part of the save");

  // 再次上傳：更新同一個 gist，並提示會取代雲端內容
  await page.click("#save-cloud-upload");
  await page.waitForSelector("#npc-options button:has-text('上傳到雲端')");
  assert.match(await dialogText(), /雲端目前存檔時間/);
  assert.match(await dialogText(), /取代雲端目前的內容/);
  await press("上傳到雲端");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('已更新雲端存檔')");
  await press("確定");
  assert.equal(gists.size, 1);
  assert.ok(requests.includes("PATCH /gists/gist-1"));

  // 模擬新裝置：清掉本機進度與 gist id，只留 token
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key !== "ro-survivors.cloud-token.v1" && key.startsWith("ro-survivors.")) localStorage.removeItem(key);
  });
  await clearProgress();
  await page.click("#save-cloud-download");
  await page.waitForSelector("#npc-options button:has-text('備份並匯入')");
  const preview = await dialogText();
  assert.match(preview, /雲端更新時間/);
  assert.match(preview, /雲端測試/);
  assert.equal(await page.evaluate(() => localStorage.getItem("ro-survivors.cloud-gist.v1")), "gist-1", "found by listing the account's gists");
  // 預覽上的按鈕順序：取消、直接匯入（不備份）（危險樣式）、備份並匯入（主要）
  assert.deepEqual(await page.locator("#npc-options button").allInnerTexts(), ["取消", "直接匯入（不備份）", "備份並匯入"]);
  const buttonClass = label => page.locator("#npc-options button", { hasText: label }).getAttribute("class");
  assert.match(await buttonClass("直接匯入（不備份）"), /\bsave-danger\b/);
  assert.match(await buttonClass("備份並匯入"), /\bprimary\b/);
  await press("備份並匯入");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('存檔已匯入')");
  await press("確定");
  const restored = JSON.parse(await readCharacters());
  assert.equal(restored[0].name, "雲端測試");

  // 雲端下載：不備份直接匯入。先放一個不同的本機角色，再從雲端下載。
  const localCharacter = JSON.stringify([{ ...character, id: "local-test", name: "本機角色" }]);
  const setLocalCharacter = () => page.evaluate(async value => {
    const {progressStorage} = await import("./save-storage.js");
    const {saveKey} = await import("./save-slots.js");
    progressStorage.setItem(saveKey("ro-survivors.characters.v1"), value);
    await progressStorage.flush?.();
  }, localCharacter);
  const localName = async () => JSON.parse(await readCharacters() ?? "[]")[0]?.name;
  const downloads = [];
  page.on("download", item => downloads.push(item.suggestedFilename()));

  await setLocalCharacter();
  await page.click("#save-cloud-download");
  await page.waitForSelector("#npc-options button:has-text('直接匯入（不備份）')");
  await press("直接匯入（不備份）");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('本機進度會被取代且不會備份，確定嗎？')");
  assert.deepEqual(await page.locator("#npc-options button").allInnerTexts(), ["返回", "直接匯入（不備份）"]);
  assert.equal(await localName(), "本機角色", "nothing changes before confirming");
  await press("返回");
  await page.waitForSelector("#npc-options button:has-text('備份並匯入')");
  assert.equal(await localName(), "本機角色", "going back leaves local progress alone");

  await press("直接匯入（不備份）");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('本機進度會被取代且不會備份，確定嗎？')");
  await press("直接匯入（不備份）");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('存檔已匯入（未備份）')");
  await press("確定");
  await page.waitForTimeout(500);
  assert.deepEqual(downloads, [], "no backup file is downloaded");
  assert.equal(await localName(), "雲端測試", "local progress is replaced by the cloud save");

  // 對照：同一個預覽選「備份並匯入」會先備份（存檔紀錄），並提供備份檔下載連結
  await setLocalCharacter();
  await page.click("#save-cloud-download");
  await page.waitForSelector("#npc-options button:has-text('備份並匯入')");
  await press("備份並匯入");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('存檔已匯入。')");
  assert.deepEqual(downloads, [], "backup is not downloaded automatically");
  await Promise.all([page.waitForEvent("download"), page.locator("#npc-text a", { hasText: "下載原有存檔備份" }).click()]);
  await press("確定");
  assert.equal(downloads.length, 1);
  assert.match(downloads[0], /^ro-survivors-backup-/);
  assert.equal(await localName(), "雲端測試");

  // 檔案「匯入存檔」不提供不備份的選項
  await page.setInputFiles("#save-import-file", { name: "save.json", mimeType: "application/json", buffer: Buffer.from(localSave) });
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-options button:has-text('備份並匯入')");
  assert.deepEqual(await page.locator("#npc-options button").allInnerTexts(), ["取消", "備份並匯入"]);
  await press("取消");

  // 錯誤訊息：限流與無效 token
  failNext = 403;
  await page.click("#save-cloud-download");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('請求次數已達上限')");
  await press("確定");
  failNext = 401;
  await page.click("#save-cloud-download");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('Token 無效或已過期')");
  await press("雲端設定");
  await page.waitForSelector("#cloud-token-input");

  // 清除 token
  await press("清除 token");
  await page.waitForSelector("#npc-dialog:not(.hidden) #npc-text:has-text('已清除')");
  await press("確定");
  assert.equal(await page.evaluate(() => [localStorage.getItem("ro-survivors.cloud-token.v1"), localStorage.getItem("ro-survivors.cloud-gist.v1")]).then(String), ",");
  assert.deepEqual(errors, []);
  console.log("Cloud save browser checks passed");
} finally {
  await browser?.close();
  server.kill();
}
