'use strict';

/**
 * Aparência do totem (layouts + temas por canal).
 *
 * Decisão do André: a configuração de aparência é feita só no painel
 * (app-appetito-frontend) ou no desktop. O totem apenas LÊ a configuração do
 * canal "totem" no núcleo e APLICA os tokens do tema nas telas próprias
 * (offline, erro de configuração e administrativa). Não há tela de
 * configuração de aparência no totem e o totem nunca fala direto com o
 * Supabase: a única fonte é o núcleo, via APPETITO_API_URL (a mesma variável
 * já usada pela OC-08B).
 *
 * Contrato do núcleo:
 *   GET /public/appearance/{slug}
 *   -> { version: 1, restaurant: { name, slug },
 *        channels: { cardapio: {...}, totem: { layout, theme, custom } } }
 * `custom` é opcional e traz cores personalizadas por componente em hex
 * "#RRGGBB": primary_color, background_color, surface_color, text_color,
 * header_color e accent_color. O tema preset é a base; cada cor válida
 * sobrescreve o token correspondente e cor inválida é ignorada.
 *
 * Regras:
 * - Sem configuração válida (rede fora, resposta inválida, tema/layout
 *   desconhecido) o totem usa a última configuração válida guardada
 *   localmente; sem cache, o padrão layout-01 + tema claro. Nunca quebra.
 * - A troca visual nunca acontece no meio de um pedido: quem decide o
 *   momento é o KioskController (ver canApplyAppearance), aplicando só na
 *   tela inicial/ocioso ou nas telas próprias.
 * - O cardápio exibido no quiosque já vem temado pelo cardápio web; aqui só
 *   a casca/telas próprias do totem são temadas. Nada é injetado na página
 *   remota do cardápio.
 */

const fs = require('node:fs');
const path = require('node:path');

const APPEARANCE_VERSION = 1;
const DEFAULT_LAYOUT = 'layout-01';
const DEFAULT_THEME = 'claro';
const DEFAULT_POLL_INTERVAL_MS = 60_000;
const FETCH_TIMEOUT_MS = 5_000;

const LAYOUTS = Object.freeze([
  'layout-01',
  'layout-02',
  'layout-03',
  'layout-04',
  'layout-05',
  'layout-06',
  'layout-07',
  'layout-08',
  'layout-09',
  'layout-10',
]);

/**
 * Registro de temas: tokens de cor das telas próprias do totem.
 * Os ids são os mesmos do contrato do núcleo e da especificação de
 * aparência (seção 4.3). Texto primário/secundário sobre fundo/superfície
 * miram contraste AA.
 */
