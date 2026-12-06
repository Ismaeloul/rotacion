import { createSkinsView } from './skins.js';
import { favoriteControl, updateFavoriteControl } from './skin-controls.js';
import { createMailSettings } from './mail-settings.js';
import { createSavedSessionForm } from './saved-session.js';
import { iconImage, paintTier, pointsIcon, priceLine, setArt, tierIcon, viewControl } from './tiers.js';
import { createSkinViewer } from './skin-viewer.js';
import { createBundleView } from './bundle-view.js';
import { createPassView } from './pass-view.js';

const byId = (id) => document.getElementById(id);
const offers = byId('offers');
const source = byId('source');
const empty = byId('empty');
const featured = byId('featured');
const bundles = byId('bundles');
const bundleChoices = byId('bundle-choices');
const bundlesEmpty = byId('bundles-empty');
const nightOffers = byId('night-offers');
const nightCountdown = byId('night-countdown');
const nightHidden = byId('night-hidden');
const clock = byId('countdown');
const reset = byId('reset-at');
const shopSignIn = byId('shop-sign-in');
const feedback = byId('feedback');
const accountButton = byId('account-button');
const accountMenu = byId('account-menu');
const accountOptions = byId('account-options');
const nightButton = byId('night-button');
const nightReveal = byId('night-reveal-all');
const shopPages = ['tienda', 'mercado', 'lote'];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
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
let activeAccountId = '';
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
  return profiles.find((profile) => profile.id === activeAccountId);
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

