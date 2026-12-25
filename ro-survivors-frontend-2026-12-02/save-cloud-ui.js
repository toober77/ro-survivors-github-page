// Fork-only UI helpers for GitHub Gist cloud save:
//   1. Loading spinner + progress bar for upload/download/restore buttons & dialogs
//   2. In-game (Prontera / town lobby) top-right "Restore" button with cloud save timestamp
//      and automatic re-entry into the active character after restore.
// Kept in a standalone file and lazy-loaded so index.html, standalone-content.css and build/
// stay untouched and the title screen request budget (tests/startup-browser.mjs) stays unchanged.

const styleId = "fork-cloud-ui-style";
const restoreButtonId = "fork-cloud-restore";

const styles = `
@keyframes fork-cloud-spin {
  to { transform: rotate(360deg); }
}
@keyframes fork-cloud-bar {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(240%); }
}
.fork-cloud-loading {
  position: relative;
  overflow: hidden;
}
.fork-cloud-loading::before {
  content: "";
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 6px;
  vertical-align: -2px;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  box-sizing: border-box;
  animation: fork-cloud-spin 0.7s linear infinite;
}
.fork-cloud-loading::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: 0;
  width: 45%;
  height: 3px;
  background: linear-gradient(90deg, transparent, currentColor, transparent);
  opacity: 0.8;
  animation: fork-cloud-bar 1.1s ease-in-out infinite;
}
.fork-cloud-progress {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 6px 0;
}
.fork-cloud-progress-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
}
.fork-cloud-progress-spinner {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  border: 2.5px solid var(--ro-blue-2, #3a5bb4);
  border-top-color: transparent;
  border-radius: 50%;
  box-sizing: border-box;
  animation: fork-cloud-spin 0.7s linear infinite;
}
.fork-cloud-progress-track {
  position: relative;
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: rgba(58, 91, 180, 0.18);
  overflow: hidden;
}
.fork-cloud-progress-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 42%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--ro-blue-2, #3a5bb4), var(--ro-blue-1, #6f8fd8), var(--ro-blue-2, #3a5bb4));
  animation: fork-cloud-bar 1.1s ease-in-out infinite;
}
#${restoreButtonId} {
  position: absolute;
  top: 56px;
  right: 12px;
  pointer-events: auto;
  margin: 0;
  z-index: 2;
  white-space: nowrap;
}
@media (max-width: 720px), (max-height: 500px) {
  #${restoreButtonId} {
    top: 12px;
    right: 12px;
  }
}
html.phone-ui body:not(.in-south-gate-town) #lobby-ui #${restoreButtonId} {
  position: fixed;
  top: calc(var(--ph-top, 10px) + 100px);
  right: var(--ph-right, 10px);
  zoom: 1;
  min-height: 36px;
  padding: 6px 12px;
  font-size: 13px;
  font-weight: 800;
  background: var(--ph-chrome, #edf4ff);
  color: var(--ph-ink, #253b69);
  border: 1px solid #647da8;
  border-radius: 10px;
  box-shadow: var(--ph-shadow, 0 2px 6px #17315f40);
}
`;

export function ensureCloudUiStyles() {
  if (typeof document === "undefined" || document.getElementById(styleId)) return;
  const style = document.createElement("style");
  style.id = styleId;
  style.textContent = styles;
  document.head.appendChild(style);
}

export function setButtonLoading(button, loading, loadingLabel) {
  if (!button) return;
  ensureCloudUiStyles();
  if (loading) {
    if (button.dataset.forkOrigLabel === undefined) {
      button.dataset.forkOrigLabel = button.textContent ?? "";
    }
    button.classList.add("fork-cloud-loading");
    button.setAttribute("aria-busy", "true");
    if (loadingLabel) button.textContent = loadingLabel;
  } else {
    button.classList.remove("fork-cloud-loading");
    button.removeAttribute("aria-busy");
    if (button.dataset.forkOrigLabel !== undefined) {
      button.textContent = button.dataset.forkOrigLabel;
      delete button.dataset.forkOrigLabel;
    }
  }
}

export function showCloudProgressDialog(dialog, title, message) {
  ensureCloudUiStyles();
  dialog(title, "", []);
  const body = document.getElementById("npc-text");
  if (!body) return;
  const box = document.createElement("div");
  box.className = "fork-cloud-progress";
  box.setAttribute("role", "status");
  box.setAttribute("aria-live", "polite");

  const row = document.createElement("div");
  row.className = "fork-cloud-progress-row";
  const spinner = document.createElement("span");
  spinner.className = "fork-cloud-progress-spinner";
  spinner.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = message;
  row.append(spinner, label);

  const track = document.createElement("div");
  track.className = "fork-cloud-progress-track";
  const fill = document.createElement("div");
  fill.className = "fork-cloud-progress-fill";
  track.appendChild(fill);

  box.append(row, track);
  body.appendChild(box);
}

export function findRestoreTarget(characters, activeCharacter) {
  if (!Array.isArray(characters) || !characters.length || !activeCharacter) return null;
  if (activeCharacter.id) {
    const byId = characters.find(character => character && character.id === activeCharacter.id);
    if (byId) return byId;
  }
  if (activeCharacter.name) {
    const byName = characters.find(character => character && character.name === activeCharacter.name);
    if (byName) return byName;
  }
  return null;
}

