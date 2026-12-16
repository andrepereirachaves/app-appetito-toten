const path = require('node:path');
const { app, Menu } = require('electron');
const { loadLocalEnv } = require('./env-loader');
const { loadConfig } = require('./config');
const { KioskController } = require('./kiosk-window');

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

    const iconPath = path.join(app.getAppPath(), 'assets', 'icon.png');
    controller = new KioskController({ app, config, iconPath });
    await controller.start();
  });
}
