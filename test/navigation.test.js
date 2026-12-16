const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedNavigation, classifyShortcut } = require('../src/main/navigation');

test('isAllowedNavigation restringe navegacao estritamente a origem do cardapio configurado', () => {
  const allowedOrigin = 'https://cardapio.appetito.local';

  assert.equal(isAllowedNavigation('https://cardapio.appetito.local/burger-house', allowedOrigin), true);
  assert.equal(
    isAllowedNavigation('https://cardapio.appetito.local/burger-house/checkout?step=2', allowedOrigin),
    true,
  );

  assert.equal(isAllowedNavigation('https://google.com', allowedOrigin), false);
  assert.equal(isAllowedNavigation('https://outro.cardapio.appetito.local/x', allowedOrigin), false);
  assert.equal(isAllowedNavigation('http://cardapio.appetito.local/burger-house', allowedOrigin), false);
  assert.equal(isAllowedNavigation('file:///C:/Windows/System32', allowedOrigin), false);
  assert.equal(isAllowedNavigation('javascript:alert(1)', allowedOrigin), false);
  assert.equal(isAllowedNavigation('mailto:contato@exemplo.com', allowedOrigin), false);
  assert.equal(isAllowedNavigation('url-invalida', allowedOrigin), false);
});

test('classifyShortcut identifica saida administrativa, bloqueia atalhos de navegador e permite digitacao', () => {
  assert.equal(
    classifyShortcut({ type: 'keyDown', key: 'k', control: true, shift: true, alt: true }, 'win32'),
    'admin-exit',
  );
  assert.equal(
    classifyShortcut({ type: 'keyDown', key: 'K', meta: true, shift: true, alt: true }, 'darwin'),
    'admin-exit',
  );

  for (const blocked of [
    { type: 'keyDown', key: 'F5' },
    { type: 'keyDown', key: 'F11' },
    { type: 'keyDown', key: 'F12' },
    { type: 'keyDown', key: 'r', control: true },
    { type: 'keyDown', key: 'w', control: true },
    { type: 'keyDown', key: 'q', control: true },
    { type: 'keyDown', key: 'l', control: true },
    { type: 'keyDown', key: 'i', control: true, shift: true },
    { type: 'keyDown', key: 'F4', alt: true },
    { type: 'keyDown', key: 'ArrowLeft', alt: true },
    { type: 'keyDown', key: 'q', meta: true },
  ]) {
    assert.equal(classifyShortcut(blocked, blocked.meta ? 'darwin' : 'win32'), 'block');
  }

  assert.equal(classifyShortcut({ type: 'keyDown', key: 'a' }, 'win32'), 'allow');
  assert.equal(classifyShortcut({ type: 'keyDown', key: 'Enter' }, 'win32'), 'allow');
  assert.equal(classifyShortcut({ type: 'keyUp', key: 'F5' }, 'win32'), 'allow');
});
