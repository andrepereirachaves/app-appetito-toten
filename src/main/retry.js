/**
 * Testa se a URL do cardapio esta acessivel e respondendo sem erro HTTP >= 400.
 */
async function probeUrlReachable(url, { timeoutMs = 4000, fetchFn = globalThis.fetch } = {}) {
  if (typeof fetchFn !== 'function' || !url) {
    return false;
  }

  const runProbe = async (method) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(url, {
        method,
        cache: 'no-store',
        signal: controller.signal,
      });
      return response;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let response = await runProbe('HEAD');
    if (response && response.status === 405) {
      response = await runProbe('GET');
    }
    return Boolean(response && response.status < 400);
  } catch {
    return false;
  }
}

/**
 * Controla a contagem regressiva e as tentativas automaticas de reconexao.
 */
class RetryController {
  constructor({
    intervalMs,
    checkReachable,
    onRecovered,
    onTick = () => {},
    setIntervalFn = setInterval,
    clearIntervalFn = clearInterval,
  }) {
    if (!Number.isFinite(intervalMs) || intervalMs < 1000) {
      throw new Error('intervalMs deve ser de pelo menos 1000ms.');
    }

    this.intervalSeconds = Math.max(1, Math.round(intervalMs / 1000));
    this.remainingSeconds = this.intervalSeconds;
    this.checkReachable = checkReachable;
    this.onRecovered = onRecovered;
    this.onTick = onTick;
    this.setIntervalFn = setIntervalFn;
    this.clearIntervalFn = clearIntervalFn;

    this.timerId = null;
    this.isChecking = false;
    this.stopped = true;
  }

  start() {
    this.stop();
    this.stopped = false;
    this.remainingSeconds = this.intervalSeconds;
    this._emitTick();

    this.timerId = this.setIntervalFn(() => {
      if (this.stopped || this.isChecking) {
        return;
      }
      this.remainingSeconds -= 1;
      if (this.remainingSeconds <= 0) {
        void this.triggerNow();
      } else {
        this._emitTick();
      }
    }, 1000);
  }

  async triggerNow() {
    if (this.stopped || this.isChecking) {
      return false;
    }

    this.isChecking = true;
    this._emitTick();

    try {
      const ok = await this.checkReachable();
      if (this.stopped) {
        return false;
      }

      if (ok) {
        this.stop();
        await this.onRecovered();
        return true;
      }

      this.remainingSeconds = this.intervalSeconds;
      this._emitTick();
      return false;
    } catch {
      if (!this.stopped) {
        this.remainingSeconds = this.intervalSeconds;
        this._emitTick();
      }
      return false;
    } finally {
      this.isChecking = false;
    }
  }

  getState() {
    return {
      remainingSeconds: this.remainingSeconds,
      intervalSeconds: this.intervalSeconds,
      isChecking: this.isChecking,
    };
  }

  _emitTick() {
    this.onTick(this.getState());
  }

  stop() {
    this.stopped = true;
    if (this.timerId !== null) {
      this.clearIntervalFn(this.timerId);
      this.timerId = null;
    }
  }
}

module.exports = {
  probeUrlReachable,
  RetryController,
};
