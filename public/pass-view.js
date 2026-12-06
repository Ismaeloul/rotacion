import { iconImage, paintTier, pointsIcon } from './tiers.js';

const media = 'https://media.valorant-api.com/currencies';
const currencies = [
  { key: 'vp', name: 'Puntos de VALORANT', short: 'PV', icon: pointsIcon },
  { key: 'radianite', name: 'Puntos de radianita', short: 'radianita', icon: `${media}/e59aa87c-4cbf-517a-5983-6e81511be9b7/displayicon.png` },
  { key: 'kingdom', name: 'Créditos Kingdom', short: 'créditos', icon: `${media}/85ca954a-41f2-ce94-9b45-8ca3dd39a00d/displayicon.png` },
];
const number = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const day = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long' });
const stale = 10 * 60 * 1000;
const dayLength = 24 * 60 * 60 * 1000;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function rewardTile(reward, state, index) {
  const tile = element('li', 'reward');
  tile.dataset.kind = reward.kind;
  tile.dataset.state = state;
  if (reward.free) tile.dataset.free = 'true';
  if (reward.skin) paintTier(tile, reward.skin.tier, index);
  else tile.style.setProperty('--i', index);

  const art = element('div', 'reward-art');
  if (reward.kind === 'title') art.append(element('span', 'reward-title-text', reward.name ?? 'Título'));
  else if (reward.image) art.append(iconImage(reward.image, 'reward-image'));

  const tags = element('p', 'reward-tags');
  tags.append(element('span', 'reward-level', `Nv. ${reward.level}`));
  if (reward.free) tags.append(element('span', 'reward-tag', 'Gratis'));
  if (state === 'earned') tags.append(element('span', 'reward-tag reward-tag-earned', 'Conseguida'));
  if (state === 'locked') tags.append(element('span', 'reward-tag reward-tag-locked', 'Prémium'));

  const name = element('p', 'reward-name', reward.kind === 'title' ? `«${reward.name ?? 'Título'}»` : reward.name ?? reward.label);
  const type = element('p', 'reward-type', reward.skin?.tier ? `${reward.label} · ${reward.skin.tier.name.replace('Edición ', '')}` : reward.label);
  tile.append(art, tags, name, type);
  tile.setAttribute('aria-label', `Nivel ${reward.level}: ${reward.label} ${reward.name ?? ''}${reward.free ? ', gratis' : ''}. ${
    state === 'earned' ? 'Conseguida' : state === 'locked' ? 'Solo con el pase prémium' : state === 'next' ? 'Siguiente' : 'Pendiente'}.`);
  return tile;
}

function rewardState(reward, pass) {
  if (reward.earned) return 'earned';
  if (!reward.free && pass.premium === false) return 'locked';
  return reward.level === pass.level + 1 ? 'next' : 'pending';
}

