import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CloudError, cloudDescription, cloudFileName, cloudMessages, createCloudSave, gistKey, tokenHelpUrl, tokenKey,
} from "../ro-survivors-frontend-2026-12-02/save-cloud.js";

const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";
const saveText = JSON.stringify({ format: "ro-survivors-save", version: 1, exportedAt: "2026-12-08T08:00:00.000Z", data: {} });

class MemoryStorage {
  #map = new Map();
  getItem(key) { return this.#map.has(key) ? this.#map.get(key) : null; }
  setItem(key, value) { this.#map.set(key, String(value)); }
  removeItem(key) { this.#map.delete(key); }
}

function reply(status, body, headers = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => lower[name.toLowerCase()] ?? null },
    json: async () => { if (body === undefined) throw new SyntaxError("no body"); return body; },
    text: async () => typeof body === "string" ? body : JSON.stringify(body),
  };
}

const gist = (id, extra = {}) => ({
  id,
  description: cloudDescription,
  updated_at: "2026-12-08T09:00:00Z",
  files: { [cloudFileName]: { filename: cloudFileName, content: saveText, truncated: false } },
  ...extra,
});

// handlers: array of [predicate, response]; every request is recorded.
function setup(handlers, { withToken = true, gistId } = {}) {
  const storage = new MemoryStorage();
  if (withToken) storage.setItem(tokenKey, token);
  if (gistId) storage.setItem(gistKey, gistId);
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, ...options });
    for (const [match, response] of handlers) {
      if (match(url, options)) return typeof response === "function" ? response(url, options) : response;
    }
    throw new Error(`unexpected request ${options.method} ${url}`);
  };
  return { cloud: createCloudSave({ fetchImpl, storage }), storage, calls };
}

const is = (method, path) => (url, options) => options.method === method && url === `https://api.github.com${path}`;

async function failsWith(promise, code) {
  await assert.rejects(promise, error => error instanceof CloudError && error.code === code && error.message === cloudMessages[code]);
}

test("the token link asks only for the gist scope", () => {
  assert.equal(tokenHelpUrl, "https://github.com/settings/tokens/new?scopes=gist&description=RO%20Survivors%20cloud%20save");
});

test("first upload creates a secret gist and remembers its id", async () => {
  const { cloud, storage, calls } = setup([
    [is("GET", "/gists?per_page=100&page=1"), reply(200, [{ id: "other", files: { "notes.txt": {} } }])],
    [is("POST", "/gists"), reply(201, gist("new-gist"))],
  ]);
  const result = await cloud.upload(saveText);
  assert.deepEqual(result, { gistId: "new-gist", updatedAt: "2026-12-08T09:00:00Z", created: true });
  assert.equal(storage.getItem(gistKey), "new-gist");
  const post = calls.find(call => call.method === "POST");
  assert.deepEqual(JSON.parse(post.body), { description: cloudDescription, public: false, files: { [cloudFileName]: { content: saveText } } });
  assert.equal(post.headers.Authorization, `Bearer ${token}`);
  assert.equal(post.cache, "no-store");
});

test("later uploads update the remembered gist instead of creating another", async () => {
  const { cloud, calls } = setup([
    [is("GET", "/gists/abc"), reply(200, gist("abc"))],
    [is("PATCH", "/gists/abc"), reply(200, gist("abc", { updated_at: "2026-12-08T10:00:00Z" }))],
  ], { gistId: "abc" });
  const result = await cloud.upload(saveText);
  assert.equal(result.created, false);
  assert.equal(result.updatedAt, "2026-12-08T10:00:00Z");
  assert.deepEqual(calls.map(call => call.method), ["GET", "PATCH"]);
  assert.deepEqual(JSON.parse(calls[1].body), { files: { [cloudFileName]: { content: saveText } } });
});

