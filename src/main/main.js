const path = require('node:path');
const { app, Menu, safeStorage } = require('electron');
const { loadLocalEnv } = require('./env-loader');
const { loadConfig } = require('./config');
const { KioskController } = require('./kiosk-window');
const { createLocalIfoodService } = require('./ifood-bootstrap');
const { AppearanceService } = require('./appearance');

app.setName('Appetito Totem');

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  let controller = null;

  app.on('second-instance', () => {
    if (controller && controller.window && !controller.window.isDestroyed()) {
      if (controller.window.isMinimized()) {
        controller.window.restore();
      }
      controller.window.focus();
    }
  });

  app.on('before-quit', (event) => {
    if (controller && !controller.isAuthorizedToQuit()) {
      event.preventDefault();
    }
  });

  app.on('window-all-closed', () => {
    if (controller && controller.isAuthorizedToQuit()) {
      app.quit();
    }
  });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (controller) {
        controller.authorizeExternalShutdown();
        controller.dispose();
      }
      app.quit();
    });
  }

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);

    if (!app.isPackaged) {
      loadLocalEnv(app.getAppPath());
    }

    const config = loadConfig({
      env: process.env,
      userDataDir: app.getPath('userData'),
    });

    // iFood distribuído local (OC-08B): roda no processo principal, sem
    // sair do modo quiosque. Falha aqui nunca impede o totem de abrir.
    let ifoodService;
    try {
      const created = createLocalIfoodService({
        userDataDir: app.getPath('userData'),
        safeStorage,
        env: process.env,
        configData: { apiUrl: config.apiUrl, ifoodMerchantId: config.ifoodMerchantId },
      });
      ifoodService = created.service;
      ifoodService.start();
    } catch {
      ifoodService = null;
    }

    // Aparência do canal totem: só leitura do núcleo (APPETITO_API_URL, a
    // mesma variável da OC-08B) + cache local. Configurar é no
    // painel/desktop; o totem apenas aplica nas telas próprias. Falha aqui
    // nunca impede o totem de abrir (cai para cache/padrão).
    let appearanceService;
    try {
      appearanceService = new AppearanceService({
        apiUrl: config.apiUrl,
        slug: config.restaurantSlug || '',
        cachePath: path.join(app.getPath('userData'), 'appearance-cache.json'),
      });
    } catch {
      appearanceService = null;
    }

    const iconPath = path.join(app.getAppPath(), 'assets', 'icon.png');
    controller = new KioskController({ app, config, iconPath, ifoodService, appearanceService });
    await controller.start();
  });
}
