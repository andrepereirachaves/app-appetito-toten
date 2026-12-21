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

(function initIfoodAdminSection() {
  const statusEl = document.getElementById('ifood-status');
  if (!statusEl || !window.totemAdmin || !window.totemAdmin.ifoodGetStatus) return;
  const byId = (id) => document.getElementById(id);
  const messageEl = byId('ifood-message');
  const errorEl = byId('ifood-error');

  async function refreshStatus() {
    try {
      const status = await window.totemAdmin.ifoodGetStatus();
      if (!status) {
        statusEl.textContent = 'Integração iFood indisponível neste totem.';
        return;
      }
      const parts = [
        `Loja: ${status.merchantId || 'não vinculada'}`,
        `Modo: ${status.orderModeLabel}`,
        status.authorized ? 'Autorizada' : 'Reautorização necessária',
        status.lastEventAt
          ? `Último evento: ${new Date(status.lastEventAt).toLocaleString('pt-BR')}`
          : 'Nenhum evento ainda',
        status.queuePending > 0
          ? `Fila de sincronização: ${status.queuePending} item(ns)`
          : 'Fila de sincronização vazia',
        status.offline ? 'Offline (operando localmente)' : 'Online',
      ];
      statusEl.textContent = parts.join(' · ');
      errorEl.textContent = status.lastError || '';
    } catch {
      statusEl.textContent = 'Não foi possível ler o status do iFood.';
    }
  }

  byId('ifood-start-auth').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    messageEl.textContent = '';
    try {
      const result = await window.totemAdmin.ifoodStartAuthorization();
      if (!result || !result.ok) throw new Error(result && result.message);
      byId('ifood-user-code').textContent = result.userCode;
      byId('ifood-verification-url').textContent = result.verificationUrlComplete
        ? `Portal do Parceiro: ${result.verificationUrlComplete}`
        : '';
      byId('ifood-user-code-box').hidden = false;
    } catch (error) {
      messageEl.textContent = error.message || 'Não foi possível gerar o código.';
    } finally {
      button.disabled = false;
    }
  });

  byId('ifood-complete-auth').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await window.totemAdmin.ifoodCompleteAuthorization(
        byId('ifood-auth-code').value,
      );
      if (!result || !result.ok) throw new Error(result && result.message);
      byId('ifood-auth-code').value = '';
      byId('ifood-user-code-box').hidden = true;
      messageEl.textContent = 'Loja autorizada com sucesso.';
      await refreshStatus();
    } catch (error) {
      messageEl.textContent = error.message || 'Não foi possível concluir a autorização.';
    } finally {
      button.disabled = false;
    }
  });

  byId('ifood-save-credentials').addEventListener('click', async () => {
    const result = await window.totemAdmin.ifoodSaveCredentials(
      byId('ifood-client-id').value,
      byId('ifood-client-secret').value,
    );
    byId('ifood-client-secret').value = '';
    messageEl.textContent =
      result && result.ok
        ? 'Credenciais salvas no cofre do sistema.'
        : (result && result.message) || 'Não foi possível salvar.';
  });

  byId('ifood-save-nucleo-token').addEventListener('click', async () => {
    const result = await window.totemAdmin.ifoodSaveNucleoToken(byId('ifood-nucleo-token').value);
    byId('ifood-nucleo-token').value = '';
    messageEl.textContent =
      result && result.ok
        ? 'Token do núcleo salvo no cofre do sistema.'
        : (result && result.message) || 'Não foi possível salvar.';
    await refreshStatus();
  });

  void refreshStatus();
}());
