export function createMailSettings({ load, send, currentAccount }) {
  const form = document.getElementById('mail-form');
  const fields = form.elements;
  const state = document.getElementById('mail-state');
  const passwordHelp = document.getElementById('mail-password-help');
  const recipient = document.getElementById('alert-recipient');
  const accountLabel = document.getElementById('alert-account');
  const test = document.getElementById('mail-test');
  const testState = document.getElementById('mail-test-state');
  const save = form.querySelector('button[type="submit"]');
  let settings;
  let request;
  let saving = false;
  let sending = false;
  let viewedId;

  function show(element, message, failed = false) {
    element.dataset.error = String(failed);
    element.textContent = message;
  }

  function showRecipient() {
    const account = currentAccount();
    if (viewedId !== account?.id) show(testState, '');
    viewedId = account?.id;
    accountLabel.textContent = account?.alias ?? 'Selecciona un perfil de Riot.';
    recipient.textContent = account ? account.email || 'Este perfil aún no tiene correo.' : '';
    test.disabled = saving || sending || !settings?.configured || !account?.email;
  }

  function showSettings(data) {
    settings = data;
    for (const name of ['host', 'port', 'security', 'user', 'from']) fields[name].value = data[name];
    fields.enabled.checked = data.enabled;
    fields.password.value = '';
    fields.password.required = !data.configured;
    passwordHelp.textContent = data.configured ? 'Déjala en blanco para conservar la contraseña guardada.' : '';
    show(state, data.enabled ? 'Avisos automáticos activos.' : data.configured ? 'Buzón guardado. Avisos automáticos desactivados.' : 'Buzón de salida sin configurar.');
    showRecipient();
  }

  async function open() {
    showRecipient();
    if (settings || request) return;
    for (const field of fields) field.disabled = true;
    request = load('/api/correo');
    try { showSettings(await request); }
    catch (error) { show(state, error.message, true); }
    finally {
      request = undefined;
      for (const field of fields) field.disabled = false;
    }
  }

  fields.security.addEventListener('change', () => {
    if (['465', '587'].includes(fields.port.value)) fields.port.value = fields.security.value === 'tls' ? '465' : '587';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving || sending) return;
    const body = Object.fromEntries(new FormData(form));
    body.port = Number(body.port);
    body.enabled = fields.enabled.checked;
    saving = true;
    for (const field of fields) field.disabled = true;
    showRecipient();
    show(state, 'Guardando configuración…');
    try { showSettings(await send(form.getAttribute('action'), 'POST', body)); }
    catch (error) { show(state, error.message, true); }
    finally {
      saving = false;
      for (const field of fields) field.disabled = false;
      showRecipient();
    }
  });

  test.addEventListener('click', async () => {
    const account = currentAccount();
    if (test.disabled || !account?.email) return;
    sending = true;
    save.disabled = true;
    showRecipient();
    show(testState, 'Enviando correo de prueba…');
    try {
      await send('/api/correo/prueba', 'POST', { accountId: account.id });
      if (viewedId === account.id) show(testState, `El servidor SMTP aceptó el mensaje para ${account.email}.`);
    } catch (error) {
      if (viewedId === account.id) show(testState, error.message, true);
    } finally {
      sending = false;
      save.disabled = false;
      showRecipient();
    }
  });

  return { open };
}
