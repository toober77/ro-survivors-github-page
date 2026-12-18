import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../ro-survivors-frontend-2026-12-02/fetch-retry.js", import.meta.url), "utf8");
const indexHtml = await readFile(new URL("../ro-survivors-frontend-2026-12-02/index.html", import.meta.url), "utf8");
const PAGE = "https://toober77.github.io/ro-survivors-github-page/";

function response(status) {
  return { status, ok: status >= 200 && status < 300, body: { cancel: async () => {} } };
}

// Loads fetch-retry.js in a fake browser window whose fetch is `handler`.
function setup(handler) {
  const calls = [];
  let inFlight = 0, peak = 0;
  const window = {
    fetch: async function (input, init) {
      calls.push({ input, init });
      inFlight++; peak = Math.max(peak, inFlight);
      try { return await handler(input, init, calls.length); }
      finally { inFlight--; }
    },
  };
  const context = {
    window, URL, Request, Response, DOMException, setTimeout, clearTimeout, Math, Promise,
    location: { href: PAGE },
    document: { baseURI: PAGE },
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { window, calls, peak: () => peak };
}

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));

test("fetch-retry.js is loaded before the game module in index.html", async () => {
  const tag = indexHtml.indexOf('<script data-fork="fetch-retry">');
  const main = indexHtml.indexOf("./build/main-");
  assert.ok(tag >= 0, "index.html inlines fetch-retry.js");
  assert.ok(tag < main, "fetch-retry runs before the game module");
  assert.ok(!indexHtml.includes('<script src="./fetch-retry.js">'), "no separate fetch-retry.js request");
  const end = indexHtml.indexOf("</script>", tag);
  const inline = indexHtml.slice(indexHtml.indexOf(">", tag) + 1, end).trim();
  const file = (await readFile(new URL("../ro-survivors-frontend-2026-12-02/fetch-retry.js", import.meta.url), "utf8")).trim();
  assert.equal(inline, file, "inlined code matches fetch-retry.js");
});

test("retries an asset request that gets 503, then succeeds", async () => {
  const env = setup(async (input, init, n) => response(n < 3 ? 503 : 200));
  const res = await env.window.fetch("assets/manifest.json?v=abc");
  assert.equal(res.status, 200);
  assert.equal(env.calls.length, 3);
});

test("retries an asset request on a network error, then succeeds", async () => {
  const env = setup(async (input, init, n) => { if (n === 1) throw new TypeError("Failed to fetch"); return response(200); });
  const res = await env.window.fetch(PAGE + "assets/sprites/poring.json");
  assert.equal(res.status, 200);
  assert.equal(env.calls.length, 2);
});

test("gives up after 4 retries and returns the last failing response", async () => {
  const env = setup(async () => response(503));
  const res = await env.window.fetch("./assets/maps/x/map.json");
  assert.equal(res.status, 503);
  assert.equal(env.calls.length, 5);
});

test("does not retry 404 or other 4xx", async () => {
  for (const status of [404, 403]) {
    const env = setup(async () => response(status));
    const res = await env.window.fetch("assets/missing.png");
    assert.equal(res.status, status);
    assert.equal(env.calls.length, 1, `status ${status} is not retried`);
  }
});

test("does not retry an aborted request", async () => {
  const controller = new AbortController();
  const env = setup(async () => { controller.abort(); throw new DOMException("aborted", "AbortError"); });
  await assert.rejects(env.window.fetch("assets/a.png", { signal: controller.signal }), err => err.name === "AbortError");
  assert.equal(env.calls.length, 1);
});

test("limits asset downloads to 12 at a time", async () => {
  const pending = [];
  const env = setup(() => new Promise(resolve => pending.push(resolve)));
  const all = Array.from({ length: 40 }, (_, i) => env.window.fetch(`assets/icons/${i}.png`));
  await tick(20);
  assert.equal(env.calls.length, 12, "only 12 start immediately");
  while (pending.length || env.calls.length < 40) {
    pending.splice(0).forEach(resolve => resolve(response(200)));
    await tick(5);
  }
  const results = await Promise.all(all);
  assert.ok(results.every(r => r.status === 200));
  assert.equal(env.calls.length, 40);
  assert.ok(env.peak() <= 12, `peak concurrency ${env.peak()} <= 12`);
});

test("a queued request aborted while waiting never reaches the network", async () => {
  const pending = [];
  const env = setup(() => new Promise(resolve => pending.push(resolve)));
  const running = Array.from({ length: 12 }, (_, i) => env.window.fetch(`assets/${i}.png`));
  const controller = new AbortController();
  const queued = env.window.fetch("assets/queued.png", { signal: controller.signal });
  await tick(10);
  controller.abort();
  await assert.rejects(queued, err => err.name === "AbortError");
  pending.splice(0).forEach(resolve => resolve(response(200)));
  await Promise.all(running);
  await tick(10);
  assert.equal(env.calls.length, 12);
});

test("passes external, non-asset and POST requests through untouched", async () => {
  const env = setup(async () => response(503));
  const cases = [
    ["https://api.github.com/gists", undefined],
    ["https://gist.githubusercontent.com/x/raw", undefined],
    ["release.json", undefined],
    ["./status.json", { cache: "no-store" }],
    ["assets/upload", { method: "POST", body: "x" }],
    ["https://example.com/assets/a.png", undefined],
  ];
  for (const [input, init] of cases) {
    const before = env.calls.length;
    const res = await env.window.fetch(input, init);
    assert.equal(res.status, 503);
    assert.equal(env.calls.length, before + 1, `${input} is not retried`);
    assert.equal(env.calls.at(-1).input, input);
    assert.equal(env.calls.at(-1).init, init);
  }
});
