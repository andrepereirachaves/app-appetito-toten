const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  THEMES,
  CUSTOM_COLOR_TOKENS,
  DEFAULT_APPEARANCE,
  resolveAppearancePayload,
  resolveChannelAppearance,
  tokensForAppearance,
  buildAppearanceUrl,
  canApplyAppearance,
  AppearanceService,
} = require('../src/main/appearance');

const EXPECTED_THEMES = [
  'claro',
  'preto-laranja',
  'azul-marca',
  'sorveteria',
  'lista-pratica',
  'preto-premium',
  'brasa',
  'promocoes',
  'chef',
  'monte-seu-prato',
];

function payloadTotem(totem) {
  return {
    version: 1,
    restaurant: { name: 'Andorinha Food', slug: 'andorinha-food' },
    channels: {
      cardapio: { layout: 'layout-02', theme: 'preto-laranja' },
      totem,
    },
  };
}

test('registro tem os 10 temas do contrato, todos com os mesmos tokens', () => {
  assert.deepEqual(Object.keys(THEMES).sort(), [...EXPECTED_THEMES].sort());
  const tokenKeys = Object.keys(THEMES.claro.tokens).sort();
  for (const themeId of EXPECTED_THEMES) {
    assert.deepEqual(Object.keys(THEMES[themeId].tokens).sort(), tokenKeys, themeId);
    assert.ok(['light', 'dark'].includes(THEMES[themeId].colorScheme), themeId);
  }
});

test('resolve o canal totem do contrato do núcleo (ignora o cardápio)', () => {
  const resolved = resolveAppearancePayload(
    payloadTotem({ layout: 'layout-09', theme: 'promocoes', custom: {} }),
  );
  assert.deepEqual(resolved.appearance, { layout: 'layout-09', theme: 'promocoes', custom: {} });
  assert.equal(resolved.restaurant.slug, 'andorinha-food');
  assert.deepEqual(resolved.warnings, []);
});

test('tema/layout desconhecidos caem para o padrão com aviso, sem quebrar', () => {
  const resolved = resolveAppearancePayload(
    payloadTotem({ layout: 'layout-99', theme: 'tema-removido' }),
  );
  assert.equal(resolved.appearance.layout, DEFAULT_APPEARANCE.layout);
  assert.equal(resolved.appearance.theme, DEFAULT_APPEARANCE.theme);
  assert.equal(resolved.warnings.length, 2);
});

test('resposta estruturalmente inválida retorna null (mantém cache/padrão)', () => {
  assert.equal(resolveAppearancePayload(null), null);
  assert.equal(resolveAppearancePayload('texto'), null);
  assert.equal(resolveAppearancePayload({ version: 2, channels: { totem: {} } }), null);
  assert.equal(resolveAppearancePayload({ version: 1 }), null);
  assert.equal(resolveAppearancePayload({ version: 1, channels: {} }), null);
  assert.equal(resolveAppearancePayload({ version: 1, channels: { totem: 'x' } }), null);
});

test('custom sobrescreve cada token correspondente sobre o tema preset', () => {
  const custom = {
    primary_color: '#112233',
    background_color: '#445566',
    surface_color: '#778899',
    text_color: '#aabbcc',
    header_color: '#ddeeff',
    accent_color: '#123abc',
  };
  const { tokens, theme } = tokensForAppearance({ layout: 'layout-01', theme: 'claro', custom });
  assert.equal(theme, 'claro');
  for (const [key, token] of Object.entries(CUSTOM_COLOR_TOKENS)) {
    assert.equal(tokens[token], custom[key], `${key} -> ${token}`);
  }
  // Token sem custom continua o do tema preset.
  assert.equal(tokens['--app-border'], THEMES.claro.tokens['--app-border']);
  assert.equal(tokens['--app-text-muted'], THEMES.claro.tokens['--app-text-muted']);
});

