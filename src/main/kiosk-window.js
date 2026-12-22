const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { BrowserWindow, ipcMain } = require('electron');
const { verifyPassword } = require('./auth');
const { isAllowedNavigation, classifyShortcut } = require('./navigation');
const { InactivityController } = require('./inactivity');
const { RetryController, probeUrlReachable } = require('./retry');
const { clearCustomerSession } = require('./session-cleaner');
const { ERROR_MESSAGES: IFOOD_ERROR_MESSAGES } = require('./ifood-service');
const { canApplyAppearance, tokensForAppearance } = require('./appearance');

const RENDERER_DIR = path.join(__dirname, '..', 'renderer');
const ERROR_HTML_PATH = path.join(RENDERER_DIR, 'error.html');
const CONFIG_ERROR_HTML_PATH = path.join(RENDERER_DIR, 'config-error.html');
const ADMIN_EXIT_HTML_PATH = path.join(RENDERER_DIR, 'admin-exit.html');
const KIOSK_PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'kiosk-preload.js');
const ADMIN_PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'admin-preload.js');

const ERROR_FILE_URL = pathToFileURL(ERROR_HTML_PATH).href;
const CONFIG_ERROR_FILE_URL = pathToFileURL(CONFIG_ERROR_HTML_PATH).href;
const ADMIN_EXIT_FILE_URL = pathToFileURL(ADMIN_EXIT_HTML_PATH).href;

function isFromFileUrl(event, expectedFileUrl) {
  const frameUrl = event && event.senderFrame ? event.senderFrame.url : '';
  return frameUrl === expectedFileUrl || frameUrl.startsWith(`${expectedFileUrl}?`);
}

class KioskController {
  constructor({ app, config, iconPath, ifoodService = null, appearanceService = null }) {
    this.app = app;
    this.config = config;
    this.iconPath = iconPath;
    this.ifoodService = ifoodService;
    this.appearanceService = appearanceService;
    // Aparência aplicada nas telas próprias e a pendente: troca de tema
    // nunca acontece no meio de um pedido (viewMode "menu"); fica pendente
    // até a tela inicial/ocioso ou uma tela própria.
    this.appliedAppearance = appearanceService
      ? appearanceService.getCurrent()
      : tokensForAppearance(null);
    this.pendingAppearance = null;
    if (appearanceService) {
      appearanceService.onChange = (state) => this.handleAppearanceChange(state);
    }

    this.window = null;
    this.adminWindow = null;
    this.viewMode = 'init'; // 'init' | 'loading-home' | 'menu' | 'offline' | 'config-error'
    this.isResetting = false;
    this.expectingLocalScreen = false;
    this.lastMainFrameStatus = 200;
    this.adminExitAuthorized = false;
    this.disposed = false;

    this.inactivityController = new InactivityController({
      timeoutMs: config.inactivityMs,
      onTimeout: () => {
        void this.resetToHome();
      },
    });

    this.retryController = new RetryController({
      intervalMs: config.retryMs,
      checkReachable: () => probeUrlReachable(this.config.targetUrl),
      onRecovered: () => this.resetToHome(),
      onTick: (state) => this._sendErrorCountdown(state),
    });

    this._ipcCleanup = [];
  }

  isAuthorizedToQuit() {
    return this.adminExitAuthorized;
  }

  authorizeExternalShutdown() {
    this.adminExitAuthorized = true;
  }

  /** Nova aparência vinda do núcleo: aplica já ou deixa pendente. */
  handleAppearanceChange(state) {
    if (this.disposed || !state) {
      return;
    }
    const adminWindowOpen = Boolean(this.adminWindow && !this.adminWindow.isDestroyed());
    if (canApplyAppearance({ viewMode: this.viewMode, adminWindowOpen })) {
      this._applyAppearance(state);
    } else {
      this.pendingAppearance = state;
    }
  }

  /** Aplica a pendente quando o totem volta a um momento seguro. */
  _applyPendingAppearance() {
    if (!this.pendingAppearance) {
      return;
    }
    const adminWindowOpen = Boolean(this.adminWindow && !this.adminWindow.isDestroyed());
    if (!canApplyAppearance({ viewMode: this.viewMode, adminWindowOpen })) {
      return;
    }
    const pending = this.pendingAppearance;
    this.pendingAppearance = null;
    this._applyAppearance(pending);
  }