export function createPassView({ load, send, currentAccount }) {
  const byId = (id) => document.getElementById(id);
  const walletButton = byId('wallet-button');
  const state = byId('pass-state');
  const rewardsList = byId('pass-rewards');
  const refreshButton = byId('progress-refresh');
  const cache = new Map();
  const pending = new Map();
  let shown;

  function progress(account, refresh = false) {
    if (pending.has(account.id)) return pending.get(account.id);
    const request = (async () => {
      let data = refresh ? null : cache.get(account.id) ?? await load(`/api/cuentas/${account.id}/progreso`).catch(() => null);
      if (data) cache.set(account.id, data);
      if (!data || refresh || Date.now() - data.fetchedAt > stale) {
        try {
          data = await send(`/api/cuentas/${account.id}/progreso`, 'POST', {});
          cache.set(account.id, data);
        } catch (error) {
          if (!data) throw error;
        }
      }
      return data;
    })().finally(() => pending.delete(account.id));
    pending.set(account.id, request);
    return request;
  }

  function renderWallet(account, data) {
    if (currentAccount()?.id !== account?.id) return;
    walletButton.hidden = !data?.wallet;
    if (!data?.wallet) return;
    for (const amount of walletButton.querySelectorAll('.wallet-amount')) {
      const currency = currencies.find(({ key }) => key === amount.dataset.currency);
      amount.replaceChildren(iconImage(currency.icon, 'wallet-icon'), number.format(data.wallet[currency.key]));
    }
    walletButton.setAttribute('aria-label', `Saldo de ${account.alias}: ${currencies.map(({ key, short }) => `${number.format(data.wallet[key])} ${short}`).join(', ')}. Ver pase y cartera`);
    walletButton.title = `Actualizado ${date.format(data.fetchedAt)}`;

    byId('wallet-list').replaceChildren(...currencies.map((currency) => {
      const item = element('li', 'wallet-item');
      item.dataset.currency = currency.key;
      item.append(iconImage(currency.icon, 'wallet-item-icon'), element('span', 'wallet-item-value', number.format(data.wallet[currency.key])), element('span', 'wallet-item-name', currency.name));
      return item;
    }));
    byId('progress-updated').textContent = `Actualizado ${date.format(data.fetchedAt)}`;
  }

  function showState(message) {
    state.hidden = !message;
    state.textContent = message ?? '';
  }

  function stat(list, label, value, note) {
    const group = element('div', 'pass-stat');
    const detail = element('dd', '', value);
    if (note) detail.append(element('span', 'pass-stat-note', note));
    group.append(element('dt', '', label), detail);
    list.append(group);
  }

  function renderPass(data) {
    const pass = data?.pass;
    byId('pass-level').hidden = !pass?.known;
    byId('pass-stats').hidden = !pass;
    byId('pass-badge').hidden = !pass || pass.premium === null;
    rewardsList.replaceChildren();
    if (!pass) {
      byId('pass-heading').textContent = 'Pase de batalla';
      showState(data ? 'No hay ningún pase de batalla activo ahora mismo.' : '');
      return;
    }

    byId('pass-heading').textContent = pass.name.replace(/^Temporada\s+/i, '').replace(/\s*\/\/\s*/, ' · ');
    const badge = byId('pass-badge');
    badge.textContent = pass.premium ? 'Prémium' : 'Gratuito';
    badge.dataset.premium = String(pass.premium);

    const days = Math.max(0, Math.ceil((pass.endsAt - Date.now()) / dayLength));
    const finished = pass.level >= pass.mainLevels;
    byId('pass-level-value').textContent = pass.level;
    byId('pass-level-total').textContent = `de ${pass.mainLevels}${pass.levels > pass.mainLevels ? ` (+${pass.levels - pass.mainLevels} del epílogo)` : ''}`;
    const fill = pass.xpForNext ? Math.min(1, pass.xp / pass.xpForNext) : 1;
    byId('pass-meter-fill').style.setProperty('--fill', fill);
    byId('pass-meter-text').textContent = pass.level >= pass.levels ? 'Has terminado el pase y el epílogo'
      : `${number.format(pass.xp)} / ${number.format(pass.xpForNext)} PE para el nivel ${pass.level + 1}`;

    const stats = byId('pass-stats');
    stats.replaceChildren();
    stat(stats, 'Termina', days === 1 ? 'Mañana' : `En ${days} días`, day.format(pass.endsAt));
    if (pass.known && !finished) {
      stat(stats, `Hasta el nivel ${pass.mainLevels}`, `${number.format(pass.xpToMain)} PE`, days ? `≈ ${number.format(Math.ceil(pass.xpToMain / days))} PE al día` : undefined);
    } else if (pass.known && pass.level < pass.levels) {
      stat(stats, 'Epílogo', `${number.format(pass.xpToEnd)} PE`, `Nivel ${pass.level - pass.mainLevels} de ${pass.levels - pass.mainLevels}`);
    }
    if (pass.premium === false) {
      const enough = data.wallet.vp >= pass.price;
      stat(stats, 'Pase prémium', `${number.format(pass.price)} PV`, enough ? 'Te llega con tu saldo' : `Te faltan ${number.format(pass.price - data.wallet.vp)} PV`);
    }
    const earned = pass.rewards.filter(({ earned }) => earned).length;
    const within = pass.premium === false ? pass.rewards.filter(({ free }) => free).length : pass.rewards.length;
    if (pass.known) stat(stats, 'Recompensas', `${earned} de ${within}`, pass.premium === false ? 'gratuitas conseguidas' : 'conseguidas');

    showState(pass.known ? '' : 'Riot no devolvió tu progreso del pase. Prueba a actualizar.');

    const chapters = Map.groupBy(pass.rewards, ({ chapter }) => chapter);
    let tileIndex = 0;
    rewardsList.replaceChildren(...[...chapters].map(([chapter, rewards]) => {
      const levels = rewards.map(({ level }) => level);
      const first = Math.min(...levels);
      const last = Math.max(...levels);
      const epilogue = rewards.some((reward) => reward.epilogue);
      const done = rewards.filter(({ earned }) => earned).length;
      const group = element('details', 'pass-chapter');
      group.open = !pass.known || last > pass.level;
      if (pass.known && first <= pass.level + 1 && pass.level + 1 <= last) group.dataset.current = 'true';
      const summary = element('summary', 'pass-chapter-head');
      summary.append(
        element('span', 'pass-chapter-name', epilogue ? 'Epílogo' : `Capítulo ${chapter}`),
        element('span', 'pass-chapter-levels', `Niveles ${first}–${last}`),
        element('span', 'pass-chapter-done', pass.known ? `${done}/${rewards.length}` : ''),
      );
      const list = element('ol', 'reward-grid');
      list.setAttribute('role', 'list');
      list.append(...rewards.map((reward) => rewardTile(reward, rewardState(reward, pass), tileIndex++ % 12)));
      group.append(summary, list);
      return group;
    }));
  }

  // Keeps the header balance current for the account in view.
  async function wallet(account) {
    walletButton.hidden = true;
    if (!account) return;
    try { renderWallet(account, await progress(account)); }
    catch { /* The header simply hides the balance without a Riot session. */ }
  }

  async function open({ refresh = false } = {}) {
    const account = currentAccount();
    shown = account?.id;
    if (!account) {
      renderPass(null);
      byId('wallet-list').replaceChildren();
      byId('progress-updated').textContent = '';
      refreshButton.hidden = true;
      showState('Conecta una cuenta para ver tu pase de batalla y tu cartera.');
      return;
    }
    refreshButton.hidden = false;
    if (!cache.has(account.id) || refresh) showState(refresh ? 'Consultando a Riot…' : 'Cargando tu pase…');
    refreshButton.disabled = true;
    try {
      const data = await progress(account, refresh);
      if (shown !== account.id) return;
      renderWallet(account, data);
      renderPass(data);
    } catch (error) {
      if (shown === account.id) showState(error.message);
    } finally {
      refreshButton.disabled = false;
    }
  }

  refreshButton.addEventListener('click', () => void open({ refresh: true }));
  return { open, wallet };
}
