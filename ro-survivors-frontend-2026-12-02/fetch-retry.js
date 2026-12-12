// Fork-only: makes startup asset loading sturdier on unstable mobile networks.
// Loaded as a classic <script> in index.html BEFORE the game's module script, so
// window.fetch is wrapped before any game code runs. Nothing in build/ is touched.
//
// Only same-origin GET/HEAD requests under ./assets/ are affected:
//   - at most 12 asset downloads run at once; the rest wait in a FIFO queue
//   - network errors and HTTP 429/500/502/503/504 are retried up to 4 times
//     (about 300 ms, 700 ms, 1500 ms, 3000 ms, each with +/-20% jitter)
//   - 404 and other 4xx are returned as-is; aborted requests are never retried
// Everything else (api.github.com, gist, release.json, POST, ...) goes straight
// to the original fetch with the same arguments.
(function () {
  "use strict";
  if (typeof window === "undefined" || typeof window.fetch !== "function") return;
  if (window.fetch.__roFetchRetry) return;

  var MAX_CONCURRENT = 12;
  var RETRY_DELAYS = [300, 700, 1500, 3000];
  var RETRY_STATUS = { 429: true, 500: true, 502: true, 503: true, 504: true };
  var originalFetch = window.fetch;
  var basePath = new URL("./", document.baseURI || location.href);
  var assetsPrefix = basePath.pathname + "assets/";

  var active = 0;
  var queue = [];

  function abortError(signal) {
    if (signal && signal.reason !== undefined) return signal.reason;
    try { return new DOMException("The operation was aborted.", "AbortError"); }
    catch (e) { var err = new Error("The operation was aborted."); err.name = "AbortError"; return err; }
  }

  function acquire(signal) {
    if (signal && signal.aborted) return Promise.reject(abortError(signal));
    if (active < MAX_CONCURRENT) { active++; return Promise.resolve(); }
    return new Promise(function (resolve, reject) {
      var entry = { resolve: resolve, reject: reject, signal: signal, onAbort: null };
      if (signal) {
        entry.onAbort = function () {
          var i = queue.indexOf(entry);
          if (i >= 0) queue.splice(i, 1);
          reject(abortError(signal));
        };
        signal.addEventListener("abort", entry.onAbort, { once: true });
      }
      queue.push(entry);
    });
  }

  function release() {
    while (queue.length) {
      var next = queue.shift();
      if (next.signal && next.onAbort) next.signal.removeEventListener("abort", next.onAbort);
      if (next.signal && next.signal.aborted) { next.reject(abortError(next.signal)); continue; }
      next.resolve(); // hand the slot straight to the next waiter
      return;
    }
    active--;
  }

  function sleep(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(abortError(signal)); return; }
      var timer = setTimeout(function () {
        if (signal && onAbort) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      var onAbort = null;
      if (signal) {
        onAbort = function () { clearTimeout(timer); reject(abortError(signal)); };
        signal.addEventListener("abort", onAbort, { once: true });
      }
    });
  }

  function jitter(ms) {
    return Math.round(ms * (0.8 + Math.random() * 0.4));
  }

  function requestUrl(input) {
    if (typeof input === "string") return input;
    if (typeof URL !== "undefined" && input instanceof URL) return input.href;
    if (input && typeof input.url === "string") return input.url;
    return null;
  }

  function isAssetRequest(input, init) {
    var method = (init && init.method) || (input && typeof input === "object" && input.method) || "GET";
    method = String(method).toUpperCase();
    if (method !== "GET" && method !== "HEAD") return false;
    var raw = requestUrl(input);
    if (raw === null) return false;
    try {
      var url = new URL(raw, document.baseURI || location.href);
      return url.origin === basePath.origin && url.pathname.indexOf(assetsPrefix) === 0;
    } catch (e) {
      return false;
    }
  }

  function signalOf(input, init) {
    if (init && init.signal) return init.signal;
    if (input && typeof input === "object" && typeof Request !== "undefined" && input instanceof Request) return input.signal;
    return null;
  }

  async function limitedFetch(input, init, signal) {
    await acquire(signal);
    try {
      var attempt = 0;
      for (;;) {
        var response = null;
        var failure = null;
        try {
          response = await originalFetch.call(window, input, init);
        } catch (err) {
          if (signal && signal.aborted) throw err;
          if (err && err.name === "AbortError") throw err;
          failure = err;
        }
        var retryable = failure !== null || (response && RETRY_STATUS[response.status]);
        if (!retryable || attempt >= RETRY_DELAYS.length) {
          if (failure !== null) throw failure;
          return response;
        }
        if (response && response.body && typeof response.body.cancel === "function") {
          try { response.body.cancel().catch(function () {}); } catch (e) {}
        }
        await sleep(jitter(RETRY_DELAYS[attempt]), signal);
        attempt++;
      }
    } finally {
      release();
    }
  }

  function patchedFetch(input, init) {
    try {
      if (!isAssetRequest(input, init)) return originalFetch.call(this, input, init);
      return limitedFetch(input, init, signalOf(input, init));
    } catch (e) {
      return originalFetch.call(this, input, init);
    }
  }
  patchedFetch.__roFetchRetry = true;
  patchedFetch.__roOriginalFetch = originalFetch;
  window.fetch = patchedFetch;
})();
