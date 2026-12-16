/**
 * Controla o temporizador de inatividade do cliente no totem.
 */
class InactivityController {
  constructor({
    timeoutMs,
    onTimeout,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
  }) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error('timeoutMs deve ser um numero positivo.');
    }
    if (typeof onTimeout !== 'function') {
      throw new Error('onTimeout deve ser uma funcao.');
    }

    this.timeoutMs = timeoutMs;
    this.onTimeout = onTimeout;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;

    this.timerId = null;
    this.armed = false;
    this.paused = false;
    this.disposed = false;
  }

  _clearActiveTimer() {
    if (this.timerId !== null) {
      this.clearTimer(this.timerId);
      this.timerId = null;
    }
  }

  _schedule() {
    this._clearActiveTimer();
    if (this.disposed || this.paused || !this.armed) {
      return;
    }

    this.timerId = this.setTimer(() => {
      this.timerId = null;
      this.armed = false;
      if (!this.disposed && !this.paused) {
        this.onTimeout();
      }
    }, this.timeoutMs);
  }

  /**
   * Registra uma interacao do cliente e reinicia a contagem regressiva.
   */
  recordActivity() {
    if (this.disposed || this.paused) {
      return;
    }
    this.armed = true;
    this._schedule();
  }

  /**
   * Reinicia o estado apos retorno limpo a tela inicial.
   */
  reset() {
    this.armed = false;
    this._clearActiveTimer();
  }

  /**
   * Pausa temporariamente (ex.: tela de offline ou modal administrativo aberto).
   */
  pause() {
    this.paused = true;
    this._clearActiveTimer();
  }

  /**
   * Retoma o controle; se havia sessao ativa ou rearm=true, agenda novamente.
   */
  resume({ rearm = false } = {}) {
    if (this.disposed) {
      return;
    }
    this.paused = false;
    if (rearm) {
      this.armed = true;
    }
    this._schedule();
  }

  dispose() {
    this.disposed = true;
    this.armed = false;
    this._clearActiveTimer();
  }
}

module.exports = {
  InactivityController,
};
