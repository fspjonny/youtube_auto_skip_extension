/**
 * YouTube Auto Skip
 * Author: Fábio S. Pedro
 * versão: 8 (19-03-2026)
 *
 * Este script é responsável por gerenciar a interface do popup da extensão, 
 * exibindo o status atual e permitindo ao usuário ativar ou desativar a 
 * funcionalidade de pular anúncios no YouTube. 
 * Ele se comunica com o background script para obter o estado atual 
 * e atualizar a interface em tempo real.
 */

function formatDate(timestamp) {
  if (!timestamp) {
    return "---";
  }
  return new Date(timestamp).toLocaleTimeString("pt-BR");
}

function setBadge(element, text, variant) {
  element.textContent = text;
  element.className = `badge badge-${variant}`;
}

function render(state) {
  document.getElementById("enabled-toggle").checked = Boolean(state.enabled);

  if (!state.enabled) {
    document.getElementById("subtitle").textContent = "Extensão desligada.";
    setBadge(document.getElementById("status-badge"), "OFF", "gray");
  } else if (!state.isYoutubePage) {
    document.getElementById("subtitle").textContent = "Abra uma aba do YouTube para monitorar.";
    setBadge(document.getElementById("status-badge"), "OFF", "gray");
  } else {
    document.getElementById("subtitle").textContent = "Monitorando anúncios nesta aba.";
    setBadge(document.getElementById("status-badge"), "ON", "red");
  }

  document.getElementById("page-status").textContent = state.isYoutubePage ? "YouTube detectado" : "Fora do YouTube";
  document.getElementById("ad-status").textContent = state.adDetected ? "Sim" : "Não";
  document.getElementById("skip-status").textContent = state.skipAvailable ? "Disponível" : "Não visível";
  document.getElementById("trying-status").textContent = state.tryingClick ? "Sim" : "Não";
  document.getElementById("click-count").textContent = String(state.clickCount || 0);
  document.getElementById("last-skip").textContent = formatDate(state.lastSkipAt);
  document.getElementById("last-result").textContent = state.lastClickResult || "---";
  document.getElementById("last-target").textContent = state.lastTargetInfo || "---";
}

function loadState() {
  chrome.runtime.sendMessage({ type: "POPUP_GET_STATE" }, (response) => {
    if (chrome.runtime.lastError || !response) {
      return;
    }
    render(response);
  });
}

document.getElementById("enabled-toggle").addEventListener("change", (event) => {
  chrome.runtime.sendMessage(
    { type: "SET_ENABLED", enabled: event.target.checked },
    () => { loadState(); }
  );
});

loadState();
setInterval(loadState, 500);
