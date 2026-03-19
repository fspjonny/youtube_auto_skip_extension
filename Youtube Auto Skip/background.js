/**
 * YouTube Auto Skip
 * Author: Fábio S. Pedro
 * versão: 8 (19-03-2026)
 *
 * Extensão para Chrome que detecta anúncios no YouTube e clica 
 * automaticamente no botão "Pular Anúncio" quando disponível.
 */

const DEFAULT_STATE = { enabled: true };
const TAB_STATE = new Map();
const DEBUGGER_VERSION = "1.3";
const ATTACHED_TABS = new Set();

const ICONS = {
  active: {
    "16": "icons/icon-red-16.png",
    "32": "icons/icon-red-32.png",
    "48": "icons/icon-red-48.png",
    "128": "icons/icon-red-128.png"
  },
  inactive: {
    "16": "icons/icon-gray-16.png",
    "32": "icons/icon-gray-32.png",
    "48": "icons/icon-gray-48.png",
    "128": "icons/icon-gray-128.png"
  }
};

function isYoutubeUrl(url) {
  return typeof url === "string" && /^https?:\/\/www\.youtube\.com\//i.test(url);
}

function safeSend(sendResponse, payload) {
  try {
    sendResponse(payload);
  } catch (_) {}
}

async function getEnabled() {
  const data = await chrome.storage.sync.get(DEFAULT_STATE);
  return Boolean(data.enabled);
}

async function setEnabled(enabled) {
  await chrome.storage.sync.set({ enabled: Boolean(enabled) });
}

async function getVisualState(tabId) {
  const enabled = await getEnabled();
  const tab = await chrome.tabs.get(tabId).catch(() => null);

  if (!tab || !enabled || !isYoutubeUrl(tab.url)) {
    return {
      iconState: "inactive",
      badgeText: "OFF",
      badgeColor: "#6b7280",
      title: "YouTube Auto Skip - Inativo"
    };
  }

  return {
    iconState: "active",
    badgeText: "ON",
    badgeColor: "#d93025",
    title: "YouTube Auto Skip - Ativo"
  };
}

async function updateAction(tabId) {
  if (typeof tabId !== "number") return;

  const visual = await getVisualState(tabId);

  await chrome.action.setIcon({ tabId, path: ICONS[visual.iconState] }).catch(() => {});
  await chrome.action.setBadgeText({ tabId, text: visual.badgeText }).catch(() => {});
  await chrome.action.setBadgeBackgroundColor({ tabId, color: visual.badgeColor }).catch(() => {});
  await chrome.action.setTitle({ tabId, title: visual.title }).catch(() => {});
}

async function refreshAllTabs() {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const tab of tabs) {
    if (typeof tab.id === "number") {
      await updateAction(tab.id);
    }
  }
}

async function attachDebugger(tabId) {
  if (ATTACHED_TABS.has(tabId)) {
    return true;
  }

  try {
    await chrome.debugger.attach({ tabId }, DEBUGGER_VERSION);
    ATTACHED_TABS.add(tabId);
    return true;
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("Another debugger is already attached")) {
      ATTACHED_TABS.add(tabId);
      return true;
    }
    return false;
  }
}

async function detachDebugger(tabId) {
  if (!ATTACHED_TABS.has(tabId)) {
    return;
  }

  try {
    await chrome.debugger.detach({ tabId });
  } catch (_) {
  } finally {
    ATTACHED_TABS.delete(tabId);
  }
}

async function dispatchCdpClick(tabId, x, y) {
  const ok = await attachDebugger(tabId);
  if (!ok) {
    return { clicked: false, method: "debugger-attach-failed" };
  }

  try {
    await chrome.debugger.sendCommand(
      { tabId },
      "Input.dispatchMouseEvent",
      { type: "mouseMoved", x, y, button: "none", buttons: 0, clickCount: 0 }
    );

    await chrome.debugger.sendCommand(
      { tabId },
      "Input.dispatchMouseEvent",
      { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 }
    );

    await chrome.debugger.sendCommand(
      { tabId },
      "Input.dispatchMouseEvent",
      { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 }
    );

    return { clicked: true, method: "cdp-mouse" };
  } catch (error) {
    return {
      clicked: false,
      method: "cdp-error",
      error: String(error?.message || error || "unknown")
    };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.sync.get(DEFAULT_STATE);
  if (typeof data.enabled !== "boolean") {
    await chrome.storage.sync.set(DEFAULT_STATE);
  }
  await refreshAllTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  await refreshAllTabs();
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await updateAction(tabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status === "complete" || changeInfo.url) {
    await updateAction(tabId);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await detachDebugger(tabId);
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === "sync" && changes.enabled) {
    const enabled = Boolean(changes.enabled.newValue);
    if (!enabled) {
      for (const tabId of Array.from(ATTACHED_TABS)) {
        await detachDebugger(tabId);
      }
    }
    await refreshAllTabs();
  }
});

chrome.debugger.onDetach.addListener((source) => {
  if (typeof source?.tabId === "number") {
    ATTACHED_TABS.delete(source.tabId);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message?.type === "GET_ENABLED") {
      safeSend(sendResponse, { enabled: await getEnabled() });
      return;
    }

    if (message?.type === "SET_ENABLED") {
      await setEnabled(Boolean(message.enabled));
      safeSend(sendResponse, { ok: true });
      return;
    }

    if (message?.type === "CLICK_SKIP") {
      const tabId = sender.tab?.id;
      if (typeof tabId !== "number") {
        safeSend(sendResponse, { ok: false, clicked: false, method: "no-tab" });
        return;
      }

      const x = Number(message.x);
      const y = Number(message.y);

      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        safeSend(sendResponse, { ok: false, clicked: false, method: "invalid-coords" });
        return;
      }

      const result = await dispatchCdpClick(tabId, x, y);
      safeSend(sendResponse, { ok: true, x, y, ...result });
      return;
    }

    if (message?.type === "CONTENT_STATUS") {
      const tabId = sender.tab?.id;
      if (typeof tabId === "number") {
        TAB_STATE.set(tabId, {
          isYoutubePage: Boolean(message.isYoutubePage),
          adDetected: Boolean(message.adDetected),
          skipAvailable: Boolean(message.skipAvailable),
          tryingClick: Boolean(message.tryingClick),
          clickCount: Number(message.clickCount || 0),
          lastSkipAt: message.lastSkipAt || null,
          lastClickResult: message.lastClickResult || "none",
          lastTargetInfo: message.lastTargetInfo || "---"
        });
        await updateAction(tabId);
      }
      safeSend(sendResponse, { ok: true });
      return;
    }

    if (message?.type === "POPUP_GET_STATE") {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const enabled = await getEnabled();
      const state = tab?.id ? TAB_STATE.get(tab.id) : null;

      safeSend(sendResponse, {
        enabled,
        isYoutubePage: Boolean(tab && isYoutubeUrl(tab.url)),
        adDetected: Boolean(state?.adDetected),
        skipAvailable: Boolean(state?.skipAvailable),
        tryingClick: Boolean(state?.tryingClick),
        clickCount: Number(state?.clickCount || 0),
        lastSkipAt: state?.lastSkipAt || null,
        lastClickResult: state?.lastClickResult || "none",
        lastTargetInfo: state?.lastTargetInfo || "---"
      });
      return;
    }

    safeSend(sendResponse, { ok: false });
  })();

  return true;
});