const skinsView = createSkinsView({
  load, send, saveFavorite, currentAccount: viewedAccount, currentRotation: () => rotation,
});
const bundleView = createBundleView({ load, saveFavorite });
createSkinViewer({ load });
const passView = createPassView({ load, send, currentAccount: viewedAccount });
const mailSettings = createMailSettings({ load, send, currentAccount: viewedAccount });
const savedSessionForm = createSavedSessionForm({
  send,
  onSaved(saved, created) {
    profiles = created ? [...profiles, saved] : profiles.map((profile) => profile.id === saved.id ? saved : profile);
    renderAccounts(created ? saved.id : activeAccountId);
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

async function openBundleView() {
  if (!rotation) {
    bundleView.clear(shopBusy ? 'Cargando la tienda…' : 'Abre la tienda para ver sus lotes.');
    return;
  }
  const bundle = rotation.bundles?.find(({ id }) => id === activeDetail);
  const account = rotation.source === 'riot' ? viewedAccount() : null;
  const time = await bundleView.open(bundle, account, () => skinsView.ownedSkins(account));
  bundleClocks = bundleClocks.filter(({ card }) => card.id !== 'lote');
  if (time && bundle) bundleClocks.push({ card: byId('lote'), deadline: bundle.expiresAt, time, format: 'long' });
  updateClock();
}

function renderPageContent() {
  if (activePage === 'lote') void openBundleView();
  if (activePage === 'skins') void skinsView.open(activeDetail);
  if (activePage === 'avisos') void mailSettings.open();
  if (activePage === 'pase') void passView.open();
}

function navigate(focus = false) {
  const [page, detail] = location.hash.slice(1).split('/');
  const pages = ['tienda', 'mercado', 'lote', 'skins', 'pase', 'avisos', 'cuentas'];
  activePage = pages.includes(page) ? page : 'tienda';
  activeDetail = detail;
  for (const id of pages) {
    byId(id).hidden = id !== activePage;
    const current = id === activePage || (id === 'tienda' && activePage === 'lote');
    document.querySelector(`.navigation-links a[href="#${id}"]`)?.setAttribute('aria-current', current ? 'page' : 'false');
  }
  nightButton.setAttribute('aria-current', activePage === 'mercado' ? 'page' : 'false');
  setShopControls();
  if (initialized && activePage === 'cuentas') void detectRiotSession();
  if (shopPages.includes(activePage) && shopNeedsLoad) void viewAccount();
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

// 16:17:33:04 for bundles (days first, as in the game), 22:32:59 for offers.
function clockText(milliseconds, withDays) {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const days = Math.floor(total / 86_400);
  const hours = withDays ? Math.floor(total % 86_400 / 3600) : Math.floor(total / 3600);
  const parts = [...(withDays ? [days] : []), hours, Math.floor(total % 3600 / 60), total % 60];
  return parts.map((value) => String(value).padStart(2, '0')).join(':');
}

function longClock(milliseconds) {
  const minutes = Math.max(0, Math.ceil(milliseconds / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  return days > 0 ? `${days} d ${hours} h` : hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

function updateClock() {
  if (!rotation || !shopPages.includes(activePage)) return;
  const now = Date.now();
  const expired = rotation.expiresAt <= now;
  const clockLabel = expired ? 'Caducada' : clockText(rotation.expiresAt - now, false);
  if (clock.textContent !== clockLabel) clock.textContent = clockLabel;
  if (offers.dataset.expired !== String(expired)) offers.dataset.expired = String(expired);

  const account = viewedAccount();
  const demoMode = rotation.source === 'demo';
  const type = demoMode ? 'demo' : expired ? 'expired' : 'riot';
  const label = demoMode ? 'Datos de ejemplo'
    : expired ? 'Esperando la rotación nueva…' : `${account?.alias ?? 'Riot'} · actualizada ${date.format(rotation.fetchedAt)}`;
  if (source.dataset.type !== type) source.dataset.type = type;
  if (source.textContent !== label) source.textContent = label;

  for (const { card, deadline, time, format } of bundleClocks) {
    const remaining = deadline - now;
    const elapsed = remaining <= 0;
    const label = elapsed ? 'Terminado' : format === 'long' ? longClock(remaining) : clockText(remaining, true);
    if (time.textContent !== label) time.textContent = label;
    if (card.dataset.expired !== String(elapsed)) card.dataset.expired = String(elapsed);
  }
}

function selectBundle(index, { focus = false } = {}) {
  const cards = [...bundles.children];
  const tabs = [...bundleChoices.children];
  if (!cards[index]) return;
  selectedBundle = cards[index].dataset.bundle;
  cards.forEach((card, cardIndex) => {
    card.dataset.active = String(cardIndex === index);
    card.inert = cardIndex !== index;
  });
  tabs.forEach((tab, tabIndex) => {
    tab.setAttribute('aria-selected', String(tabIndex === index));
    tab.tabIndex = tabIndex === index ? 0 : -1;
    // Restart the progress line that moves the carousel on by itself.
    const bar = tab.querySelector('.bundle-tab-progress');
    bar.replaceWith(bar.cloneNode());
  });
  tabs[index]?.querySelector('.bundle-tab-progress').addEventListener('animationend', () => {
    if (!featured.matches(':hover, :focus-within') && !document.hidden) selectBundle((index + 1) % tabs.length);
  }, { once: true });
  if (focus) tabs[index]?.focus();
}

function renderBundles(data) {
  featured.hidden = false;
  bundleClocks = [];
  const entries = data.bundles ?? [];
  const cards = entries.map((bundle, index) => {
    const card = byId('bundle-template').content.firstElementChild.cloneNode(true);
    card.id = `bundle-${index}`;
    card.dataset.bundle = bundle.id;
    card.querySelector('h3').textContent = bundle.name ?? 'Lote destacado';
    const price = card.querySelector('.bundle-price');
    if (bundle.price === null) price.textContent = 'Precio no disponible';
    else price.append(iconImage(pointsIcon, 'points-icon', 'PV'), number.format(bundle.price));
    const img = card.querySelector('.bundle-art');
    if (bundle.image) {
      img.src = bundle.image;
      img.addEventListener('error', () => img.remove(), { once: true });
    } else {
      img.remove();
    }
    const open = card.querySelector('.bundle-open');
    open.href = `#lote/${bundle.id}`;
    open.setAttribute('aria-label', `Ver el contenido de ${bundle.name ?? 'este lote'}`);
    const time = card.querySelector('.bundle-time');
    if (bundle.expiresAt === null) time.textContent = 'Sin fecha de fin';
    else {
      time.title = date.format(bundle.expiresAt);
      bundleClocks.push({ card, deadline: bundle.expiresAt, time });
    }
    return card;
  });
  bundles.replaceChildren(...cards);

  const tabs = entries.length > 1 ? entries.map((bundle, index) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'bundle-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', cards[index].id);
    tab.append(bundle.name ?? `Lote ${index + 1}`);
    const progress = document.createElement('span');
    progress.className = 'bundle-tab-progress';
    progress.setAttribute('aria-hidden', 'true');
    tab.append(progress);
    tab.addEventListener('click', () => selectBundle(index));
    tab.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (step) selectBundle((index + step + entries.length) % entries.length, { focus: true });
    });
    return tab;
  }) : [];
  bundleChoices.replaceChildren(...tabs);
  bundleChoices.hidden = tabs.length === 0;
  const start = Math.max(0, entries.findIndex((bundle) => bundle.id === selectedBundle));
  selectBundle(start);
  bundlesEmpty.hidden = cards.length > 0;
  if (!cards.length) {
    bundlesEmpty.textContent = data.bundles ? 'No hay lotes destacados en esta rotación.' : 'Riot no devolvió los lotes destacados.';
  }
}

const points = (value) => `${number.format(value)} PV`;

// The night market is only shown while Riot reports one and it has not ended.
function nightKey(market) {
  return `rotacion.night.${activeAccountId}.${Math.round(market.expiresAt / 3_600_000)}`;
}

function revealedNight(market) {
  try { return new Set(JSON.parse(localStorage.getItem(nightKey(market)) ?? '[]')); }
  catch { return new Set(); }
}

function flipNight(card, market, { focus = false } = {}) {
  if (card.dataset.revealed === 'true') return;
  card.dataset.revealed = 'true';
  card.classList.add('is-flipping');
  card.querySelector('.night-back').inert = true;
  card.querySelector('.night-front').inert = false;
  const revealed = revealedNight(market);
  revealed.add(card.dataset.offer);
  try { localStorage.setItem(nightKey(market), JSON.stringify([...revealed])); }
  catch { /* Revealing still works for this visit. */ }
  if (focus) card.querySelector('.night-front').focus({ preventScroll: true });
  nightReveal.hidden = !nightOffers.querySelector('.night-card:not([data-revealed="true"])');
}

// The night market has its own page, reached from the moon button. Cards the
// player has not revealed in the game start face down and flip on click.
function renderNightMarket(data, account) {
  const market = data.nightMarket;
  const active = Boolean(market && market.expiresAt > Date.now());
  nightButton.hidden = !active;
  if (!active) {
    nightOffers.replaceChildren();
    nightReveal.hidden = true;
    nightHidden.hidden = false;
    nightHidden.textContent = 'Ahora mismo no hay mercado nocturno. El botón aparecerá arriba cuando Riot lo abra.';
    nightCountdown.textContent = '—';
    return;
  }
  const revealed = revealedNight(market);
  const cards = market.offers.map((offer, index) => {
    const card = byId('night-template').content.firstElementChild.cloneNode(true);
    const front = card.querySelector('.night-front');
    const back = card.querySelector('.night-back');
    card.dataset.offer = offer.id;
    paintTier(front, offer.tier, index);
    card.style.setProperty('--i', index);
    front.tabIndex = -1;
    front.querySelector('.offer-name').textContent = offer.name ?? 'Skin sin ficha';
    const open = viewControl({ id: offer.skinId, name: offer.name });
    if (open) front.append(open);
    front.querySelector('.night-discount').textContent = offer.discountPercent === null ? '' : `−${offer.discountPercent}%`;
    const now = offer.discountedPrice ?? offer.price;
    priceLine(front.querySelector('.night-price'), now, null);
    const icon = tierIcon(offer.tier);
    if (icon) front.append(iconImage(icon, 'tier-icon night-tier', offer.tier.name));
    const original = front.querySelector('.night-original');
    if (offer.price !== null && offer.discountedPrice !== null && offer.discountedPrice < offer.price) {
      original.textContent = number.format(offer.price);
      original.setAttribute('aria-label', `antes ${points(offer.price)}`);
    } else {
      original.remove();
    }
    const star = favoriteControl({ id: offer.skinId, name: offer.name ?? 'esta skin' }, account, saveFavorite, (message) => showStatus(message, true));
    if (star) front.append(star);
    setArt(front, offer.image);
    back.setAttribute('aria-label', `Revelar la oferta ${index + 1} del mercado nocturno`);
    back.addEventListener('click', () => flipNight(card, market, { focus: true }));
    const shown = offer.seen || revealed.has(offer.id);
    card.dataset.revealed = String(shown);
    back.inert = shown;
    front.inert = !shown;
    return card;
  });
  nightOffers.replaceChildren(...cards);
  nightReveal.hidden = !cards.some((card) => card.dataset.revealed !== 'true');
  nightReveal.onclick = () => {
    const hidden = cards.filter((card) => card.dataset.revealed !== 'true');
    hidden.forEach((card, order) => setTimeout(() => flipNight(card, market), reducedMotion.matches ? 0 : order * 140));
    nightReveal.hidden = true;

  };
  nightHidden.hidden = cards.length > 0;
  nightHidden.textContent = 'Riot no devolvió las ofertas de tu mercado nocturno.';
  nightCountdown.title = date.format(market.expiresAt);
  bundleClocks.push({ card: byId('mercado'), deadline: market.expiresAt, time: nightCountdown, format: 'long' });
}

function render(data) {
  rotation = data;
  const account = data.source === 'riot' ? viewedAccount() : null;
  const cards = data.offers.map((offer, index) => {
    const card = byId('offer-template').content.firstElementChild.cloneNode(true);
    paintTier(card, offer.tier, index);
    card.querySelector('.offer-name').textContent = offer.name ?? 'Skin sin ficha';
    const open = viewControl({ id: offer.skinId, name: offer.name });
    if (open) card.append(open);
    priceLine(card.querySelector('.offer-price'), offer.price, offer.tier);
    const star = favoriteControl({ id: offer.skinId, name: offer.name ?? 'esta skin' }, account, saveFavorite, (message) => showStatus(message, true));
    if (star) card.append(star);
    setArt(card, offer.image);
    return card;
  });
  offers.replaceChildren(...cards);
  empty.hidden = cards.length > 0;
  if (!cards.length) empty.textContent = 'Riot no devuelve ofertas para esta rotación.';
  source.hidden = false;
  reset.textContent = data.source === 'demo' ? 'Cuenta atrás de ejemplo' : `Cambio previsto ${date.format(data.expiresAt)}`;
  renderBundles(data);
  renderNightMarket(data, account);
  if (activePage === 'lote') void openBundleView();
  updateClock();
}

function setShopControls() {
  const account = viewedAccount();
  accountButton.hidden = profiles.length === 0;
  shopSignIn.hidden = !initialized || profiles.length > 0;
  if (account) {
    accountButton.querySelector('.account-avatar').textContent = [...account.alias][0]?.toUpperCase() ?? '?';
    accountButton.querySelector('.account-button-name').textContent = account.alias;
    accountButton.setAttribute('aria-label', `Cuenta: ${account.alias}. Cambiar de cuenta`);
  }
}

function emptyShop(message) {
  rotation = null;
  bundleClocks = [];
  featured.hidden = true;
  nightButton.hidden = true;
  source.hidden = true;
  offers.replaceChildren();
  empty.hidden = false;
  empty.textContent = message;
  clock.textContent = '—';
  reset.textContent = '';
  if (activePage === 'lote') bundleView.clear(message);
}

async function viewAccount() {
  const ticket = ++viewSequence;
  const account = viewedAccount();
  setShopControls();
  void passView.wallet(account);
  renderPageContent();
  shopNeedsLoad = !shopPages.includes(activePage);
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
  if (ticket === viewSequence && (!rotation || rotation.expiresAt <= Date.now())) await refreshShop();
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

function selectAccount(id) {
  if (shopBusy || id === activeAccountId) return;
  activeAccountId = id;
  rememberAccount(id);
  renderAccounts();
  void viewAccount();
}

function goToShop(id) {
  if (shopBusy) return;
  activeAccountId = id;
  rememberAccount(id);
  renderAccounts();
  void viewAccount();
  location.hash = 'tienda';
}

function renderAccounts(activeId = activeAccountId) {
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
  activeAccountId = profiles.some((profile) => profile.id === activeId) ? activeId : profiles[0]?.id ?? '';
  accountOptions.replaceChildren(...profiles.map((profile) => {
    const item = document.createElement('li');
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'account-option';
    option.setAttribute('aria-current', String(profile.id === activeAccountId));
    const avatar = document.createElement('span');
    avatar.className = 'account-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = [...profile.alias][0]?.toUpperCase() ?? '?';
    const text = document.createElement('span');
    text.className = 'account-option-text';
    const name = document.createElement('span');
    name.className = 'account-option-name';
    name.textContent = profile.alias;
    const detail = document.createElement('span');
    detail.className = 'account-option-detail';
    detail.textContent = profile.savedSession?.state === 'expired' ? 'Sesión caducada'
      : profile.lastCheckedAt ? `Actualizada ${date.format(profile.lastCheckedAt)}` : 'Sin consultas todavía';
    text.append(name, detail);
    option.append(avatar, text);
    option.addEventListener('click', () => {
      accountMenu.hidePopover();
      selectAccount(profile.id);
    });
    item.append(option);
    return item;
  }));
  savedSessionForm.setProfiles(profiles);
  setShopControls();
}

accountMenu.addEventListener('toggle', (event) => {
  accountButton.setAttribute('aria-expanded', String(event.newState === 'open'));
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
    renderAccounts(id ? activeAccountId : saved.id);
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


shopBusy = true;
navigate();
try {
  profiles = await load('/api/cuentas');
  let initialId = rememberedAccount();
  if (!profiles.some(({ id }) => id === initialId) && profiles.length > 1) {
    initialId = (await load('/api/sesion').catch(() => ({}))).accountId;
  }
  renderAccounts(initialId);
  if (activeAccountId) rememberAccount(activeAccountId);
} catch {
  accountsEmpty.textContent = 'No se pudieron leer las cuentas. Recarga la página para volver a intentarlo.';
}
initialized = true;
shopBusy = false;
if (activePage === 'cuentas') void detectRiotSession();
void viewAccount();
setInterval(updateClock, 1000);
setInterval(() => {
  if (shopPages.includes(activePage) && !document.hidden && (!rotation || rotation.expiresAt <= Date.now())
    && Date.now() - lastShopAttempt >= 60_000) void refreshShop();
}, 60_000);