function nextFrame() {
  return new Promise(resolve => requestAnimationFrame(resolve));
}

async function waitForSelector(predicate, maxFrames = 45) {
  for (let i = 0; i < maxFrames; i++) {
    const found = predicate();
    if (found) return found;
    await nextFrame();
  }
  return null;
}

export function createLobbyRestoreController({
  dialog,
  showMessage,
  formatTime,
  describeCharacter,
  downloadCloudSave,
  applyRestoredSave,
  getActiveCharacter,
  hasToken,
  isBusy,
  showError,
  charactersKey,
  runPrefix,
}) {
  ensureCloudUiStyles();
  const lobbyUi = document.getElementById("lobby-ui");
  if (!lobbyUi) return {syncVisibility() {}};

  let button = document.getElementById(restoreButtonId);
  if (!button) {
    button = document.createElement("button");
    button.id = restoreButtonId;
    button.type = "button";
    button.className = "ro-btn small fork-cloud-restore hidden";
    button.textContent = "Restore";
    button.title = "從雲端還原存檔";
    button.setAttribute("aria-label", "從雲端還原存檔");
    lobbyUi.appendChild(button);
  }

  const restoreTitle = "雲端還原（Restore）";
  const inLobby = () => !lobbyUi.classList.contains("hidden");
  let localBusy = false;

  function syncVisibility() {
    button.classList.toggle("hidden", !hasToken());
  }

  async function autoEnterCharacter(target) {
    const slotEl = await waitForSelector(() => {
      const charselect = document.getElementById("charselect");
      if (!charselect || charselect.classList.contains("hidden")) return null;
      return document.querySelector(`#slots .slot[data-i="${target.slot}"]`);
    });
    if (!slotEl) return false;
    if (!slotEl.classList.contains("selected")) {
      slotEl.click();
      await nextFrame();
    }
    const playButton = document.getElementById("btn-play");
    if (!playButton || playButton.disabled) return false;
    playButton.click();
    return true;
  }

  async function confirmAndRestore(save, target) {
    const ok = await applyRestoredSave(save);
    if (!ok) return;
    if (!target) {
      showMessage(restoreTitle, "雲端存檔已還原，原本的角色不在雲端存檔中，請重新選擇角色。");
      return;
    }
    const entered = await autoEnterCharacter(target);
    if (!entered) {
      showMessage(restoreTitle, `雲端存檔已還原，請手動選擇「${target.name}」進入遊戲。`);
    }
  }

  async function handleRestoreClick() {
    if (localBusy || isBusy() || !inLobby()) return;
    localBusy = true;
    button.disabled = true;
    setButtonLoading(button, true, "讀取中…");
    let downloaded;
    try {
      downloaded = await downloadCloudSave();
    } catch (error) {
      showError(restoreTitle, error);
      return;
    } finally {
      localBusy = false;
      setButtonLoading(button, false);
      button.disabled = false;
    }
    if (!downloaded || !inLobby()) return;

    const {save, remote} = downloaded;
    const characters = save.data[charactersKey] ?? [];
    const runs = characters.filter(character => save.data[runPrefix + character.id]).length;
    const active = getActiveCharacter();
    const target = findRestoreTarget(characters, active);

    dialog(restoreTitle, "", [
      {label: "取消"},
      {label: "確認還原", primary: true, run: () => void confirmAndRestore(save, target)},
    ]);
    const body = document.getElementById("npc-text");
    if (!body) return;
    body.closest(".ro-body")?.scrollTo?.(0, 0);
    document.querySelector("#npc-options button")?.focus();

    const warning = document.createElement("p");
    warning.className = "save-warning";
    warning.textContent = target
      ? `確認後會直接覆蓋本機進度（不備份），並自動重新進入角色「${target.name}」。`
      : "確認後會直接覆蓋本機進度（不備份）；原本角色不在雲端存檔中，還原後將停留在角色選擇畫面。";
    body.appendChild(warning);

    const savedAt = document.createElement("p");
    savedAt.textContent = `雲端存檔時間 · ${formatTime(save.exportedAt)}`;
    body.appendChild(savedAt);

    if (remote?.updatedAt) {
      const updated = document.createElement("p");
      updated.textContent = `雲端更新時間 · ${formatTime(remote.updatedAt)}`;
      body.appendChild(updated);
    }

    const summary = document.createElement("p");
    summary.textContent = `角色 ${characters.length} · 未完成的關卡 ${runs}`;
    body.appendChild(summary);

    if (characters.length) {
      const list = document.createElement("ul");
      const sorted = [...characters].sort((left, right) => left.slot - right.slot);
      for (const character of sorted) {
        const row = document.createElement("li");
        const currentMark = target && character.id === target.id ? "（將自動進入）" : "";
        row.textContent = `${character.name} · ${describeCharacter(character)} · Lv ${character.level ?? 1}${currentMark}`;
        list.appendChild(row);
      }
      body.appendChild(list);
    }
  }

  button.onclick = () => void handleRestoreClick();
  syncVisibility();
  return {syncVisibility};
}
