(function initAdminExitModal() {
  const formEl = document.getElementById('admin-exit-form');
  const inputEl = document.getElementById('password-input');
  const errorEl = document.getElementById('error-msg');
  const cancelBtn = document.getElementById('cancel-btn');
  const submitBtn = document.getElementById('submit-btn');

  cancelBtn.addEventListener('click', () => {
    if (window.totemAdmin) {
      window.totemAdmin.cancel();
    }
  });

  formEl.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!window.totemAdmin) {
      return;
    }

    errorEl.textContent = '';
    submitBtn.disabled = true;

    try {
      const result = await window.totemAdmin.submitPassword(inputEl.value);
      if (!result || !result.ok) {
        errorEl.textContent = (result && result.message) || 'Senha administrativa incorreta.';
        inputEl.value = '';
        inputEl.focus();
      }
    } catch {
      errorEl.textContent = 'Não foi possível validar a senha.';
    } finally {
      submitBtn.disabled = false;
    }
  });
}());
