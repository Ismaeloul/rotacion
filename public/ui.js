import { createSkinsView } from './skins.js';
import { favoriteControl, qualityBadge, updateFavoriteControl } from './skin-controls.js';
import { createMailSettings } from './mail-settings.js';
import { createSavedSessionForm } from './saved-session.js';

const byId = (id) => document.getElementById(id);
const offers = byId('offers');
const source = byId('source');
const empty = byId('empty');
const featured = byId('featured');
const bundles = byId('bundles');
const bundleChoices = byId('bundle-choices');
const bundlesEmpty = byId('bundles-empty');
const clock = byId('countdown');
const reset = byId('reset-at');
const form = byId('connection');
const shopAccount = byId('shop-account');
const shopAccountField = byId('shop-account-field');
const shopSignIn = byId('shop-sign-in');
const submit = byId('sync');
const feedback = byId('feedback');
const accountList = byId('account-list');
const accountsEmpty = byId('accounts-empty');
const accountForm = byId('account-form');
const accountAlias = byId('account-alias');
const accountEmail = byId('account-email');
const accountFeedback = byId('account-feedback');
const accountSubmit = byId('save-account');
const accountCancel = byId('cancel-edit');
const riotOpen = byId('riot-open');
const riotDetect = byId('riot-detect');
const riotContinue = byId('riot-continue');
const riotState = byId('riot-state');
const number = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const preferenceKey = 'rotacion.activeAccount';
let rotation;
let bundleClocks = [];
let selectedBundle;
let profiles = [];
let editingId;
let linkProof;
let localAccountId;
let detecting = false;
let detectionTimer;
let shopBusy = false;
let accountBusy = false;
let initialized = false;
let viewSequence = 0;
let activePage = 'tienda';
let activeDetail;
let favoriteWrites = Promise.resolve();
let shopNeedsLoad = false;
let lastShopAttempt = 0;

function showStatus(message, failed = false) {
  feedback.dataset.error = String(failed);
  feedback.textContent = message;
}

async function load(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'No se pudo completar la consulta.');
  return data;
}

