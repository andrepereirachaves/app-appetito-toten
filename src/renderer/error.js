(function initErrorScreen() {
  const statusEl = document.getElementById('retry-status');
  const ifoodQueueEl = document.getElementById('ifood-queue-status');
  const buttonEl = document.getElementById('retry-btn');

  function renderState(state) {
    if (!state) {
      return;
    }
    if (state.isChecking) {
      statusEl.textContent = 'Verificando conexão...';
      buttonEl.disabled = true;
      return;
    }
    buttonEl.disabled = false;
    if (ifoodQueueEl) {
      const pending = Number(state.ifoodQueuePending) || 0;
      ifoodQueueEl.textContent =
        pending > 0
          ? `Pedidos iFood guardados localmente: ${pending} aguardando sincronização.`
          : '';
    }
    const secs = Number(state.remainingSeconds) || 0;
    const unit = secs === 1 ? 'segundo' : 'segundos';
    statusEl.textContent = `Nova tentativa automática em ${secs} ${unit}...`;
  }

  buttonEl.addEventListener('click', () => {
    if (window.totemError) {
      buttonEl.disabled = true;
      statusEl.textContent = 'Verificando conexão...';
      window.totemError.retryNow();
    }
  });

  if (window.totemError) {
    window.totemError.onCountdown(renderState);
    window.totemError.getState().then(renderState).catch(() => {});
  }
}());