test('cor personalizada inválida é ignorada com fallback ao tema', () => {
  const warnings = [];
  const appearance = resolveChannelAppearance(
    {
      layout: 'layout-01',
      theme: 'azul-marca',
      custom: {
        primary_color: 'vermelho',
        background_color: '#12345',
        accent_color: 'url(javascript:alert(1))',
        text_color: '#ABCDEF',
      },
    },
    warnings,
  );
  assert.deepEqual(appearance.custom, { text_color: '#abcdef' });
  assert.equal(warnings.length, 3);
  const { tokens } = tokensForAppearance(appearance);
  assert.equal(tokens['--app-primary'], THEMES['azul-marca'].tokens['--app-primary']);
  assert.equal(tokens['--app-text'], '#abcdef');
});

test('primary_color clara gera texto escuro sobre o botão (contraste)', () => {
  const light = tokensForAppearance({
    theme: 'claro',
    custom: { primary_color: '#ffee00' },
  });
  assert.equal(light.tokens['--app-on-primary'], '#111827');
  const dark = tokensForAppearance({
    theme: 'claro',
    custom: { primary_color: '#001122' },
  });
  assert.equal(dark.tokens['--app-on-primary'], '#ffffff');
});

test('buildAppearanceUrl monta a rota pública e valida a URL do núcleo', () => {
  assert.equal(
    buildAppearanceUrl('https://api.exemplo.com.br/', 'andorinha-food'),
    'https://api.exemplo.com.br/public/appearance/andorinha-food',
  );
  assert.equal(
    buildAppearanceUrl('http://localhost:8003', 'loja-1'),
    'http://localhost:8003/public/appearance/loja-1',
  );
  // http fora de loopback, credenciais embutidas e entradas vazias: recusa.
  assert.equal(buildAppearanceUrl('http://api.exemplo.com.br', 'loja-1'), null);
  assert.equal(buildAppearanceUrl('https://user:pass@api.exemplo.com.br', 'loja-1'), null);
  assert.equal(buildAppearanceUrl('', 'loja-1'), null);
  assert.equal(buildAppearanceUrl('https://api.exemplo.com.br', ''), null);
  assert.equal(buildAppearanceUrl('nao-e-url', 'loja-1'), null);
});

test('troca visual nunca no meio do pedido; só ocioso/telas próprias', () => {
  assert.equal(canApplyAppearance({ viewMode: 'menu' }), false);
  assert.equal(canApplyAppearance({ viewMode: 'menu', adminWindowOpen: true }), true);
  assert.equal(canApplyAppearance({ viewMode: 'offline' }), true);
  assert.equal(canApplyAppearance({ viewMode: 'config-error' }), true);
  assert.equal(canApplyAppearance({ viewMode: 'loading-home' }), true);
  assert.equal(canApplyAppearance({ viewMode: 'init' }), true);
});

function fakeFetchOk(body) {
  return async () => ({ ok: true, status: 200, json: async () => body });
}

