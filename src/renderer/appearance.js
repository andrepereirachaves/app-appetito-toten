(function initAppearance() {
  // Aplica os tokens do tema (canal totem) nas telas próprias do totem.
  // A configuração é feita no painel/desktop; aqui só lemos e aplicamos o
  // que o processo principal resolveu a partir do núcleo (com cache local
  // e fallback padrão). Nenhuma tela de configuração existe no totem.
  const TOKEN_NAME_REGEX = /^--app-[a-z-]+$/;
  const TOKEN_VALUE_REGEX = /^[#a-zA-Z0-9(),.\s%-]+$/;

  function applyAppearance(state) {
    if (!state || typeof state !== 'object') {
      return;
    }
    const root = document.documentElement;
    if (typeof state.theme === 'string') {
      root.dataset.theme = state.theme;
    }
    if (typeof state.layout === 'string') {
      root.dataset.layout = state.layout;
    }
    if (state.colorScheme === 'light' || state.colorScheme === 'dark') {
      root.style.colorScheme = state.colorScheme;
    }
    const tokens = state.tokens || {};
    for (const [name, value] of Object.entries(tokens)) {
      if (TOKEN_NAME_REGEX.test(name) && typeof value === 'string' && TOKEN_VALUE_REGEX.test(value)) {
        root.style.setProperty(name, value);
      }
    }
  }

  const bridge = window.totemAppearance || window.totemAdmin;
  if (!bridge) {
    return;
  }
  const getAppearance = bridge.getAppearance || bridge.get;
  const onAppearanceChanged = bridge.onAppearanceChanged || bridge.onChange;
  if (typeof getAppearance === 'function') {
    getAppearance.call(bridge).then(applyAppearance).catch(() => {});
  }
  if (typeof onAppearanceChanged === 'function') {
    onAppearanceChanged.call(bridge, applyAppearance);
  }
}());
