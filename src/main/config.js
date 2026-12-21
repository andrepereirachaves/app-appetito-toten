const fs = require('node:fs');
const path = require('node:path');
const { isValidPasswordHash } = require('./auth');

const DEFAULT_INACTIVITY_SECONDS = 90;
const DEFAULT_RETRY_SECONDS = 10;
const MIN_SECONDS = 1;
const MAX_SECONDS = 3600;
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function normalizeBaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    return { error: 'URL base do cardápio não configurada (APPETITO_CARDAPIO_URL ou cardapioUrl).' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { error: 'URL base do cardápio inválida.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: 'A URL do cardápio deve usar protocolo http ou https.' };
  }

  if (parsed.username || parsed.password) {
    return { error: 'A URL do cardápio não deve conter credenciais embutidas.' };
  }

  const cleanPathname = parsed.pathname.replace(/\/+$/, '');
  const baseUrl = `${parsed.origin}${cleanPathname}`;

  return {
    origin: parsed.origin,
    baseUrl,
  };
}

function normalizeSlug(rawSlug) {
  if (typeof rawSlug !== 'string' || rawSlug.trim() === '') {
    return { error: 'Slug do restaurante não configurado (APPETITO_RESTAURANT_SLUG ou restaurantSlug).' };
  }

  const slug = rawSlug.trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    return { error: 'Slug do restaurante inválido. Use apenas letras minúsculas, números e hífens.' };
  }

  return { slug };
}

function parsePositiveSeconds(rawValue, defaultValue, fieldLabel) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return { seconds: defaultValue };
  }

  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < MIN_SECONDS || num > MAX_SECONDS) {
    return {
      error: `${fieldLabel} deve estar entre ${MIN_SECONDS} e ${MAX_SECONDS} segundos.`,
    };
  }

  return { seconds: num };
}

function buildMenuUrl(baseUrl, slug) {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/${encodeURIComponent(slug)}`;
}

function resolveConfigPath({ env = process.env, userDataDir = '' } = {}) {
  const customPath = env.APPETITO_TOTEM_CONFIG_PATH;
  if (typeof customPath === 'string' && customPath.trim() !== '') {
    return path.resolve(customPath.trim());
  }
  return userDataDir ? path.join(userDataDir, 'config.json') : '';
}

function readJsonConfigFile(configPath) {
  if (!configPath || !fs.existsSync(configPath)) {
    return { data: {} };
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { data: {}, error: 'Arquivo de configuração local deve conter um objeto JSON.' };
    }
    return { data: parsed };
  } catch {
    return { data: {}, error: 'Arquivo de configuração local contém JSON inválido.' };
  }
}

function pickConfigValue(envValue, fileValue) {
  if (typeof envValue === 'string' && envValue.trim() !== '') {
    return envValue.trim();
  }
  if (envValue !== undefined && envValue !== null && typeof envValue !== 'string') {
    return envValue;
  }
  return fileValue;
}

/**
 * Carrega e valida a configuracao local do totem (variaveis de ambiente com
 * fallback para arquivo JSON local fora do repositorio).
 */
function loadConfig({ env = process.env, userDataDir = '' } = {}) {
  const configPath = resolveConfigPath({ env, userDataDir });
  const fileResult = readJsonConfigFile(configPath);
  const errors = [];

  if (fileResult.error) {
    errors.push(fileResult.error);
  }

  const fileData = fileResult.data;
  const rawCardapioUrl = pickConfigValue(env.APPETITO_CARDAPIO_URL, fileData.cardapioUrl);
  const rawSlug = pickConfigValue(env.APPETITO_RESTAURANT_SLUG, fileData.restaurantSlug);
  const rawInactivity = pickConfigValue(
    env.APPETITO_TOTEM_INACTIVITY_SECONDS,
    fileData.inactivitySeconds,
  );
  const rawRetry = pickConfigValue(env.APPETITO_TOTEM_RETRY_SECONDS, fileData.retrySeconds);
  const rawAdminHash = pickConfigValue(
    env.APPETITO_TOTEM_ADMIN_PASSWORD_HASH,
    fileData.adminPasswordHash,
  );

  const urlResult = normalizeBaseUrl(rawCardapioUrl);
  if (urlResult.error) {
    errors.push(urlResult.error);
  }

  const slugResult = normalizeSlug(rawSlug);
  if (slugResult.error) {
    errors.push(slugResult.error);
  }

  const inactivityResult = parsePositiveSeconds(
    rawInactivity,
    DEFAULT_INACTIVITY_SECONDS,
    'Tempo de inatividade',
  );
  if (inactivityResult.error) {
    errors.push(inactivityResult.error);
  }

  const retryResult = parsePositiveSeconds(
    rawRetry,
    DEFAULT_RETRY_SECONDS,
    'Intervalo de nova tentativa',
  );
  if (retryResult.error) {
    errors.push(retryResult.error);
  }

  const rawApiUrl = pickConfigValue(env.APPETITO_API_URL, fileData.apiUrl);
  const rawIfoodMerchantId = pickConfigValue(env.IFOOD_MERCHANT_ID, fileData.ifoodMerchantId);

  const adminPasswordHash = typeof rawAdminHash === 'string' ? rawAdminHash.trim() : '';
  if (adminPasswordHash !== '' && !isValidPasswordHash(adminPasswordHash)) {
    errors.push('Hash da senha administrativa inválido. Gere novamente com npm run hash-password.');
  }

  const isValid = errors.length === 0;
  const targetUrl = isValid ? buildMenuUrl(urlResult.baseUrl, slugResult.slug) : null;

  return {
    isValid,
    errors,
    configPath,
    targetUrl,
    allowedOrigin: urlResult.origin || null,
    restaurantSlug: slugResult.slug || null,
    inactivitySeconds: inactivityResult.seconds || DEFAULT_INACTIVITY_SECONDS,
    inactivityMs: (inactivityResult.seconds || DEFAULT_INACTIVITY_SECONDS) * 1000,
    retrySeconds: retryResult.seconds || DEFAULT_RETRY_SECONDS,
    retryMs: (retryResult.seconds || DEFAULT_RETRY_SECONDS) * 1000,
    adminPasswordHash: isValidPasswordHash(adminPasswordHash) ? adminPasswordHash : '',
    hasAdminPassword: isValidPasswordHash(adminPasswordHash),
    // iFood distribuído local (OC-08B): valores não secretos; a validação da
    // URL do núcleo acontece em ifood-bootstrap.js. Segredos nunca vêm daqui.
    apiUrl: typeof rawApiUrl === 'string' ? rawApiUrl.trim() : '',
    ifoodMerchantId:
      typeof rawIfoodMerchantId === 'string' ? rawIfoodMerchantId.trim() : '',
  };
}

module.exports = {
  DEFAULT_INACTIVITY_SECONDS,
  DEFAULT_RETRY_SECONDS,
  MIN_SECONDS,
  MAX_SECONDS,
  normalizeBaseUrl,
  normalizeSlug,
  buildMenuUrl,
  resolveConfigPath,
  loadConfig,
};
