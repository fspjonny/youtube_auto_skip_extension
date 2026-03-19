/**
 * YouTube Auto Skip
 * Author: Fábio S. Pedro
 * versão: 8 (19-03-2026)
 *
 * Este script é injetado nas páginas do YouTube para detectar 
 * anúncios e clicar automaticamente no botão "Pular Anúncio" quando disponível.
 * Ele se comunica com o popup e o background script para obter configurações e enviar status.
 */

(() => {
  "use strict";

  const POLL_INTERVAL_MS = 250;
  const STATUS_INTERVAL_MS = 500;
  const CLICK_COOLDOWN_MS = 900;

  let lastSkipAt = 0;
  let clickCount = 0;
  let tryingClick = false;
  let lastClickResult = "none";
  let lastTargetInfo = "---";

  function safeSendMessage(payload, callback = null) {
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          return;
        }
        if (typeof callback === "function") {
          callback(response);
        }
      });
    } catch (_) {
    }
  }

  function isYoutubePage() {
    return /^https?:\/\/www\.youtube\.com\//i.test(window.location.href);
  }

  function getEnabled(callback) {
    safeSendMessage({ type: "GET_ENABLED" }, (response) => {
      callback(Boolean(response?.enabled));
    });
  }

  function isVisible(element) {
    if (!element || !element.isConnected) {
      return false;
    }

    const style = window.getComputedStyle(element);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.pointerEvents === "none"
    ) {
      return false;
    }

    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getSkipButton() {
    const selectors = [
      "button.ytp-skip-ad-button.ytp-ad-component--clickable",
      "button.ytp-skip-ad-button",
      ".ytp-skip-ad button"
    ];

    for (const selector of selectors) {
      const button = document.querySelector(selector);
      if (!button || !isVisible(button)) {
        continue;
      }

      const text = (button.textContent || "").trim().toLowerCase();
      if (!text || text.includes("pular") || text.includes("skip")) {
        return button;
      }
    }

    return null;
  }

  function isAdDetected() {
    return Boolean(
      document.querySelector(".video-ads.ytp-ad-module, .ad-showing, .ytp-ad-player-overlay-layout")
    );
  }

  function sendStatus() {
    safeSendMessage({
      type: "CONTENT_STATUS",
      isYoutubePage: isYoutubePage(),
      adDetected: isAdDetected(),
      skipAvailable: Boolean(getSkipButton()),
      tryingClick,
      clickCount,
      lastSkipAt: lastSkipAt || null,
      lastClickResult,
      lastTargetInfo
    });
  }

  function tick() {
    getEnabled((enabled) => {
      if (!enabled) {
        tryingClick = false;
        lastClickResult = "disabled";
        return;
      }

      const button = getSkipButton();
      tryingClick = false;

      if (!button) {
        lastClickResult = "no-button";
        lastTargetInfo = "---";
        return;
      }

      const now = Date.now();
      if (now - lastSkipAt < CLICK_COOLDOWN_MS) {
        return;
      }

      const rect = button.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);

      tryingClick = true;
      lastClickResult = "attempting";
      lastTargetInfo = `BUTTON | ${x},${y} | ${button.className || "no-class"}`;

      safeSendMessage({ type: "CLICK_SKIP", x, y }, (response) => {
        tryingClick = false;

        if (response?.clicked) {
          lastSkipAt = Date.now();
          clickCount += 1;
          lastClickResult = response.method || "clicked";
          lastTargetInfo = `CDP | ${response.x},${response.y} | success`;
          sendStatus();
          return;
        }

        lastClickResult = response?.method || "failed";
        lastTargetInfo = `CDP | ${response?.x ?? "?"},${response?.y ?? "?"} | ${response?.error || "no-error-text"}`;
        sendStatus();
      });
    });
  }

  function boot() {
    tick();
    sendStatus();

    setInterval(tick, POLL_INTERVAL_MS);
    setInterval(sendStatus, STATUS_INTERVAL_MS);

    document.addEventListener("yt-navigate-finish", () => {
      setTimeout(tick, 100);
      setTimeout(tick, 400);
      setTimeout(sendStatus, 500);
    }, true);

    window.addEventListener("focus", () => {
      tick();
      sendStatus();
    }, true);

    document.addEventListener("visibilitychange", () => {
      tick();
      sendStatus();
    }, true);
  }

  boot();
})();
