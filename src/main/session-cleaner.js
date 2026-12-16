const STORAGES_TO_CLEAR = [
  'cookies',
  'filesystem',
  'indexdb',
  'localstorage',
  'shadercache',
  'websql',
  'serviceworkers',
  'cachestorage',
];

/**
 * Limpa carrinho, sessao, cookies, cache e armazenamento local do cliente
 * anterior antes de retornar a tela inicial do cardapio.
 */
async function clearCustomerSession(browserWindow) {
  if (!browserWindow || browserWindow.isDestroyed()) {
    return;
  }

  const { webContents } = browserWindow;
  if (!webContents || webContents.isDestroyed()) {
    return;
  }

  const currentUrl = webContents.getURL();
  if (currentUrl && (currentUrl.startsWith('http://') || currentUrl.startsWith('https://'))) {
    try {
      await webContents.executeJavaScript(
        'try { window.localStorage && localStorage.clear(); window.sessionStorage && sessionStorage.clear(); } catch (_) {}',
        true,
      );
    } catch {
      // Ignora caso o renderer esteja em transicao ou tenha falhado ao carregar.
    }
  }

  const { session } = webContents;
  await session.clearStorageData({ storages: STORAGES_TO_CLEAR });
  await session.clearCache();
  await session.clearAuthCache();
}

module.exports = {
  STORAGES_TO_CLEAR,
  clearCustomerSession,
};