test("a fresh device finds the existing save gist by its file, across pages, preferring the matching description", async () => {
  const filler = Array.from({ length: 100 }, (_, index) => ({ id: `n${index}`, files: { "a.txt": {} } }));
  const { cloud, storage } = setup([
    [is("GET", "/gists?per_page=100&page=1"), reply(200, filler)],
    [is("GET", "/gists?per_page=100&page=2"), reply(200, [gist("renamed", { description: "my own note" }), gist("wanted")])],
    [is("GET", "/gists/wanted"), reply(200, gist("wanted"))],
    [is("PATCH", "/gists/wanted"), reply(200, gist("wanted"))],
  ]);
  const found = await cloud.status();
  assert.equal(found.gistId, "wanted");
  assert.equal(storage.getItem(gistKey), "wanted");
  assert.equal((await cloud.upload(saveText)).created, false);
});

test("a deleted remembered gist falls back to searching, then to creating", async () => {
  const { cloud, storage } = setup([
    [is("GET", "/gists/gone"), reply(404, { message: "Not Found" })],
    [is("GET", "/gists?per_page=100&page=1"), reply(200, [])],
    [is("POST", "/gists"), reply(201, gist("fresh"))],
  ], { gistId: "gone" });
  assert.equal((await cloud.upload(saveText)).gistId, "fresh");
  assert.equal(storage.getItem(gistKey), "fresh");
});

test("download returns the file content and the gist's last update time", async () => {
  const { cloud } = setup([[is("GET", "/gists?per_page=100&page=1"), reply(200, [gist("g1")])]]);
  assert.deepEqual(await cloud.download(), { text: saveText, gistId: "g1", updatedAt: "2026-12-08T09:00:00Z" });
});

test("truncated files are fetched from raw_url without sending the token", async () => {
  const truncated = gist("big", { files: { [cloudFileName]: { content: "{", truncated: true, raw_url: "https://gist.githubusercontent.com/raw/big.json" } } });
  const { cloud, calls } = setup([
    [is("GET", "/gists/big"), reply(200, truncated)],
    [url => url === "https://gist.githubusercontent.com/raw/big.json", reply(200, saveText)],
  ], { gistId: "big" });
  assert.equal((await cloud.download()).text, saveText);
  assert.equal(calls[1].headers.Authorization, undefined);
});

test("download without any cloud save reports that none was found", async () => {
  const { cloud } = setup([[is("GET", "/gists?per_page=100&page=1"), reply(200, [{ id: "x", files: {} }])]]);
  await failsWith(cloud.download(), "not-found");
  assert.equal(await cloud.status(), null);
});

test("missing and malformed tokens are rejected before any request", async () => {
  const { cloud, calls } = setup([], { withToken: false });
  await failsWith(cloud.upload(saveText), "no-token");
  await failsWith(cloud.download(), "no-token");
  assert.throws(() => cloud.setToken("short"), error => error.code === "bad-token");
  assert.throws(() => cloud.setToken("has space in it 0123456789abcdef"), error => error.code === "bad-token");
  assert.equal(calls.length, 0);
});

test("401 means a bad token, 403 a missing gist permission", async () => {
  await failsWith(setup([[() => true, reply(401, { message: "Bad credentials" })]]).cloud.download(), "unauthorized");
  await failsWith(setup([[() => true, reply(403, { message: "Resource not accessible by personal access token" })]]).cloud.upload(saveText), "forbidden");
});

test("rate limits are told apart from permission errors", async () => {
  await failsWith(setup([[() => true, reply(403, { message: "API rate limit exceeded" }, { "x-ratelimit-remaining": "0" })]]).cloud.download(), "rate-limit");
  await failsWith(setup([[() => true, reply(403, { message: "Forbidden" }, { "x-ratelimit-remaining": "0" })]]).cloud.download(), "rate-limit");
  await failsWith(setup([[() => true, reply(429, { message: "slow down" }, { "retry-after": "30" })]]).cloud.download(), "rate-limit");
  await failsWith(setup([[() => true, reply(403, { message: "You have exceeded a secondary rate limit" })]]).cloud.upload(saveText), "rate-limit");
});

test("network failures and unreadable replies get their own messages", async () => {
  const storage = new MemoryStorage();
  storage.setItem(tokenKey, token);
  const offline = createCloudSave({ fetchImpl: async () => { throw new TypeError("Failed to fetch"); }, storage });
  await failsWith(offline.download(), "network");
  await failsWith(setup([[() => true, reply(200, undefined)]]).cloud.download(), "bad-response");
  await failsWith(setup([[() => true, reply(200, { not: "an array" })]]).cloud.download(), "bad-response");
});

