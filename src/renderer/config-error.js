(function initConfigErrorScreen() {
  const listEl = document.getElementById('config-errors');
  const pathEl = document.getElementById('config-path');

  if (!window.totemError) {
    return;
  }

  window.totemError.getConfigErrors().then((info) => {
    if (!info) {
      return;
    }

    listEl.innerHTML = '';
    for (const err of info.errors || []) {
      const li = document.createElement('li');
      li.textContent = err;
      listEl.appendChild(li);
    }

    if (info.configPath) {
      pathEl.textContent = `Arquivo de configuração local esperado: ${info.configPath}`;
    } else {
      pathEl.textContent = 'Configure as variáveis de ambiente ou defina APPETITO_TOTEM_CONFIG_PATH.';
    }
  }).catch(() => {});
}());