const THEMES = Object.freeze({
  claro: {
    colorScheme: 'light',
    tokens: {
      '--app-bg': '#f8fafc',
      '--app-surface': '#ffffff',
      '--app-text': '#111827',
      '--app-text-muted': '#475569',
      '--app-primary': '#c2410c',
      '--app-header': '#c2410c',
      '--app-on-primary': '#ffffff',
      '--app-accent': '#0369a1',
      '--app-border': '#cbd5e1',
      '--app-success': '#15803d',
      '--app-error': '#b91c1c',
      '--app-radius': '18px',
    },
  },
  'preto-laranja': {
    colorScheme: 'dark',
    tokens: {
      '--app-bg': '#0a0a0a',
      '--app-surface': '#171717',
      '--app-text': '#fafafa',
      '--app-text-muted': '#d4d4d8',
      '--app-primary': '#f97316',
      '--app-header': '#f97316',
      '--app-on-primary': '#111827',
      '--app-accent': '#fb923c',
      '--app-border': '#404040',
      '--app-success': '#4ade80',
      '--app-error': '#f87171',
      '--app-radius': '18px',
    },
  },
  'azul-marca': {
    colorScheme: 'light',
    tokens: {
      '--app-bg': '#eff6ff',
      '--app-surface': '#ffffff',
      '--app-text': '#0f172a',
      '--app-text-muted': '#475569',
      '--app-primary': '#1d4ed8',
      '--app-header': '#1d4ed8',
      '--app-on-primary': '#ffffff',
      '--app-accent': '#0369a1',
      '--app-border': '#bfdbfe',
      '--app-success': '#15803d',
      '--app-error': '#b91c1c',
      '--app-radius': '18px',
    },
  },
  sorveteria: {
    colorScheme: 'light',
    tokens: {
      '--app-bg': '#fdf2f8',
      '--app-surface': '#ffffff',
      '--app-text': '#500724',
      '--app-text-muted': '#831843',
      '--app-primary': '#be185d',
      '--app-header': '#be185d',
      '--app-on-primary': '#ffffff',
      '--app-accent': '#6d28d9',
      '--app-border': '#fbcfe8',
      '--app-success': '#15803d',
      '--app-error': '#b91c1c',
      '--app-radius': '24px',
    },
  },
  'lista-pratica': {
    colorScheme: 'light',
    tokens: {
      '--app-bg': '#ffffff',
      '--app-surface': '#f8fafc',
      '--app-text': '#111827',
      '--app-text-muted': '#374151',
      '--app-primary': '#166534',
      '--app-header': '#166534',
      '--app-on-primary': '#ffffff',
      '--app-accent': '#0f766e',
      '--app-border': '#d1d5db',
      '--app-success': '#15803d',
      '--app-error': '#b91c1c',
      '--app-radius': '10px',
    },
  },
  'preto-premium': {
    colorScheme: 'dark',
    tokens: {
      '--app-bg': '#000000',
      '--app-surface': '#111111',
      '--app-text': '#f5f5f4',
      '--app-text-muted': '#d6d3d1',
      '--app-primary': '#d4af37',
      '--app-header': '#d4af37',
      '--app-on-primary': '#111827',
      '--app-accent': '#e7c873',
      '--app-border': '#44403c',
      '--app-success': '#4ade80',
      '--app-error': '#f87171',
      '--app-radius': '14px',
    },
  },
  brasa: {
    colorScheme: 'dark',
    tokens: {
      '--app-bg': '#1c0a00',
      '--app-surface': '#2a1206',
      '--app-text': '#fff7ed',
      '--app-text-muted': '#fed7aa',
      '--app-primary': '#f97316',
      '--app-header': '#f97316',
      '--app-on-primary': '#1c0a00',
      '--app-accent': '#fca5a5',
      '--app-border': '#7c2d12',
      '--app-success': '#4ade80',
      '--app-error': '#f87171',
      '--app-radius': '16px',
    },
  },
  promocoes: {
    colorScheme: 'light',
    tokens: {
      '--app-bg': '#fffbeb',
      '--app-surface': '#ffffff',
      '--app-text': '#451a03',
      '--app-text-muted': '#92400e',
      '--app-primary': '#b91c1c',
      '--app-header': '#b91c1c',
      '--app-on-primary': '#ffffff',
      '--app-accent': '#b45309',
      '--app-border': '#fde68a',
      '--app-success': '#15803d',
      '--app-error': '#b91c1c',
      '--app-radius': '20px',
    },
  },
  chef: {
    colorScheme: 'light',
    tokens: {
      '--app-bg': '#fafaf9',
      '--app-surface': '#ffffff',
      '--app-text': '#1c1917',
      '--app-text-muted': '#57534e',
      '--app-primary': '#365314',
      '--app-header': '#365314',
      '--app-on-primary': '#ffffff',
      '--app-accent': '#854d0e',
      '--app-border': '#e7e5e4',
      '--app-success': '#15803d',
      '--app-error': '#b91c1c',
      '--app-radius': '12px',
    },
  },
  'monte-seu-prato': {
    colorScheme: 'light',
    tokens: {
      '--app-bg': '#f0fdf4',
      '--app-surface': '#ffffff',
      '--app-text': '#052e16',
      '--app-text-muted': '#166534',
      '--app-primary': '#15803d',
      '--app-header': '#15803d',
      '--app-on-primary': '#ffffff',
      '--app-accent': '#c2410c',
      '--app-border': '#bbf7d0',
      '--app-success': '#15803d',
      '--app-error': '#b91c1c',
      '--app-radius': '20px',
    },
  },
});

