// Form that links a Riot web session (the `ssid` cookie) to a new or existing
// profile, so the server can read the shop without Riot Client.
export function createSavedSessionForm({ send, onSaved }) {
  const form = document.getElementById('cookie-form');
  const profileSelect = document.getElementById('cookie-account');
  const newFields = document.getElementById('cookie-new-fields');
  const alias = document.getElementById('cookie-alias');
  const email = document.getElementById('cookie-email');
  const cookie = document.getElementById('cookie-value');
  const feedback = document.getElementById('cookie-feedback');
  const submit = form.querySelector('button[type="submit"]');
  let busy = false;

  function show(message, failed = false) {
    feedback.dataset.error = String(failed);
    feedback.textContent = message;
  }

  function toggleNewFields() {
    const creating = !profileSelect.value;
    newFields.hidden = !creating;
    alias.required = creating;
  }

  profileSelect.addEventListener('change', () => {
    toggleNewFields();
    show('');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const id = profileSelect.value;
    const controls = [profileSelect, alias, email, cookie, submit];
    busy = true;
    controls.forEach((element) => { element.disabled = true; });
    show('Comprobando la sesión con Riot…');
    try {
      const saved = id
        ? await send(`/api/cuentas/${id}/sesion`, 'PUT', { cookie: cookie.value })
        : await send('/api/cuentas', 'POST', { alias: alias.value, email: email.value, cookie: cookie.value });
      cookie.value = '';
      alias.value = '';
      email.value = '';
      show(`Sesión guardada para ${saved.alias}.`);
      onSaved(saved, !id);
    } catch (error) {
      show(error.message, true);
    } finally {
      busy = false;
      controls.forEach((element) => { element.disabled = false; });
    }
  });

  return {
    // Keeps the profile list in step with the saved profiles.
    setProfiles(profiles, preferredId) {
      const current = preferredId ?? profileSelect.value;
      profileSelect.replaceChildren(
        new Option('Perfil nuevo', ''),
        ...profiles.map((profile) => new Option(profile.alias, profile.id)),
      );
      profileSelect.value = profiles.some((profile) => profile.id === current) ? current : '';
      toggleNewFields();
    },
    // Opens the form on an existing profile, for "Volver a conectar".
    focusProfile(id) {
      profileSelect.value = id;
      toggleNewFields();
      show('');
      cookie.focus();
    },
  };
}