test('serviço busca no núcleo, guarda cache e avisa só quando muda', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'appetito-aparencia-'));
  const cachePath = path.join(tmpDir, 'appearance-cache.json');
  const changes = [];
  try {
    const service = new AppearanceService({
      apiUrl: 'https://api.exemplo.com.br',
      slug: 'andorinha-food',
      cachePath,
      fetchFn: fakeFetchOk(payloadTotem({ layout: 'layout-07', theme: 'preto-premium' })),
      onChange: (state) => changes.push(state),
      logger: { warn: () => {} },
    });
    assert.equal(service.getCurrent().theme, 'claro');
    assert.equal(service.getCurrent().source, 'padrao');

    const first = await service.refresh();
    assert.deepEqual(first, { ok: true, changed: true });
    assert.equal(service.getCurrent().theme, 'preto-premium');
    assert.equal(service.getCurrent().source, 'nucleo');
    assert.equal(changes.length, 1);
    assert.ok(fs.existsSync(cachePath));

    const second = await service.refresh();
    assert.deepEqual(second, { ok: true, changed: false });
    assert.equal(changes.length, 1);

    // Novo processo (offline): nasce do cache, sem rede.
    const offline = new AppearanceService({
      apiUrl: 'https://api.exemplo.com.br',
      slug: 'andorinha-food',
      cachePath,
      fetchFn: async () => {
        throw new Error('sem rede');
      },
      logger: { warn: () => {} },
    });
    assert.equal(offline.getCurrent().theme, 'preto-premium');
    assert.equal(offline.getCurrent().source, 'cache');
    const failed = await offline.refresh();
    assert.equal(failed.ok, false);
    assert.equal(offline.getCurrent().theme, 'preto-premium');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resposta inválida/HTTP de erro mantém a configuração atual', async () => {
  const service = new AppearanceService({
    apiUrl: 'https://api.exemplo.com.br',
    slug: 'loja-1',
    fetchFn: fakeFetchOk({ version: 99 }),
    logger: { warn: () => {} },
  });
  assert.equal((await service.refresh()).ok, false);
  assert.equal(service.getCurrent().theme, 'claro');

  service.fetchFn = async () => ({ ok: false, status: 500, json: async () => ({}) });
  assert.equal((await service.refresh()).ok, false);
  assert.equal(service.getCurrent().theme, 'claro');
});

test('cache de outro restaurante não vaza; cache corrompido cai no padrão', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'appetito-aparencia-'));
  const cachePath = path.join(tmpDir, 'appearance-cache.json');
  try {
    fs.writeFileSync(
      cachePath,
      JSON.stringify({
        version: 1,
        slug: 'outra-loja',
        appearance: { layout: 'layout-02', theme: 'brasa', custom: {} },
      }),
      'utf8',
    );
    const service = new AppearanceService({
      apiUrl: 'https://api.exemplo.com.br',
      slug: 'loja-1',
      cachePath,
      logger: { warn: () => {} },
    });
    assert.equal(service.getCurrent().theme, 'claro');

    fs.writeFileSync(cachePath, '{ corrompido', 'utf8');
    const corrupted = new AppearanceService({
      apiUrl: 'https://api.exemplo.com.br',
      slug: 'loja-1',
      cachePath,
      logger: { warn: () => {} },
    });
    assert.equal(corrupted.getCurrent().theme, 'claro');
    assert.equal(corrupted.getCurrent().layout, 'layout-01');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('polling busca ao iniciar e periodicamente; stop encerra', async () => {
  let fetchCount = 0;
  let intervalCallback = null;
  let cleared = false;
  const service = new AppearanceService({
    apiUrl: 'https://api.exemplo.com.br',
    slug: 'loja-1',
    pollIntervalMs: 60_000,
    fetchFn: async () => {
      fetchCount += 1;
      return {
        ok: true,
        status: 200,
        json: async () => payloadTotem({ layout: 'layout-01', theme: 'claro' }),
      };
    },
    setIntervalFn: (callback, ms) => {
      assert.equal(ms, 60_000);
      intervalCallback = callback;
      return 42;
    },
    clearIntervalFn: () => {
      cleared = true;
    },
    logger: { warn: () => {} },
  });

  service.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetchCount, 1);
  intervalCallback();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetchCount, 2);
  service.stop();
  assert.equal(cleared, true);
});

test('sem URL do núcleo ou slug, não busca e usa o padrão', async () => {
  let fetchCount = 0;
  const service = new AppearanceService({
    apiUrl: '',
    slug: '',
    fetchFn: async () => {
      fetchCount += 1;
      throw new Error('não deveria buscar');
    },
    logger: { warn: () => {} },
  });
  const result = await service.refresh();
  assert.equal(result.ok, false);
  assert.equal(fetchCount, 0);
  assert.deepEqual(service.getCurrent().appearance, { layout: 'layout-01', theme: 'claro', custom: {} });
});
