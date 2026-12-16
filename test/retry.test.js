const test = require('node:test');
const assert = require('node:assert/strict');
const { probeUrlReachable, RetryController } = require('../src/main/retry');

test('probeUrlReachable detecta URL disponivel, faz fallback de HEAD 405 para GET e rejeita 5xx/erros', async () => {
  const ok = await probeUrlReachable('http://localhost:9999/loja', {
    fetchFn: async () => ({ status: 200 }),
  });
  assert.equal(ok, true);

  const methods = [];
  const fallbackOk = await probeUrlReachable('http://localhost:9999/loja', {
    fetchFn: async (_url, opts) => {
      methods.push(opts.method);
      return { status: opts.method === 'HEAD' ? 405 : 200 };
    },
  });
  assert.equal(fallbackOk, true);
  assert.deepEqual(methods, ['HEAD', 'GET']);

  const down503 = await probeUrlReachable('http://localhost:9999/loja', {
    fetchFn: async () => ({ status: 503 }),
  });
  assert.equal(down503, false);

  const netErr = await probeUrlReachable('http://localhost:9999/loja', {
    fetchFn: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  assert.equal(netErr, false);
});

test('RetryController executa contagem regressiva, reconecta quando disponivel e para o timer', async () => {
  let intervalFn = null;
  let cleared = false;
  let online = false;
  let recoveredCount = 0;
  const ticks = [];

  const controller = new RetryController({
    intervalMs: 2000,
    checkReachable: async () => online,
    onRecovered: async () => {
      recoveredCount += 1;
    },
    onTick: (state) => ticks.push(state),
    setIntervalFn: (fn) => {
      intervalFn = fn;
      return 42;
    },
    clearIntervalFn: (id) => {
      if (id === 42) cleared = true;
    },
  });

  controller.start();
  assert.equal(ticks[0].remainingSeconds, 2);

  await intervalFn();
  assert.equal(controller.getState().remainingSeconds, 1);

  // Primeira tentativa falha (offline) -> reinicia contagem para 2s
  await intervalFn();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(recoveredCount, 0);
  assert.equal(controller.getState().remainingSeconds, 2);

  // Volta a ficar online e aciona tentativa manual
  online = true;
  const recovered = await controller.triggerNow();
  assert.equal(recovered, true);
  assert.equal(recoveredCount, 1);
  assert.equal(cleared, true);
});
