const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { hashPassword } = require('../src/main/auth');
const {
  DEFAULT_INACTIVITY_SECONDS,
  DEFAULT_RETRY_SECONDS,
  loadConfig,
  buildMenuUrl,
} = require('../src/main/config');

test('carrega configuracao valida via variaveis de ambiente com padroes documentados', () => {
  const validHash = hashPassword('senha-teste-123');
  const cfg = loadConfig({
    env: {
      APPETITO_CARDAPIO_URL: 'https://cardapio.exemplo.local/',
      APPETITO_RESTAURANT_SLUG: 'Restaurante-Modelo',
      APPETITO_TOTEM_ADMIN_PASSWORD_HASH: validHash,
    },
    userDataDir: '',
  });

  assert.equal(cfg.isValid, true);
  assert.deepEqual(cfg.errors, []);
  assert.equal(cfg.targetUrl, 'https://cardapio.exemplo.local/restaurante-modelo');
  assert.equal(cfg.allowedOrigin, 'https://cardapio.exemplo.local');
  assert.equal(cfg.restaurantSlug, 'restaurante-modelo');
  assert.equal(cfg.inactivitySeconds, DEFAULT_INACTIVITY_SECONDS);
  assert.equal(cfg.retrySeconds, DEFAULT_RETRY_SECONDS);
  assert.equal(cfg.hasAdminPassword, true);
});

test('carrega configuracao de arquivo JSON local fora do repositorio e aplica overrides do ambiente', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'appetito-totem-cfg-'));
  const configFile = path.join(tmpDir, 'config.json');
  const validHash = hashPassword('admin-segredo');

  fs.writeFileSync(
    configFile,
    JSON.stringify({
      cardapioUrl: 'http://localhost:3001',
      restaurantSlug: 'bistro-central',
      inactivitySeconds: 45,
      retrySeconds: 8,
      adminPasswordHash: validHash,
    }),
    'utf8',
  );

  try {
    const fromFile = loadConfig({ env: {}, userDataDir: tmpDir });
    assert.equal(fromFile.isValid, true);
    assert.equal(fromFile.targetUrl, 'http://localhost:3001/bistro-central');
    assert.equal(fromFile.inactivitySeconds, 45);
    assert.equal(fromFile.retrySeconds, 8);

    const overridden = loadConfig({
      env: {
        APPETITO_TOTEM_CONFIG_PATH: configFile,
        APPETITO_RESTAURANT_SLUG: 'outra-unidade',
      },
      userDataDir: '',
    });
    assert.equal(overridden.isValid, true);
    assert.equal(overridden.targetUrl, 'http://localhost:3001/outra-unidade');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('rejeita URL sem protocolo http/https, credenciais embutidas, slug invalido e JSON corrompido', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'appetito-totem-bad-'));
  const badJsonPath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(badJsonPath, '{ invalido', 'utf8');

  try {
    const badCfg = loadConfig({
      env: {
        APPETITO_CARDAPIO_URL: 'file:///etc/passwd',
        APPETITO_RESTAURANT_SLUG: '../admin',
        APPETITO_TOTEM_INACTIVITY_SECONDS: '0',
        APPETITO_TOTEM_ADMIN_PASSWORD_HASH: 'texto-puro',
      },
      userDataDir: tmpDir,
    });

    assert.equal(badCfg.isValid, false);
    assert.ok(badCfg.errors.length >= 4);
    assert.equal(badCfg.hasAdminPassword, false);

    const credUrlCfg = loadConfig({
      env: {
        APPETITO_CARDAPIO_URL: 'https://user:pass@cardapio.exemplo.local',
        APPETITO_RESTAURANT_SLUG: 'loja-1',
      },
      userDataDir: '',
    });
    assert.equal(credUrlCfg.isValid, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildMenuUrl monta URL sem barras duplicadas', () => {
  assert.equal(
    buildMenuUrl('https://cardapio.exemplo.local///', 'pizzaria-sul'),
    'https://cardapio.exemplo.local/pizzaria-sul',
  );
});