test("a request that never answers is aborted and reported as a network error", async () => {
  const storage = new MemoryStorage();
  storage.setItem(tokenKey, token);
  const fetchImpl = (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (callback, delay, ...rest) => realSetTimeout(callback, delay === 30_000 ? 5 : delay, ...rest);
  try {
    await failsWith(createCloudSave({ fetchImpl, storage }).download(), "network");
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
});

test("verify checks a token without storing it, and setToken stores it", async () => {
  const { cloud, storage } = setup([
    [(url, options) => options.headers.Authorization === `Bearer ${token}` && url.startsWith("https://api.github.com/gists?"), reply(200, [gist("g1")])],
  ], { withToken: false });
  assert.equal((await cloud.verify(` ${token}\n`)).gistId, "g1");
  assert.equal(storage.getItem(tokenKey), null);
  cloud.setToken(` ${token} `);
  assert.equal(cloud.getToken(), token);
});

test("clearing the token also forgets the remembered gist; a different token does too", async () => {
  const { cloud, storage } = setup([], { gistId: "abc" });
  cloud.setToken(token);
  assert.equal(storage.getItem(gistKey), "abc");
  cloud.setToken("ghp_anotherTokenValue0123456789abcdef");
  assert.equal(storage.getItem(gistKey), null);
  storage.setItem(gistKey, "abc");
  cloud.clearToken();
  assert.equal(storage.getItem(tokenKey), null);
  assert.equal(storage.getItem(gistKey), null);
});

test("cloud settings never use a key that the save export would pick up", () => {
  for (const key of [tokenKey, gistKey]) {
    assert.ok(!/^ro-survivors\.(?:run|stages-seen)\.v1\./.test(key));
    assert.ok(![
      "ro-survivors.characters.v1", "ro-survivors.account.v1", "ro-survivors.pets.v1",
      "ro-survivors.achievements.v1", "ro-survivors.cosmetics.v1",
    ].includes(key));
  }
});

test("cloud download confirms once without local backup while file import still backs up", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../ro-survivors-frontend-2026-12-02/save-transfer.js", import.meta.url), "utf8");
  // 檔案匯入（input.onchange）經 previewText 走預設 preview，維持先備份。
  const fileImport = source.slice(source.indexOf("input.onchange"));
  assert.match(fileImport, /previewText\(await file\.text\(\)\);|const text = await file\.text\(\);\s*if \(savePrefix\(\) === prefix\) previewText\(text\);/);
  assert.doesNotMatch(fileImport, /backup:\s*false/);
  assert.match(source, /function previewText\(text\) \{[\s\S]*?preview\(save, false\);/);
  // 雲端下載單次確認直接覆蓋（不備份），不再有第二層確認對話框。
  assert.doesNotMatch(source, /confirmImportWithoutBackup/);
  assert.match(source, /function previewCloudDownload[\s\S]*?warningText:[\s\S]*?不(?:會建立)?本機備份[\s\S]*?importSave\(save, \{backup: false, title: downloadTitle\(\)\}\)/);
});

test("findRestoreTarget matches the active character by id first, then by name", async () => {
  const { findRestoreTarget } = await import("../ro-survivors-frontend-2026-12-02/save-cloud-ui.js");
  const chars = [
    { id: "c1", name: "初心者A", slot: 0 },
    { id: "c2", name: "劍士B", slot: 1 },
  ];
  assert.equal(findRestoreTarget(chars, { id: "c2", name: "舊名", slot: 0 })?.id, "c2");
  assert.equal(findRestoreTarget(chars, { id: "missing", name: "初心者A", slot: 1 })?.id, "c1");
  assert.equal(findRestoreTarget(chars, { id: "missing", name: "不存在", slot: 0 }), null);
  assert.equal(findRestoreTarget([], { id: "c1", name: "初心者A", slot: 0 }), null);
  assert.equal(findRestoreTarget(chars, null), null);
});