const send = (path, method, body) => load(path, {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

function viewedAccount() {
  return profiles.find((profile) => profile.id === shopAccount.value);
}

function rememberAccount(id) {
  try { localStorage.setItem(preferenceKey, id); }
  catch { /* The current page still works with browser storage disabled. */ }
}

function rememberedAccount() {
  try { return localStorage.getItem(preferenceKey); }
  catch { return null; }
}

function saveFavorite(id, skinId, selected) {
  const saved = favoriteWrites.then(async () => {
    const updated = await send(`/api/cuentas/${id}/favoritos`, 'PUT', { skinId, selected });
    profiles = profiles.map((profile) => profile.id === updated.id ? updated : profile);
    const favorites = new Set(updated.favorites);
    for (const button of document.querySelectorAll('button[data-favorite-account]')) {
      if (button.dataset.favoriteAccount === id) updateFavoriteControl(button, favorites.has(button.dataset.favoriteSkin));
    }
  });
  favoriteWrites = saved.catch(() => {});
  return saved;
}

const skinsView = createSkinsView({ load, saveFavorite, currentAccount: viewedAccount });
const mailSettings = createMailSettings({ load, send, currentAccount: viewedAccount });
const savedSessionForm = createSavedSessionForm({
  send,
  onSaved(saved, created) {
    profiles = created ? [...profiles, saved] : profiles.map((profile) => profile.id === saved.id ? saved : profile);
    renderAccounts(created ? saved.id : shopAccount.value);
    if (created) goToShop(saved.id);
  },
});

async function forgetSession(profile, button) {
  button.disabled = true;
  try {
    const saved = await send(`/api/cuentas/${profile.id}/sesion`, 'DELETE', {});
    profiles = profiles.map((entry) => entry.id === saved.id ? saved : entry);
    renderAccounts();
    showRiotState(`Se quitó la sesión guardada de ${saved.alias}.`);
  } catch (error) {
    showRiotState(error.message, true);
    button.disabled = false;
  }
}

function renderPageContent() {
  if (activePage === 'skins') void skinsView.open(activeDetail);
  if (activePage === 'avisos') void mailSettings.open();
}

function navigate(focus = false) {
  const [page, detail] = location.hash.slice(1).split('/');
  const pages = ['tienda', 'skins', 'avisos', 'cuentas'];
  activePage = pages.includes(page) ? page : 'tienda';
  activeDetail = detail;
  for (const id of pages) {
    byId(id).hidden = id !== activePage;
    document.querySelector(`.navigation-links a[href="#${id}"]`).setAttribute('aria-current', id === activePage ? 'page' : 'false');
  }
  setShopControls();
  if (initialized && activePage === 'cuentas') void detectRiotSession();
  if (activePage === 'tienda' && shopNeedsLoad) void viewAccount();
  else {
    renderPageContent();
    updateClock();
  }
  if (focus) {
    window.scrollTo(0, 0);
    byId(activePage).focus({ preventScroll: true });
  }
}

window.addEventListener('hashchange', () => navigate(true));

function updateClock() {
  if (!rotation || activePage !== 'tienda') return;
  const now = Date.now();
  const seconds = Math.max(0, Math.ceil((rotation.expiresAt - now) / 1000));
  const expired = seconds === 0;
  const hh = Math.floor(seconds / 3600);
  const mm = Math.floor(seconds % 3600 / 60);
  const ss = seconds % 60;
  const clockLabel = expired ? 'Caducada' : [hh, mm, ss].map((value) => String(value).padStart(2, '0')).join(':');
  if (clock.textContent !== clockLabel) clock.textContent = clockLabel;
  if (offers.dataset.expired !== String(expired)) offers.dataset.expired = String(expired);

  const account = viewedAccount();
  const demoMode = rotation.source === 'demo';
  const type = demoMode ? 'demo' : expired ? 'expired' : 'riot';
  const label = demoMode ? 'Datos de ejemplo'
    : `${expired ? 'Rotación caducada' : 'Actualizado'} · ${account?.alias ?? 'Riot'}`;
  if (source.dataset.type !== type) source.dataset.type = type;
  if (source.textContent !== label) source.textContent = label;

  for (const { card, deadline, time } of bundleClocks) {
    const remaining = deadline - now;
    const minutes = Math.ceil(remaining / 60_000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes % 1440 / 60);
    const elapsed = remaining <= 0;
    const summary = days > 0 ? `${days} d ${hours} h` : hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
    const label = elapsed ? 'Caducado' : summary;
    if (time.textContent !== label) time.textContent = label;
    if (card.dataset.expired !== String(elapsed)) card.dataset.expired = String(elapsed);
  }
}

function renderBundles(data) {
  featured.hidden = false;
  bundleClocks = [];
  const entries = data.bundles ?? [];
  if (!entries.some((bundle) => bundle.id === selectedBundle)) selectedBundle = entries[0]?.id;

  const cards = entries.map((bundle, index) => {
    const card = byId('bundle-template').content.firstElementChild.cloneNode(true);
    card.id = `bundle-${index}`;
    card.hidden = bundle.id !== selectedBundle;
    card.querySelector('h3').textContent = bundle.name ?? 'Lote destacado';
    card.querySelector('.bundle-price').textContent = bundle.price === null ? 'Precio no disponible' : `${number.format(bundle.price)} PV`;
    const img = card.querySelector('img');
    if (bundle.image) {
      img.fetchPriority = card.hidden ? 'low' : 'high';
      if (card.hidden) img.loading = 'lazy';
      img.src = bundle.image;
      img.addEventListener('error', () => img.remove(), { once: true });
    } else {
      img.remove();
    }

    const time = card.querySelector('.bundle-time');
    if (bundle.expiresAt === null) {
      time.textContent = 'Sin fecha de fin disponible';
    } else {
      time.title = date.format(bundle.expiresAt);
      bundleClocks.push({ card, deadline: bundle.expiresAt, time });
    }
    return card;
  });
  bundles.replaceChildren(...cards);
  const choices = entries.length > 1 ? entries.map((bundle, index) => {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.textContent = bundle.name ?? `Lote ${index + 1}`;
    choice.setAttribute('aria-controls', cards[index].id);
    choice.setAttribute('aria-pressed', String(bundle.id === selectedBundle));
    choice.addEventListener('click', () => {
      selectedBundle = bundle.id;
      const image = cards[index].querySelector('img');
      if (image) {
        image.fetchPriority = 'high';
        image.loading = 'eager';
      }
      cards.forEach((card, cardIndex) => { card.hidden = cardIndex !== index; });
      choices.forEach((button, buttonIndex) => button.setAttribute('aria-pressed', String(buttonIndex === index)));
    });
    return choice;
  }) : [];
  bundleChoices.replaceChildren(...choices);
  bundleChoices.hidden = choices.length === 0;
  bundlesEmpty.hidden = cards.length > 0;
  if (!cards.length) {
    bundlesEmpty.textContent = data.bundles ? 'No hay lotes destacados en esta rotación.' : 'Riot no devolvió los lotes destacados.';
  }
}

function render(data) {
  rotation = data;
  const account = data.source === 'riot' ? viewedAccount() : null;
  const cards = data.offers.map((offer) => {
    const card = byId('offer-template').content.firstElementChild.cloneNode(true);
    card.querySelector('h3').textContent = offer.name ?? 'Skin sin ficha';
    card.querySelector('.offer-info').append(qualityBadge(offer.tier));
    card.querySelector('.price').textContent = offer.price === null ? 'Precio no disponible' : `${number.format(offer.price)} PV`;
    const star = favoriteControl({ id: offer.skinId, name: offer.name ?? 'esta skin' }, account, saveFavorite, (message) => showStatus(message, true));
    if (star) card.append(star);
    const img = card.querySelector('img');
    if (offer.image) {
      img.src = offer.image;
      img.addEventListener('error', () => img.remove(), { once: true });
    } else {
      img.remove();
    }
    return card;
  });
  offers.replaceChildren(...cards);
  empty.hidden = cards.length > 0;
  if (!cards.length) empty.textContent = 'Riot no devuelve ofertas para esta rotación.';
  source.hidden = false;
  reset.textContent = data.source === 'demo' ? 'Cuenta atrás de ejemplo' : `Cambio previsto ${date.format(data.expiresAt)}`;
  renderBundles(data);
  updateClock();
}

function setShopControls() {
  const storePage = activePage === 'tienda';
  const signedIn = Boolean(viewedAccount());
  shopAccountField.hidden = profiles.length === 0 || !['tienda', 'skins', 'avisos'].includes(activePage);
  shopSignIn.hidden = !initialized || signedIn || !storePage;
  submit.hidden = !signedIn || !storePage;
  feedback.hidden = !storePage;
  form.hidden = shopAccountField.hidden && !storePage;
  shopAccount.disabled = shopBusy;
  submit.disabled = shopBusy;
}

function emptyShop(message) {
  rotation = null;
  bundleClocks = [];
  featured.hidden = true;
  source.hidden = true;
  offers.replaceChildren();
  empty.hidden = false;
  empty.textContent = message;
  clock.textContent = '—';
  reset.textContent = '';
}

async function viewAccount() {
  const ticket = ++viewSequence;
  const account = viewedAccount();
  setShopControls();
  renderPageContent();
  shopNeedsLoad = activePage !== 'tienda';
  if (shopNeedsLoad) return;
  showStatus('');
  if (!account) {
    emptyShop('Inicia sesión con Riot para ver tus ofertas diarias.');
    return;
  }

  emptyShop(`Cargando la tienda de ${account.alias}…`);
  shopBusy = true;
  setShopControls();
  try {
    const snapshot = await load(`/api/cuentas/${account.id}/tienda`);
    if (ticket !== viewSequence) return;
    if (snapshot) {
      render(snapshot);
      showStatus(`Consultada ${date.format(snapshot.fetchedAt)}.`);
    }
  } catch (error) {
    if (ticket === viewSequence) emptyShop(error.message);
  } finally {
    shopBusy = false;
    setShopControls();
  }
  if (ticket === viewSequence && activePage === 'tienda' && (!rotation || rotation.expiresAt <= Date.now())) await refreshShop();
}

function showAccountForm(profile, proof) {
  editingId = profile?.id;
  linkProof = proof;
  accountForm.hidden = !editingId && !linkProof;
  byId('account-form-heading').textContent = editingId ? 'Editar perfil' : 'Configurar perfil';
  accountAlias.value = profile?.alias ?? '';
  accountEmail.value = profile?.email ?? '';
  accountSubmit.textContent = editingId ? 'Guardar cambios' : 'Guardar y ver mi tienda';
  accountFeedback.textContent = '';
  accountFeedback.dataset.error = 'false';
}

function goToShop(id) {
  if (shopBusy) return;
  shopAccount.value = id;
  rememberAccount(id);
  void viewAccount();
  location.hash = 'tienda';
}

function renderAccounts(activeId = shopAccount.value) {
  const cards = profiles.map((profile) => {
    const card = byId('account-template').content.cloneNode(true);
    card.querySelector('h3').textContent = profile.alias;
    card.querySelector('.account-recipient').textContent = profile.email || 'Sin correo para avisos';
    card.querySelector('.account-last-check').textContent = profile.lastCheckedAt
      ? `Consultada ${date.format(profile.lastCheckedAt)}` : 'Sin consultas guardadas';
    const session = card.querySelector('.account-session');
    const sessionButton = card.querySelector('.forget-session');
    const saved = profile.savedSession;
    session.dataset.state = saved?.state ?? 'none';
    session.textContent = !saved ? 'Solo con Riot Client'
      : saved.state === 'ok' ? `Sesión guardada desde ${date.format(saved.updatedAt)}` : 'La sesión guardada caducó';
    sessionButton.hidden = !saved;
    sessionButton.textContent = saved?.state === 'expired' ? 'Volver a conectar' : 'Quitar sesión';
    sessionButton.setAttribute('aria-label', `${sessionButton.textContent} de ${profile.alias}`);
    sessionButton.addEventListener('click', () => {
      if (saved?.state === 'expired') savedSessionForm.focusProfile(profile.id);
      else void forgetSession(profile, sessionButton);
    });
    const open = card.querySelector('.open-account-shop');
    open.setAttribute('aria-label', `Ver tienda de ${profile.alias}`);
    open.addEventListener('click', () => goToShop(profile.id));
    const edit = card.querySelector('.edit-account');
    edit.setAttribute('aria-label', `Editar cuenta de ${profile.alias}`);
    edit.addEventListener('click', () => {
      if (accountBusy) return;
      clearTimeout(detectionTimer);
      showAccountForm(profile);
      accountAlias.focus();
    });
    return card;
  });

  accountList.replaceChildren(...cards);
  accountsEmpty.hidden = cards.length > 0;
  accountsEmpty.textContent = 'Todavía no hay cuentas vinculadas.';
  shopAccount.replaceChildren(
    ...profiles.map((profile) => new Option(profile.alias, profile.id)),
  );
  shopAccount.value = profiles.some((profile) => profile.id === activeId) ? activeId : profiles[0]?.id ?? '';
  savedSessionForm.setProfiles(profiles);
  setShopControls();
}

shopAccount.addEventListener('change', () => {
  rememberAccount(shopAccount.value);
  void viewAccount();
});

function showRiotState(message, failed = false) {
  riotState.dataset.error = String(failed);
  riotState.textContent = message;
}

async function detectRiotSession({ focus = false, previous, until = 0 } = {}) {
  if (detecting || accountBusy || activePage !== 'cuentas') return;
  detecting = true;
  riotDetect.disabled = true;
  if (focus) showRiotState('Detectando sesión…');
  try {
    const session = await load('/api/sesion');
    if (activePage !== 'cuentas') return;
    if (session.state === 'unsupported') {
      // Server without Riot Client (Umbrel): only saved sessions work here.
      byId('riot-client').hidden = true;
      byId('connection-tip').textContent = 'Para consultar tu tienda, conecta una sesión guardada en Cuentas.';
      return;
    }
    localAccountId = session.accountId;
    const profile = profiles.find(({ id }) => id === localAccountId);
    riotContinue.hidden = !profile;
    if (session.state === 'new') {
      showRiotState('Sesión detectada. Guarda un nombre y tu correo para ver tu tienda.');
      if (!editingId && linkProof !== session.proof) showAccountForm(null, session.proof);
      if (focus && !accountForm.hidden) accountAlias.focus();
    } else {
      if (linkProof) showAccountForm();
      if (profile) showRiotState(`Sesión abierta en Riot Client: ${profile.alias}.`);
      else showRiotState(session.message ?? 'Inicia sesión en Riot Client y vuelve aquí.');
      if (focus && profile) riotContinue.focus();
    }
    if (Date.now() < until && (session.state === 'inactive' || localAccountId === previous && session.state === 'linked')) {
      detectionTimer = setTimeout(() => { void detectRiotSession({ previous, until }); }, 3000);
    }
  } catch (error) {
    showRiotState(error.message, true);
  } finally {
    detecting = false;
    riotDetect.disabled = false;
  }
}

riotOpen.addEventListener('click', async () => {
  riotOpen.disabled = true;
  clearTimeout(detectionTimer);
  showRiotState('Abriendo Riot Client…');
  const previous = localAccountId;
  try {
    await send('/api/sesion/abrir', 'POST', {});
    showRiotState('Completa el inicio de sesión en Riot Client.');
    detectionTimer = setTimeout(() => { void detectRiotSession({ previous, until: Date.now() + 90_000 }); }, 1500);
  } catch (error) {
    showRiotState(error.message, true);
  } finally {
    riotOpen.disabled = false;
  }
});
riotDetect.addEventListener('click', () => {
  clearTimeout(detectionTimer);
  void detectRiotSession({ focus: true });
});
riotContinue.addEventListener('click', () => {
  if (localAccountId) goToShop(localAccountId);
});

accountCancel.addEventListener('click', () => {
  showAccountForm();
  riotDetect.focus();
});

accountForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (accountBusy) return;
  const id = editingId;
  const body = { alias: accountAlias.value, email: accountEmail.value, proof: linkProof };
  const fields = [accountAlias, accountEmail, accountSubmit, accountCancel];
  accountBusy = true;
  fields.forEach((element) => { element.disabled = true; });
  accountFeedback.dataset.error = 'false';
  accountFeedback.textContent = id ? 'Guardando cambios…' : 'Vinculando la cuenta de Riot Client…';
  try {
    const saved = await send(id ? `/api/cuentas/${id}` : '/api/cuentas', id ? 'PATCH' : 'POST', body);
    profiles = id ? profiles.map((profile) => profile.id === id ? saved : profile) : [...profiles, saved];
    renderAccounts(id ? shopAccount.value : saved.id);
    showAccountForm();
    showRiotState(id ? `Cambios guardados para ${saved.alias}.` : `Sesión guardada para ${saved.alias}.`);
    if (!id) goToShop(saved.id);
    else {
      const edit = [...accountList.querySelectorAll('.edit-account')][profiles.findIndex((profile) => profile.id === id)];
      edit?.focus();
    }
  } catch (error) {
    accountFeedback.dataset.error = 'true';
    accountFeedback.textContent = error.message;
  } finally {
    accountBusy = false;
    fields.forEach((element) => { element.disabled = false; });
  }
});

