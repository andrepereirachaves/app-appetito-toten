const BLOCKED_FUNCTION_KEYS = new Set([
  'f5',
  'f11',
  'f12',
  'browserback',
  'browserforward',
  'browserrefresh',
  'browserhome',
]);

const BLOCKED_PRIMARY_MOD_KEYS = new Set([
  'r',
  'w',
  'q',
  'l',
  't',
  'n',
  'p',
  's',
  'u',
  'h',
  'j',
  '+',
  '=',
  '-',
  '_',
  '0',
]);

const BLOCKED_DEVTOOLS_KEYS = new Set(['i', 'j', 'c']);

/**
 * Verifica se uma URL de navegacao pertence ao dominio/origem permitido do cardapio.
 */
function isAllowedNavigation(targetUrl, allowedOrigin) {
  if (typeof targetUrl !== 'string' || typeof allowedOrigin !== 'string' || !allowedOrigin) {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  return parsed.origin === allowedOrigin;
}

/**
 * Classifica eventos de teclado no quiosque:
 * - 'admin-exit': combinacao administrativa Ctrl+Shift+Alt+K (ou Cmd+Shift+Alt+K no macOS)
 * - 'block': atalhos de navegador/sistema que nao devem ficar expostos ao cliente
 * - 'allow': digitacao normal
 */
function classifyShortcut(input, platform = process.platform) {
  if (!input || input.type !== 'keyDown' || typeof input.key !== 'string') {
    return 'allow';
  }

  const key = input.key.toLowerCase();
  const isMac = platform === 'darwin';
  const primaryMod = isMac ? Boolean(input.meta) : Boolean(input.control);
  const hasAlt = Boolean(input.alt);
  const hasShift = Boolean(input.shift);
  const hasCtrlOrCmd = Boolean(input.control || input.meta);

  if (hasCtrlOrCmd && hasShift && hasAlt && key === 'k') {
    return 'admin-exit';
  }

  if (BLOCKED_FUNCTION_KEYS.has(key)) {
    return 'block';
  }

  if (hasAlt && (key === 'f4' || key === 'arrowleft' || key === 'arrowright' || key === 'd')) {
    return 'block';
  }

  if (primaryMod && BLOCKED_PRIMARY_MOD_KEYS.has(key)) {
    return 'block';
  }

  if (primaryMod && hasShift && BLOCKED_DEVTOOLS_KEYS.has(key)) {
    return 'block';
  }

  if (isMac && input.meta && hasAlt && BLOCKED_DEVTOOLS_KEYS.has(key)) {
    return 'block';
  }

  if (isMac && input.meta && (key === 'q' || key === 'w' || key === 'r')) {
    return 'block';
  }

  return 'allow';
}

module.exports = {
  isAllowedNavigation,
  classifyShortcut,
};