  _applyAppearance(state) {
    this.appliedAppearance = state;
    const background = state.tokens && state.tokens['--app-bg'];
    if (background) {
      if (this.window && !this.window.isDestroyed()) {
        this.window.setBackgroundColor(background);
      }
      if (this.adminWindow && !this.adminWindow.isDestroyed()) {
        this.adminWindow.setBackgroundColor(background);
      }
    }
    // Só as telas próprias locais recebem os tokens; nada é injetado na
    // página remota do cardápio (que já vem temada pelo cardápio web).
    if (
      this.window &&
      !this.window.isDestroyed() &&
      (this.viewMode === 'offline' || this.viewMode === 'config-error')
    ) {
      this.window.webContents.send('totem:appearance-changed', state);
    }
    if (this.adminWindow && !this.adminWindow.isDestroyed()) {
      this.adminWindow.webContents.send('totem:appearance-changed', state);
    }
  }

  async start() {
    this._registerIpcHandlers();
    this.window = this._createKioskWindow();
    if (this.appearanceService) {
      // Busca inicial + polling no núcleo; falha mantém cache/padrão.
      this.appearanceService.start();
    }

    if (!this.config.isValid) {
      await this._showConfigErrorScreen();
      return;
    }

    await this.resetToHome();
  }

  _createKioskWindow() {
    const win = new BrowserWindow({
      title: 'Appetito Totem',
      icon: this.iconPath,
      kiosk: true,
      fullscreen: true,
      frame: false,
      autoHideMenuBar: true,
      closable: false,
      minimizable: false,
      maximizable: false,
      resizable: false,
      movable: false,
      backgroundColor: this.appliedAppearance.tokens['--app-bg'],
      show: true,
      webPreferences: {
        preload: KIOSK_PRELOAD_PATH,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: this.app.isPackaged ? false : process.env.APPETITO_TOTEM_ALLOW_DEVTOOLS === '1',
      },
    });

    win.setMenuBarVisibility(false);
    win.setFullScreen(true);

    win.on('page-title-updated', (event) => {
      event.preventDefault();
    });

    win.on('close', (event) => {
      if (!this.adminExitAuthorized) {
        event.preventDefault();
      }
    });

    win.on('closed', () => {
      this.window = null;
    });

    const { webContents } = win;

    webContents.on('context-menu', (event) => {
      event.preventDefault();
    });

    webContents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });

    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    webContents.on('will-navigate', (event, url) => {
      if (url === 'about:blank' && this.isResetting) {
        return;
      }
      if (!this.config.isValid || !isAllowedNavigation(url, this.config.allowedOrigin)) {
        event.preventDefault();
      }
    });

    webContents.on('will-redirect', (event, url) => {
      if (!this.config.isValid || !isAllowedNavigation(url, this.config.allowedOrigin)) {
        event.preventDefault();
      }
    });

    webContents.on('before-input-event', (event, input) => {
      const action = classifyShortcut(input, process.platform);
      if (action === 'admin-exit') {
        event.preventDefault();
        this._openAdminExitModal();
        return;
      }
      if (action === 'block') {
        event.preventDefault();
        return;
      }
      if (input.type === 'keyDown' && this.viewMode === 'menu' && !this.adminWindow) {
        this.inactivityController.recordActivity();
      }
    });

    webContents.on('did-start-navigation', (_event, url, _isInPlace, isMainFrame) => {
      if (!isMainFrame || this.isResetting || this.expectingLocalScreen) {
        return;
      }
      if (url === ERROR_FILE_URL || url.startsWith(`${ERROR_FILE_URL}?`)) {
        void this.resetToHome();
      }
    });

    webContents.on('did-navigate', (_event, url, httpResponseCode) => {
      if (url.startsWith('http://') || url.startsWith('https://')) {
        this.lastMainFrameStatus = httpResponseCode;
      }
      if (this.isResetting || this.expectingLocalScreen) {
        return;
      }
      if (
        this.config.isValid &&
        (url.startsWith('http://') || url.startsWith('https://')) &&
        httpResponseCode >= 400
      ) {
        void this._showOfflineScreen();
        return;
      }
      if (this.viewMode === 'menu' && isAllowedNavigation(url, this.config.allowedOrigin)) {
        if (url !== this.config.targetUrl) {
          this.inactivityController.recordActivity();
        }
      }
    });

    webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame && this.viewMode === 'menu' && !this.isResetting) {
        if (url !== this.config.targetUrl) {
          this.inactivityController.recordActivity();
        }
      }
    });

    webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3 || this.isResetting || this.expectingLocalScreen) {
        return;
      }
      if (validatedURL === 'about:blank') {
        return;
      }
      if (this.config.isValid) {
        void this._showOfflineScreen();
      }
    });

    webContents.on('did-finish-load', async () => {
      if (!this.window || this.window.isDestroyed()) {
        return;
      }

      try {
        await webContents.setVisualZoomLevelLimits(1, 1);
      } catch {
        // Ignora caso a janela esteja sendo encerrada.
      }

      if (this.isResetting || this.expectingLocalScreen) {
        return;
      }

      if (this.viewMode === 'menu') {
        try {
          const navType = await webContents.executeJavaScript(
            "performance.getEntriesByType('navigation')[0]?.type || 'navigate'",
            true,
          );
          if (navType === 'reload') {
            await this.resetToHome();
          }
        } catch {
          // Ignora falha de leitura de performance em transicao.
        }
      }
    });

    webContents.on('render-process-gone', () => {
      if (this.disposed) {
        return;
      }
      if (this.config.isValid) {
        void this.resetToHome();
      } else {
        void this._showConfigErrorScreen();
      }
    });

    return win;
  }

  async resetToHome() {
    if (this.disposed || !this.window || this.window.isDestroyed() || !this.config.isValid) {
      return;
    }
    if (this.isResetting) {
      return;
    }

    this.isResetting = true;
    this.retryController.stop();
    this.inactivityController.pause();
    this.inactivityController.reset();
    this.viewMode = 'loading-home';

    try {
      await clearCustomerSession(this.window);

      if (!this.window || this.window.isDestroyed()) {
        return;
      }

      await this.window.loadURL('about:blank');

      if (!this.window || this.window.isDestroyed()) {
        return;
      }

      await clearCustomerSession(this.window);
      this.lastMainFrameStatus = 200;
      await this.window.loadURL(this.config.targetUrl);

      if (!this.window || this.window.isDestroyed()) {
        return;
      }

      if (this.lastMainFrameStatus >= 400) {
        this.isResetting = false;
        await this._showOfflineScreen();
        return;
      }

      this.viewMode = 'menu';
      // Tela inicial do próximo atendimento: momento seguro para a troca
      // visual pendente (a casca muda; o cardápio já vem temado da web).
      if (this.pendingAppearance) {
        const pending = this.pendingAppearance;
        this.pendingAppearance = null;
        this._applyAppearance(pending);
      }
      this.inactivityController.resume({ rearm: false });
    } catch {
      this.isResetting = false;
      await this._showOfflineScreen();
      return;
    } finally {
      this.isResetting = false;
    }
  }

  async _showOfflineScreen() {
    if (this.disposed || !this.window || this.window.isDestroyed()) {
      return;
    }
    if (this.viewMode === 'offline') {
      return;
    }

    this.viewMode = 'offline';
    this._applyPendingAppearance();
    this.inactivityController.pause();
    this.inactivityController.reset();

    this.expectingLocalScreen = true;
    try {
      await this.window.loadFile(ERROR_HTML_PATH);
    } finally {
      this.expectingLocalScreen = false;
    }

    if (!this.disposed && this.window && !this.window.isDestroyed()) {
      this.retryController.start();
    }
  }

  async _showConfigErrorScreen() {
    if (this.disposed || !this.window || this.window.isDestroyed()) {
      return;
    }

    this.viewMode = 'config-error';
    this._applyPendingAppearance();
    this.inactivityController.pause();
    this.retryController.stop();

    this.expectingLocalScreen = true;
    try {
      await this.window.loadFile(CONFIG_ERROR_HTML_PATH);
    } finally {
      this.expectingLocalScreen = false;
    }
  }

  _sendErrorCountdown(state) {
    if (!this.window || this.window.isDestroyed() || this.viewMode !== 'offline') {
      return;
    }
    this.window.webContents.send('totem:error-countdown', state);
  }

  _openAdminExitModal() {
    if (this.disposed || !this.window || this.window.isDestroyed()) {
      return;
    }
    if (this.adminWindow && !this.adminWindow.isDestroyed()) {
      this.adminWindow.focus();
      return;
    }

    this.inactivityController.pause();
    if (this.pendingAppearance) {
      const pending = this.pendingAppearance;
      this.pendingAppearance = null;
      this._applyAppearance(pending);
    }

    const modal = new BrowserWindow({
      parent: this.window,
      modal: true,
      alwaysOnTop: true,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      width: 480,
      height: 680,
      backgroundColor: this.appliedAppearance.tokens['--app-bg'],
      title: 'Saída Administrativa — Appetito Totem',
      webPreferences: {
        preload: ADMIN_PRELOAD_PATH,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: false,
      },
    });

    this.adminWindow = modal;

    modal.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    modal.webContents.on('will-navigate', (event) => event.preventDefault());
    modal.webContents.on('context-menu', (event) => event.preventDefault());
    modal.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        this._closeAdminExitModal();
      }
    });

    modal.on('closed', () => {
      this.adminWindow = null;
      if (!this.adminExitAuthorized && this.viewMode === 'menu') {
        this.inactivityController.resume();
      }
    });

    void modal.loadFile(ADMIN_EXIT_HTML_PATH);
  }

  _closeAdminExitModal() {
    if (this.adminWindow && !this.adminWindow.isDestroyed()) {
      this.adminWindow.close();
    }
  }

  _registerIpcHandlers() {
    const onActivity = (event) => {
      if (!this.window || this.window.isDestroyed()) {
        return;
      }
      if (event.sender !== this.window.webContents) {
        return;
      }
      if (this.viewMode === 'menu' && !this.adminWindow) {
        this.inactivityController.recordActivity();
      }
    };

    const onRetryNow = (event) => {
      if (!this.window || this.window.isDestroyed()) {
        return;
      }
      if (event.sender !== this.window.webContents || this.viewMode !== 'offline') {
        return;
      }
      if (!isFromFileUrl(event, ERROR_FILE_URL)) {
        return;
      }
      void this.retryController.triggerNow();
    };

    const handleGetErrorState = (event) => {
      if (!this.window || event.sender !== this.window.webContents || !isFromFileUrl(event, ERROR_FILE_URL)) {
        return null;
      }
      return {
        ...this.retryController.getState(),
        ifoodQueuePending: this.ifoodService ? this.ifoodService.getStatus().queuePending : 0,
      };
    };

    const handleGetAppearance = (event) => {
      const fromKioskLocalScreen =
        this.window &&
        event.sender === this.window.webContents &&
        (isFromFileUrl(event, ERROR_FILE_URL) || isFromFileUrl(event, CONFIG_ERROR_FILE_URL));
      const fromAdminScreen =
        this.adminWindow &&
        event.sender === this.adminWindow.webContents &&
        isFromFileUrl(event, ADMIN_EXIT_FILE_URL);
      if (!fromKioskLocalScreen && !fromAdminScreen) {
        return null;
      }
      return this.appliedAppearance;
    };

    const handleGetConfigErrors = (event) => {
      if (
        !this.window ||
        event.sender !== this.window.webContents ||
        !isFromFileUrl(event, CONFIG_ERROR_FILE_URL)
      ) {
        return null;
      }
      return {
        errors: this.config.errors,
        configPath: this.config.configPath,
      };
    };

    const handleAdminVerifyExit = (event, password) => {
      if (
        !this.adminWindow ||
        event.sender !== this.adminWindow.webContents ||
        !isFromFileUrl(event, ADMIN_EXIT_FILE_URL)
      ) {
        return { ok: false, message: 'Solicitação não autorizada.' };
      }

      if (!this.config.hasAdminPassword) {
        return {
          ok: false,
          message: 'Nenhuma senha administrativa foi configurada neste totem.',
        };
      }

      const valid = verifyPassword(password, this.config.adminPasswordHash);
      if (!valid) {
        return { ok: false, message: 'Senha administrativa incorreta.' };
      }

      this.adminExitAuthorized = true;
      this.dispose();
      setImmediate(() => {
        if (this.window && !this.window.isDestroyed()) {
          this.window.setClosable(true);
        }
        this.app.quit();
      });

      return { ok: true };
    };

    const onAdminCancel = (event) => {
      if (
        !this.adminWindow ||
        event.sender !== this.adminWindow.webContents ||
        !isFromFileUrl(event, ADMIN_EXIT_FILE_URL)
      ) {
        return;
      }
      this._closeAdminExitModal();
    };

    const isAdminSender = (event) =>
      Boolean(
        this.adminWindow &&
          event.sender === this.adminWindow.webContents &&
          isFromFileUrl(event, ADMIN_EXIT_FILE_URL),
      );
    const ifoodResult = (promise) =>
      Promise.resolve(promise)
        .then((value) => ({ ok: true, ...(value || {}) }))
        .catch((error) => ({
          ok: false,
          code: (error && error.code) || 'ifood_error',
          message:
            (error && IFOOD_ERROR_MESSAGES[error.code]) ||
            (error && error.message && !String(error.message).includes('_')
              ? error.message
              : 'Não foi possível concluir a operação do iFood.'),
        }));
    const guardIfood = (event) => isAdminSender(event) && this.ifoodService;
    const handleIfoodGetStatus = (event) => {
      if (!guardIfood(event)) return null;
      return this.ifoodService.getStatus();
    };
    const handleIfoodStartAuthorization = (event) => {
      if (!guardIfood(event)) return { ok: false, message: 'Solicitação não autorizada.' };
      return ifoodResult(this.ifoodService.startAuthorization());
    };
    const handleIfoodCompleteAuthorization = (event, code) => {
      if (!guardIfood(event)) return { ok: false, message: 'Solicitação não autorizada.' };
      return ifoodResult(this.ifoodService.completeAuthorization(code));
    };
    const handleIfoodSaveCredentials = (event, clientId, clientSecret) => {
      if (!guardIfood(event)) return { ok: false, message: 'Solicitação não autorizada.' };
      return ifoodResult(
        Promise.resolve().then(() =>
          this.ifoodService.setAppCredentials(clientId, clientSecret),
        ),
      );
    };
    const handleIfoodSaveNucleoToken = (event, token) => {
      if (!guardIfood(event)) return { ok: false, message: 'Solicitação não autorizada.' };
      return ifoodResult(
        Promise.resolve().then(() => {
          this.ifoodService.setNucleoToken(token);
          return this.ifoodService.refreshContext();
        }),
      );
    };

    ipcMain.on('totem:user-activity', onActivity);
    ipcMain.on('totem:retry-now', onRetryNow);
    ipcMain.on('totem:admin-cancel', onAdminCancel);
    ipcMain.handle('totem:get-error-state', handleGetErrorState);
    ipcMain.handle('totem:get-config-errors', handleGetConfigErrors);
    ipcMain.handle('totem:get-appearance', handleGetAppearance);
    ipcMain.handle('totem:admin-verify-exit', handleAdminVerifyExit);
    ipcMain.handle('totem:ifood-get-status', handleIfoodGetStatus);
    ipcMain.handle('totem:ifood-start-authorization', handleIfoodStartAuthorization);
    ipcMain.handle('totem:ifood-complete-authorization', handleIfoodCompleteAuthorization);
    ipcMain.handle('totem:ifood-save-credentials', handleIfoodSaveCredentials);
    ipcMain.handle('totem:ifood-save-nucleo-token', handleIfoodSaveNucleoToken);

    this._ipcCleanup.push(
      () => ipcMain.removeListener('totem:user-activity', onActivity),
      () => ipcMain.removeListener('totem:retry-now', onRetryNow),
      () => ipcMain.removeListener('totem:admin-cancel', onAdminCancel),
      () => ipcMain.removeHandler('totem:get-error-state'),
      () => ipcMain.removeHandler('totem:get-config-errors'),
      () => ipcMain.removeHandler('totem:get-appearance'),
      () => ipcMain.removeHandler('totem:admin-verify-exit'),
      () => ipcMain.removeHandler('totem:ifood-get-status'),
      () => ipcMain.removeHandler('totem:ifood-start-authorization'),
      () => ipcMain.removeHandler('totem:ifood-complete-authorization'),
      () => ipcMain.removeHandler('totem:ifood-save-credentials'),
      () => ipcMain.removeHandler('totem:ifood-save-nucleo-token'),
    );
  }

  dispose() {
    this.disposed = true;
    if (this.appearanceService) this.appearanceService.stop();
    if (this.ifoodService) this.ifoodService.stop();
    this.inactivityController.dispose();
    this.retryController.stop();
    for (const cleanup of this._ipcCleanup) {
      cleanup();
    }
    this._ipcCleanup = [];
  }
}

module.exports = {
  KioskController,
};