const DEFAULT_APPEARANCE = Object.freeze({
  layout: DEFAULT_LAYOUT,
  theme: DEFAULT_THEME,
  custom: Object.freeze({}),
});

/**
 * Cores personalizadas por componente (custom do contrato): o tema preset é
 * a base e cada cor válida sobrescreve o token correspondente.
 */
const CUSTOM_COLOR_TOKENS = Object.freeze({
  primary_color: '--app-primary',
  background_color: '--app-bg',
  surface_color: '--app-surface',
  text_color: '--app-text',
  header_color: '--app-header',
  accent_color: '--app-accent',
});

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeHexColor(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!HEX_COLOR_REGEX.test(value)) return null;
  if (value.length === 4) {
    const [, r, g, b] = value;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return value.toLowerCase();
}

/** Texto legível (preto ou branco) sobre a cor primária personalizada. */
function onColorFor(hexColor) {
  const normalized = normalizeHexColor(hexColor);
  if (!normalized) return '#ffffff';
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.55 ? '#111827' : '#ffffff';
}

/**
 * Valida a escolha do canal totem. Campo desconhecido/inválido cai para o
 * padrão daquele campo (com aviso), sem derrubar o restante.
 */
function resolveChannelAppearance(channel, warnings = []) {
  if (!isPlainObject(channel)) {
    warnings.push('canal totem ausente ou inválido; usando padrão');
    return { ...DEFAULT_APPEARANCE, custom: {} };
  }

  let layout = DEFAULT_LAYOUT;
  if (typeof channel.layout === 'string' && LAYOUTS.includes(channel.layout.trim())) {
    layout = channel.layout.trim();
  } else if (channel.layout !== undefined) {
    warnings.push(`layout desconhecido "${String(channel.layout)}"; usando ${DEFAULT_LAYOUT}`);
  }

  let theme = DEFAULT_THEME;
  if (typeof channel.theme === 'string' && Object.hasOwn(THEMES, channel.theme.trim())) {
    theme = channel.theme.trim();
  } else if (channel.theme !== undefined) {
    warnings.push(`tema desconhecido "${String(channel.theme)}"; usando ${DEFAULT_THEME}`);
  }

  const custom = {};
  if (isPlainObject(channel.custom)) {
    // Cores personalizadas por componente; chave inválida é só ignorada
    // (fallback ao tema preset naquele token).
    for (const key of Object.keys(CUSTOM_COLOR_TOKENS)) {
      if (channel.custom[key] === undefined) continue;
      const color = normalizeHexColor(channel.custom[key]);
      if (color) {
        custom[key] = color;
      } else {
        warnings.push(`custom.${key} inválida; ignorando`);
      }
    }
  }

  return { layout, theme, custom };
}

/**
 * Resolve a resposta do núcleo para a aparência do canal totem.
 * Retorna null quando a resposta é estruturalmente inválida (versão
 * desconhecida, sem channels.totem): nesse caso o chamador mantém a última
 * configuração válida (cache) ou o padrão.
 */
function resolveAppearancePayload(payload) {
  if (!isPlainObject(payload)) return null;
  if (payload.version !== APPEARANCE_VERSION) return null;
  if (!isPlainObject(payload.channels) || !isPlainObject(payload.channels.totem)) {
    return null;
  }

  const warnings = [];
  const appearance = resolveChannelAppearance(payload.channels.totem, warnings);
  const restaurant = isPlainObject(payload.restaurant)
    ? {
        name: typeof payload.restaurant.name === 'string' ? payload.restaurant.name : '',
        slug: typeof payload.restaurant.slug === 'string' ? payload.restaurant.slug : '',
      }
    : { name: '', slug: '' };

  return { appearance, restaurant, warnings };
}

