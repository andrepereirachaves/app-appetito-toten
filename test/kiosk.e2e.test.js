const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { hashPassword } = require('../src/main/auth');

const REPO_ROOT = path.resolve(__dirname, '..');

function startMockMenuServer(slug) {
  let available = true;
  let server = null;

  const handler = (req, res) => {
    if (!available) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Indisponivel');
      return;
    }

    if (req.url === `/${slug}` || req.url === `/${slug}/checkout`) {
      const isCheckout = req.url === `/${slug}/checkout`;
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'appetito_client_session=cliente-123; Path=/',
      });
      res.end(`<!DOCTYPE html>
        <html lang="pt-BR">
        <head><meta charset="UTF-8"><title>Cardapio Mock</title></head>
        <body>
          <h1 id="page-title">${isCheckout ? 'Checkout' : 'Cardapio Inicial'}</h1>
          <button id="add-item" type="button">Adicionar item</button>
          <a id="to-checkout" href="/${slug}/checkout">Ir para checkout</a>
          <a id="external-link" href="https://example.com" target="_blank">Link externo</a>
          <script>
            document.getElementById('add-item').addEventListener('click', () => {
              localStorage.setItem('appetito-cart', JSON.stringify({ items: [{ id: 1, qty: 1 }] }));
              sessionStorage.setItem('client-note', 'sem cebola');
              document.cookie = 'client_name=Maria; path=/';
            });
          </script>
        </body>
        </html>`);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  };

  return {
    async listen() {
      server = http.createServer(handler);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();
      return port;
    },
    setAvailable(value) {
      available = value;
    },
    async close() {
      if (!server) return;
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function waitForCondition(fn, { timeoutMs = 8000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const result = await fn();
      if (result) return result;
    } catch {
      // Aguarda transicao de pagina ou contexto.
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Tempo limite excedido aguardando condicao.');
}

test('E2E: quiosque seguro, bloqueio de navegacao, limpeza por inatividade, offline e saida administrativa', async (t) => {
  const slug = 'lanchonete-teste';
  const adminPassword = `admin-${Date.now()}`;
  const adminHash = hashPassword(adminPassword);
  const mockServer = startMockMenuServer(slug);
  const port = await mockServer.listen();
  const baseUrl = `http://127.0.0.1:${port}`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'appetito-totem-e2e-'));

  let app = null;

  try {
    app = await electron.launch({
      cwd: REPO_ROOT,
      args: ['.', `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        APPETITO_TOTEM_SKIP_DOTENV: '1',
        APPETITO_CARDAPIO_URL: baseUrl,
        APPETITO_RESTAURANT_SLUG: slug,
        APPETITO_TOTEM_INACTIVITY_SECONDS: '1',
        APPETITO_TOTEM_RETRY_SECONDS: '1',
        APPETITO_TOTEM_ADMIN_PASSWORD_HASH: adminHash,
      },
    });

    const page = await app.firstWindow();

    await t.test('abre em tela cheia/quiosque com isolamento de seguranca no cardapio configurado', async () => {
      await waitForCondition(async () => page.url() === `${baseUrl}/${slug}`);

      const windowProps = await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        return {
          title: win.getTitle(),
          isFullScreen: win.isFullScreen(),
          isKiosk: win.isKiosk(),
          closable: win.isClosable(),
        };
      });

      assert.equal(windowProps.title, 'Appetito Totem');
      assert.equal(windowProps.isFullScreen, true);
      assert.equal(windowProps.isKiosk, true);
      assert.equal(windowProps.closable, false);

      const securitySurface = await page.evaluate(() => ({
        hasRequire: typeof window.require !== 'undefined',
        hasProcess: typeof window.process !== 'undefined',
        hasTotemError: typeof window.totemError !== 'undefined',
        hasTotemAdmin: typeof window.totemAdmin !== 'undefined',
      }));

      assert.deepEqual(securitySurface, {
        hasRequire: false,
        hasProcess: false,
        hasTotemError: false,
        hasTotemAdmin: false,
      });
    });

    await t.test('limpa carrinho, sessao e cookies apos inatividade e retorna ao inicio', async () => {
      await page.click('#add-item');
      await page.click('#to-checkout');
      await waitForCondition(async () => page.url() === `${baseUrl}/${slug}/checkout`);

      const beforeReset = await page.evaluate(() => ({
        cart: localStorage.getItem('appetito-cart'),
        note: sessionStorage.getItem('client-note'),
        cookies: document.cookie,
      }));
      assert.ok(beforeReset.cart && beforeReset.cart.includes('items'));
      assert.equal(beforeReset.note, 'sem cebola');
      assert.ok(beforeReset.cookies.includes('client_name=Maria'));

      await waitForCondition(async () => page.url() === `${baseUrl}/${slug}`, { timeoutMs: 6000 });

      const afterReset = await page.evaluate(() => ({
        cart: localStorage.getItem('appetito-cart'),
        note: sessionStorage.getItem('client-note'),
        cookies: document.cookie,
      }));
      assert.equal(afterReset.cart, null);
      assert.equal(afterReset.note, null);
      assert.equal(afterReset.cookies.includes('client_name=Maria'), false);
    });

    await t.test('recarregar a pagina limpa dados do cliente anterior', async () => {
      await page.click('#add-item');
      await page.reload();
      await waitForCondition(async () => {
        const cart = await page.evaluate(() => localStorage.getItem('appetito-cart'));
        return cart === null && page.url() === `${baseUrl}/${slug}`;
      });
      // Aguarda eventual resetToHome disparado pelo reload concluir antes do proximo cenario.
      await new Promise((r) => setTimeout(r, 300));
    });

    await t.test('exibe tela amigavel pt-BR quando offline e recupera automaticamente ao voltar', async () => {
      mockServer.setAvailable(false);
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        return win.loadURL(win.webContents.getURL()).catch(() => {});
      });

      await waitForCondition(async () => {
        const text = await page.textContent('body');
        return text && text.includes('Cardápio temporariamente indisponível');
      });

      const offlineText = await page.textContent('body');
      assert.equal(offlineText.includes('503'), false);
      assert.equal(offlineText.includes(baseUrl), false);

      mockServer.setAvailable(true);
      await waitForCondition(async () => page.url() === `${baseUrl}/${slug}`, { timeoutMs: 6000 });
    });

    await t.test('bloqueia popup e navegacao externa fora do dominio do cardapio', async () => {
      await page.evaluate(() => {
        window.open('https://example.com', '_blank');
      });
      assert.equal(app.windows().length, 1);

      await page.evaluate(() => {
        window.location.href = 'https://example.com';
      });
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(page.url(), `${baseUrl}/${slug}`);
    });

    await t.test('bloqueia fechamento comum e exige senha administrativa para sair', async () => {
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].close();
      });
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(app.windows().length, 1);

      const modalPromise = app.waitForEvent('window', { timeout: 6000 });
      await app.evaluate(({ BrowserWindow }) => {
        const wc = BrowserWindow.getAllWindows()[0].webContents;
        wc.focus();
        wc.sendInputEvent({
          type: 'keyDown',
          keyCode: 'K',
          modifiers: ['control', 'shift', 'alt'],
        });
      });
      const modalPage = await modalPromise;
      await modalPage.waitForSelector('#password-input');

      await modalPage.fill('#password-input', 'senha-errada');
      await modalPage.click('#submit-btn');
      await waitForCondition(async () => {
        const msg = await modalPage.textContent('#error-msg');
        return msg && msg.includes('Senha administrativa incorreta');
      });

      const exitPromise = new Promise((resolve) => {
        app.process().once('exit', (code) => resolve(code));
      });

      await modalPage.fill('#password-input', adminPassword);
      await modalPage.click('#submit-btn');

      const exitCode = await exitPromise;
      assert.equal(exitCode, 0);
      app = null;
    });
  } finally {
    if (app && app.process()) {
      app.process().kill('SIGKILL');
    }
    await mockServer.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      // No Windows, alguns arquivos de cache podem levar alguns ms extras para liberar o handle.
    }
  }
});