async function refreshShop() {
  const account = viewedAccount();
  if (shopBusy || !account) return;
  const ticket = ++viewSequence;
  lastShopAttempt = Date.now();
  shopBusy = true;
  setShopControls();
  showStatus('Consultando a Riot…');
  try {
    const data = await send('/api/tienda', 'POST', { accountId: account.id });
    profiles = profiles.map((profile) => profile.id === account.id
      ? { ...profile, lastCheckedAt: data.fetchedAt } : profile);
    if (activePage !== 'cuentas') renderAccounts();
    if (ticket !== viewSequence) return;
    render(data);
    submit.textContent = 'Actualizar tienda';
    showStatus(`Consultada ${date.format(data.fetchedAt)}.`);
  } catch (error) {
    if (account.savedSession?.state === 'ok') {
      // The server may have just marked the saved session as expired.
      load('/api/cuentas').then((list) => { profiles = list; renderAccounts(); }).catch(() => {});
    }
    if (ticket === viewSequence) {
      if (!rotation) {
        emptyShop(account.savedSession?.state === 'ok' ? `No se pudo cargar la tienda de ${account.alias}.`
          : `Abre la sesión de ${account.alias} en Riot Client o conecta una sesión guardada en Cuentas.`);
      }
      showStatus(error.message, true);
    }
  } finally {
    shopBusy = false;
    setShopControls();
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void refreshShop();
});

shopBusy = true;
navigate();
try {
  profiles = await load('/api/cuentas');
  let initialId = rememberedAccount();
  if (!profiles.some(({ id }) => id === initialId) && profiles.length > 1) {
    initialId = (await load('/api/sesion').catch(() => ({}))).accountId;
  }
  renderAccounts(initialId);
  if (shopAccount.value) rememberAccount(shopAccount.value);
} catch {
  accountsEmpty.textContent = 'No se pudieron leer las cuentas. Recarga la página para volver a intentarlo.';
}
initialized = true;
shopBusy = false;
if (activePage === 'cuentas') void detectRiotSession();
void viewAccount();
setInterval(updateClock, 1000);
setInterval(() => {
  if (activePage === 'tienda' && !document.hidden && (!rotation || rotation.expiresAt <= Date.now())
    && Date.now() - lastShopAttempt >= 60_000) void refreshShop();
}, 60_000);