/**
 * Tokens finais para as telas próprias: tema preset como base, cores
 * personalizadas por componente (custom) sobrescrevendo token a token.
 */
function tokensForAppearance(appearance) {
  const resolved = resolveChannelAppearance(appearance || {});
  const theme = THEMES[resolved.theme];
  const tokens = { ...theme.tokens };
  for (const [key, token] of Object.entries(CUSTOM_COLOR_TOKENS)) {
    if (resolved.custom[key]) {
      tokens[token] = resolved.custom[key];
    }
  }
  if (resolved.custom.primary_color) {
    tokens['--app-on-primary'] = onColorFor(resolved.custom.primary_color);
  }
  return {
    layout: resolved.layout,
    theme: resolved.theme,
    colorScheme: theme.colorScheme,
    tokens,
  };
}

/**
 * Monta a URL pública de aparência no núcleo. Mesma regra da OC-08B para a
 * URL do núcleo: https, com http permitido só em loopback (desenvolvimento),
 * sem credenciais embutidas.
 */
function buildAppearanceUrl(apiUrl, slug) {
  if (typeof apiUrl !== 'string' || apiUrl.trim() === '') return null;
  if (typeof slug !== 'string' || slug.trim() === '') return null;

  let parsed;
  try {
    parsed = new URL(apiUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  const loopback = LOOPBACK_HOSTS.has(host) || host.endsWith('.localhost');
  if (parsed.protocol === 'http:' && !loopback) return null;

  const base = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  return `${base}/public/appearance/${encodeURIComponent(slug.trim())}`;
}

/**
 * A troca visual só pode ser aplicada fora do fluxo de pedido: tela
 * inicial carregando/ocioso ou telas próprias (offline, erro de
 * configuração, administrativa). No cardápio (viewMode "menu") a nova
 * aparência fica pendente até o próximo atendimento/tela própria.
 */
function canApplyAppearance({ viewMode, adminWindowOpen = false } = {}) {
  if (adminWindowOpen) return true;
  return viewMode !== 'menu';
}

function sameAppearance(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Serviço de aparência: busca no núcleo ao iniciar e periodicamente
 * (polling), guarda a última configuração válida em cache local e avisa o
 * controlador quando ela muda. Falha de rede/resposta inválida mantém a
 * configuração atual (cache ou padrão) — offline continua funcionando.
 */
class AppearanceService {
  constructor({
    apiUrl = '',
    slug = '',
    cachePath = '',
    fetchFn = globalThis.fetch,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    timeoutMs = FETCH_TIMEOUT_MS,
    setIntervalFn = setInterval,
    clearIntervalFn = clearInterval,
    onChange = () => {},
    logger = console,
  } = {}) {
    this.apiUrl = apiUrl;
    this.slug = typeof slug === 'string' ? slug.trim() : '';
    this.cachePath = cachePath;
    this.fetchFn = fetchFn;
    this.pollIntervalMs = pollIntervalMs;
    this.timeoutMs = timeoutMs;
    this.setIntervalFn = setIntervalFn;
    this.clearIntervalFn = clearIntervalFn;
    this.onChange = onChange;
    this.logger = logger;

    this.timerId = null;
    this.refreshing = false;
    this.current = this._loadCache() || { ...DEFAULT_APPEARANCE, custom: {} };
    this.restaurant = { name: '', slug: this.slug };
    this.lastSource = this._loadedFromCache ? 'cache' : 'padrao';
  }

  getCurrent() {
    return {
      appearance: this.current,
      restaurant: this.restaurant,
      source: this.lastSource,
      ...tokensForAppearance(this.current),
    };
  }

  start() {
    this.stop();
    void this.refresh();
    this.timerId = this.setIntervalFn(() => {
      void this.refresh();
    }, this.pollIntervalMs);
    if (this.timerId && typeof this.timerId.unref === 'function') {
      this.timerId.unref();
    }
  }

  stop() {
    if (this.timerId !== null) {
      this.clearIntervalFn(this.timerId);
      this.timerId = null;
    }
  }

  async refresh() {
    const url = buildAppearanceUrl(this.apiUrl, this.slug);
    if (!url || typeof this.fetchFn !== 'function' || this.refreshing) {
      return { ok: false, reason: url ? 'ocupado' : 'sem-configuracao' };
    }

    this.refreshing = true;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let payload;
      try {
        const response = await this.fetchFn(url, {
          method: 'GET',
          headers: { accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response || !response.ok) {
          return { ok: false, reason: `http-${response ? response.status : 'sem-resposta'}` };
        }
        payload = await response.json();
      } finally {
        clearTimeout(timer);
      }

      const resolved = resolveAppearancePayload(payload);
      if (!resolved) {
        this._warn('resposta de aparência inválida; mantendo configuração atual');
        return { ok: false, reason: 'resposta-invalida' };
      }
      for (const warning of resolved.warnings) {
        this._warn(warning);
      }

      const changed = !sameAppearance(resolved.appearance, this.current);
      this.current = resolved.appearance;
      if (resolved.restaurant.slug || resolved.restaurant.name) {
        this.restaurant = resolved.restaurant;
      }
      this.lastSource = 'nucleo';
      this._saveCache();
      if (changed) {
        this.onChange(this.getCurrent());
      }
      return { ok: true, changed };
    } catch {
      // Offline ou núcleo fora do ar: segue com cache/padrão, sem quebrar.
      return { ok: false, reason: 'rede' };
    } finally {
      this.refreshing = false;
    }
  }

  _warn(message) {
    if (this.logger && typeof this.logger.warn === 'function') {
      this.logger.warn(`[aparencia] ${message}`);
    }
  }

  _loadCache() {
    this._loadedFromCache = false;
    if (!this.cachePath) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf8'));
      if (!isPlainObject(parsed) || parsed.version !== APPEARANCE_VERSION) return null;
      // Cache de outro restaurante (slug trocado) não pode vazar para este.
      if (this.slug && parsed.slug && parsed.slug !== this.slug) return null;
      if (!isPlainObject(parsed.appearance)) return null;
      const warnings = [];
      const appearance = resolveChannelAppearance(parsed.appearance, warnings);
      this._loadedFromCache = true;
      return appearance;
    } catch {
      return null;
    }
  }

  _saveCache() {
    if (!this.cachePath) return;
    try {
      fs.mkdirSync(path.dirname(this.cachePath), { recursive: true });
      const tmpPath = `${this.cachePath}.tmp`;
      fs.writeFileSync(
        tmpPath,
        JSON.stringify(
          {
            version: APPEARANCE_VERSION,
            slug: this.slug,
            savedAt: new Date().toISOString(),
            appearance: this.current,
          },
          null,
          2,
        ),
        'utf8',
      );
      fs.renameSync(tmpPath, this.cachePath);
    } catch {
      this._warn('não foi possível guardar o cache local de aparência');
    }
  }
}

module.exports = {
  APPEARANCE_VERSION,
  DEFAULT_LAYOUT,
  DEFAULT_THEME,
  DEFAULT_APPEARANCE,
  DEFAULT_POLL_INTERVAL_MS,
  LAYOUTS,
  THEMES,
  CUSTOM_COLOR_TOKENS,
  normalizeHexColor,
  onColorFor,
  resolveChannelAppearance,
  resolveAppearancePayload,
  tokensForAppearance,
  buildAppearanceUrl,
  canApplyAppearance,
  AppearanceService,
};
