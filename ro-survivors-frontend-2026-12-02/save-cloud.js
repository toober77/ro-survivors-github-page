// GitHub Gist 雲端存檔：只負責和 GitHub API 溝通，不碰畫面，也不碰遊戲存檔本身。
// 內容與「匯出存檔」的 JSON 完全相同，由 save-transfer.js 產生與驗證。
export const cloudFileName = "ro-survivors-save.json";
export const cloudDescription = "RO Survivors cloud save";
export const tokenKey = "ro-survivors.cloud-token.v1";
export const gistKey = "ro-survivors.cloud-gist.v1";
export const tokenHelpUrl = "https://github.com/settings/tokens/new?scopes=gist&description=RO%20Survivors%20cloud%20save";

const api = "https://api.github.com";
const pageSize = 100;
const maxPages = 10;
const requestTimeoutMs = 30_000;
const maxCloudBytes = 16 * 1024 * 1024;

export const cloudMessages = {
  "no-token": "尚未設定 GitHub token，請先到「雲端設定」貼上 token。",
  "bad-token": "Token 格式不正確，請重新複製完整的 token。",
  unauthorized: "Token 無效或已過期（401），請到「雲端設定」重新貼上新的 token。",
  forbidden: "這組 token 沒有權限存取 Gist（403），請確認勾選 gist 權限，或 fine-grained token 的 Gists 設為讀寫。",
  "rate-limit": "GitHub 請求次數已達上限，請稍後再試。",
  network: "無法連上 GitHub，請檢查網路連線後再試。",
  "not-found": "雲端上找不到 RO Survivors 的存檔，請先在有存檔的裝置按「上傳到雲端」。",
  "bad-response": "GitHub 回傳了無法辨識的資料，請稍後再試。",
  "too-large": "雲端存檔太大，無法下載。",
  failed: "雲端存檔失敗，請稍後再試。",
};

export class CloudError extends Error {
  constructor(code, detail) {
    super(cloudMessages[code] ?? cloudMessages.failed);
    this.name = "CloudError";
    this.code = code;
    this.detail = detail;
  }
}

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

function remembered(storage, key) {
  try {
    return storage.getItem(key) || "";
  } catch {
    return "";
  }
}

export function createCloudSave({fetchImpl = (...args) => globalThis.fetch(...args), storage = globalThis.localStorage} = {}) {
  const getToken = () => remembered(storage, tokenKey);
  const getGistId = () => remembered(storage, gistKey);
  const setGistId = id => {
    try {
      if (id) storage.setItem(gistKey, id);
      else storage.removeItem(gistKey);
    } catch {
      // 記不住 gist id 時，下次會改用搜尋找回，不影響功能。
    }
  };

  function normalizeToken(value) {
    const token = String(value ?? "").trim();
    if (!/^[\w-]{20,255}$/.test(token)) throw new CloudError("bad-token");
    return token;
  }

  function setToken(value) {
    const token = normalizeToken(value);
    const previous = getToken();
    storage.setItem(tokenKey, token);
    // 換成別的帳號的 token 時，舊帳號的 gist id 不能沿用。
    if (previous && previous !== token) setGistId("");
    return token;
  }

  function clearToken() {
    storage.removeItem(tokenKey);
    setGistId("");
  }

  async function request(method, url, {body, token = getToken(), auth = true} = {}) {
    if (auth && !token) throw new CloudError("no-token");
    const headers = {Accept: "application/vnd.github+json"};
    if (auth) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      throw new CloudError("network", error);
    } finally {
      clearTimeout(timer);
    }
    if (response.ok) return response;
    let message = "";
    try {
      message = String((await response.json())?.message ?? "");
    } catch {
      // 沒有 JSON 內容就只看狀態碼。
    }
    const headerOf = name => response.headers?.get?.(name);
    const limited = response.status === 429
      || response.status === 403 && (headerOf("x-ratelimit-remaining") === "0" || headerOf("retry-after") || /rate limit|abuse/i.test(message));
    if (limited) throw new CloudError("rate-limit", message);
    if (response.status === 401) throw new CloudError("unauthorized", message);
    if (response.status === 403) throw new CloudError("forbidden", message);
    const error = new CloudError(response.status === 404 ? "not-found" : "failed", message);
    error.status = response.status;
    throw error;
  }

  async function json(method, url, options) {
    const response = await request(method, url, options);
    try {
      return await response.json();
    } catch (error) {
      throw new CloudError("bad-response", error);
    }
  }

  const ownsSave = gist => isRecord(gist) && typeof gist.id === "string" && isRecord(gist.files)
    && Object.hasOwn(gist.files, cloudFileName);

  // 在這個帳號的 gist 清單裡找存檔（新裝置只有 token 時使用）。清單依更新時間由新到舊。
  async function findGist(token = getToken()) {
    for (let page = 1; page <= maxPages; page++) {
      const gists = await json("GET", `${api}/gists?per_page=${pageSize}&page=${page}`, {token});
      if (!Array.isArray(gists)) throw new CloudError("bad-response");
      const match = gists.find(gist => ownsSave(gist) && gist.description === cloudDescription)
        ?? gists.find(ownsSave);
      if (match) return match;
      if (gists.length < pageSize) break;
    }
    return null;
  }

  // 優先用記住的 gist id；它被刪掉了就改用搜尋。回傳 null 表示雲端沒有存檔。
  async function locate() {
    const id = getGistId();
    if (id) {
      try {
        const gist = await json("GET", `${api}/gists/${encodeURIComponent(id)}`);
        if (ownsSave(gist)) return gist;
      } catch (error) {
        if (!(error instanceof CloudError) || error.code !== "not-found") throw error;
      }
      setGistId("");
    }
    const found = await findGist();
    if (found) setGistId(found.id);
    return found;
  }

  const info = gist => ({gistId: gist.id, updatedAt: gist.updated_at ?? gist.created_at ?? null});

  // 查看雲端目前有沒有存檔（上傳前讓玩家確認用）。
  async function status() {
    const gist = await locate();
    return gist ? info(gist) : null;
  }

  async function upload(text) {
    const files = {[cloudFileName]: {content: text}};
    const existing = await locate();
    const gist = existing
      ? await json("PATCH", `${api}/gists/${encodeURIComponent(existing.id)}`, {body: {files}})
      : await json("POST", `${api}/gists`, {body: {description: cloudDescription, public: false, files}});
    if (!ownsSave(gist)) throw new CloudError("bad-response");
    setGistId(gist.id);
    return {...info(gist), created: !existing};
  }

  async function download() {
    const gist = await locate();
    if (!gist) throw new CloudError("not-found");
    const file = gist.files[cloudFileName];
    let text = file.content;
    if (file.truncated || typeof text !== "string") {
      if (typeof file.raw_url !== "string" || !file.raw_url.startsWith("https://")) throw new CloudError("bad-response");
      // 原始檔網址不需要 token，不把 token 送到 api.github.com 以外的地方。
      const raw = await request("GET", file.raw_url, {auth: false});
      text = await raw.text();
    }
    if (typeof text !== "string" || !text) throw new CloudError("bad-response");
    if (text.length > maxCloudBytes) throw new CloudError("too-large");
    return {text, ...info(gist)};
  }

  // 只驗證 token 能不能用；回傳目前雲端存檔資訊（沒有則 null）。
  async function verify(value) {
    const token = normalizeToken(value);
    const found = await findGist(token);
    return found ? info(found) : null;
  }

  return {getToken, getGistId, setToken, clearToken, status, upload, download, verify};
}
