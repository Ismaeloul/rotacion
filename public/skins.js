import { itemTile, knifeFirst } from './bundle-view.js';
import { iconImage, skinTile, tierIcon, tierNames, tiers } from './tiers.js';

const batchSize = 24;
const normalize = (text) => text.trim().toLocaleLowerCase('es');
const staleAfter = 6 * 60 * 60 * 1000;
const number = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const tierOf = (rank) => (rank >= 0 ? { rank, name: `Edición ${normalize(tierNames[rank])}` } : null);

// Usual store price, or why it cannot be bought; older cached packs show the edition.
function storeLine(skin) {
  if (skin.price === undefined) return {};
  return skin.price === null ? { priceNote: 'No se vende' } : { price: skin.price };
}

export function createSkinsView({ load, send, saveFavorite, currentAccount, currentRotation }) {
  const element = (id) => document.getElementById(id);
  const cards = element('skin-cards');
  const state = element('skin-state');
  const retry = element('retry-catalog');
  const search = element('pack-search');
  const more = element('more-packs');
  const tools = element('catalog-tools');
  const description = element('skins-description');
  const banner = element('pack-banner');
  const filter = element('edition-filter');
  const packRequests = new Map();
  const inventories = new Map();
  const inventoryBar = element('inventory-bar');
  const inventoryRefresh = element('inventory-refresh');
  let summaries;
  let favorites = [];
  let owned = null;
  let detail;
  let revision = 0;
  let visiblePacks = batchSize;
  let edition = null;
  let listKind = 'packs';

  function showState(message, canRetry = false) {
    state.hidden = !message;
    state.textContent = message;
    retry.hidden = !canRetry;
  }

  // Edition chips: one choice at a time, pressing it again shows every edition.
  const chips = [null, ...tiers.keys()].map((rank) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'edition-chip';
    if (rank === null) chip.textContent = 'Todas';
    else {
      chip.style.setProperty('--tier', tiers[rank].color);
      chip.append(iconImage(tierIcon({ rank }), 'edition-chip-icon'), tierNames[rank]);
    }
    chip.addEventListener('click', () => {
      edition = rank === edition ? null : rank;
      updateChips();
      visiblePacks = batchSize;
      renderList();
    });
    return { rank, chip };
  });
  filter.append(...chips.map(({ chip }) => chip));
  function updateChips() {
    for (const { rank, chip } of chips) chip.setAttribute('aria-pressed', String(rank === edition));
  }
  updateChips();

  // Where a skin can be bought today, from the shop the page already loaded.
  function availability() {
    const rotation = currentRotation();
    const live = (deadline) => deadline > Date.now();
    const daily = new Set(rotation && live(rotation.expiresAt) ? rotation.offers.map((offer) => offer.skinId) : []);
    const night = new Set(rotation?.nightMarket && live(rotation.nightMarket.expiresAt)
      ? rotation.nightMarket.offers.map((offer) => offer.skinId) : []);
    const bundles = new Set((rotation?.bundles ?? []).filter((bundle) => bundle.expiresAt === null || live(bundle.expiresAt))
      .map((bundle) => bundle.id));
    return {
      bundles,
      flag: (id) => (daily.has(id) ? 'Hoy en tu tienda' : night.has(id) ? 'Mercado nocturno' : undefined),
    };
  }

  // The account's own skins: the saved copy, refreshed from Riot when it is
  // older than a few hours. A failure is kept so other views don't retry it.
  function inventory(account, { refresh = false } = {}) {
    const cached = inventories.get(account.id);
    if (cached && !refresh) return cached;
    const request = (async () => {
      const saved = refresh ? null : await load(`/api/cuentas/${account.id}/inventario`);
      if (saved && Date.now() - saved.fetchedAt < staleAfter) return saved;
      try {
        return await send(`/api/cuentas/${account.id}/inventario`, 'POST', {});
      } catch (error) {
        if (saved) return { ...saved, error: error.message };
        throw error;
      }
    })();
    inventories.set(account.id, request);
    return request;
  }

  async function ownedSkins(account) {
    if (!account) return null;
    try { return new Set((await inventory(account)).skins.map((skin) => skin.id)); }
    catch { return null; }
  }

  function ownedLabel(have, total) {
    if (!have) return '';
    return have >= total ? 'Pack completo' : `Tienes ${have} de ${total}`;
  }

  function packCard(pack, index, showContents) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    li.className = 'pack-item';
    li.style.setProperty('--i', index % batchSize);
    link.className = 'pack-tile';
    link.href = `#skins/${pack.id}`;
    const entry = tiers[pack.edition];
    if (entry) {
      link.style.setProperty('--tier', entry.color);
      link.dataset.tier = pack.edition;
    }
    const art = document.createElement('span');
    art.className = 'pack-tile-art';
    if (pack.image) {
      const img = iconImage(pack.image, '', '');
      img.loading = 'lazy';
      art.append(img);
    }
    const copy = document.createElement('span');
    copy.className = 'pack-tile-copy';
    const title = document.createElement('h2');
    title.textContent = pack.name;
    const meta = document.createElement('span');
    meta.className = 'pack-tile-meta';
    meta.textContent = `${pack.count} ${pack.count === 1 ? 'skin' : 'skins'}`;
    if (showContents) meta.textContent += ` · ${pack.preview.join(', ')}`;
    copy.append(title, meta);
    const marks = document.createElement('span');
    marks.className = 'pack-tile-tiers';
    const main = tierIcon(tierOf(pack.edition));
    if (main) marks.append(iconImage(main, 'pack-tile-tier', tierNames[pack.edition]));
    for (const rank of pack.editions ?? []) {
      const icon = rank !== pack.edition ? tierIcon(tierOf(rank)) : null;
      if (icon) marks.append(iconImage(icon, 'pack-tile-tier is-extra', `También ${normalize(tierNames[rank])}`));
    }
    link.append(art, marks, copy);
    const have = owned ? pack.skinIds.filter((id) => owned.has(id)).length : 0;
    if (have) {
      const badge = document.createElement('span');
      badge.className = 'pack-tile-owned';
      badge.dataset.complete = String(have >= pack.count);
      badge.textContent = ownedLabel(have, pack.count);
      link.append(badge);
    }
    li.append(link);
    return li;
  }

  function renderPacks(packs, append = false) {
    const query = normalize(search.value);
    const results = packs.filter((item) => normalize(item.name).includes(query) && (edition === null || item.edition === edition));
    const counts = new Map();
    for (const item of results) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    const start = append ? cards.childElementCount : 0;
    const items = results.slice(start, visiblePacks).map((item, index) => packCard(item, start + index, counts.get(item.name) > 1));
    if (!append) cards.replaceChildren();
    cards.append(...items);
    more.hidden = cards.childElementCount >= results.length;
    description.textContent = edition === null
      ? `${results.length} packs. La edición de cada pack es la de sus armas; el cuerpo a cuerpo puede ser de otra, y se ve en su icono pequeño.`
      : `${results.length} packs de ${normalize(tierNames[edition])}. Cuenta la edición de sus armas: el cuerpo a cuerpo puede ser de otra.`;
    showState(results.length ? '' : 'No hay packs con esa búsqueda y esa edición.');
    if (append) items[0]?.firstElementChild.focus();
  }

  function renderFavorites(account) {
    const query = normalize(search.value);
    const { flag } = availability();
    const shown = favorites
      .filter((skin) => normalize(skin.name).includes(query) && (edition === null || (skin.tier?.rank ?? -1) === edition))
      .map((skin) => ({ skin, flag: flag(skin.id) }))
      .sort((left, right) => Number(Boolean(right.flag)) - Number(Boolean(left.flag)));
    cards.replaceChildren(...shown.map(({ skin, flag: label }, index) => {
      const card = itemTile(skin, index, account, async (id, skinId, selected) => {
        await saveFavorite(id, skinId, selected);
        if (selected || detail !== 'favoritos' || currentAccount()?.id !== id) return;
        favorites = favorites.filter((entry) => entry.id !== skinId);
        if (card.isConnected) {
          const next = card.nextElementSibling ?? card.previousElementSibling;
          card.remove();
          (next?.querySelector('button') ?? element('favorite-skins-link')).focus();
        }
        updateCount();
        if (!cards.children.length) renderFavorites(account);
      }, showState, { ...storeLine(skin), flag: label });
      if (label) card.dataset.available = label === 'Mercado nocturno' ? 'night' : 'shop';
      return card;
    }));
    description.textContent = favorites.length
      ? `Rotación te avisa por correo cuando alguna aparece en la tienda de ${account.alias}.` : '';
    showState(shown.length ? '' : favorites.length ? 'Ninguna favorita con esa búsqueda y esa edición.'
      : 'Todavía no tienes skins favoritas. Abre un pack y marca la estrella de las que quieras.');
  }

  function renderOwned(data) {
    const query = normalize(search.value);
    const shown = data.skins.filter((skin) => normalize(skin.name).includes(query)
      && (edition === null || (skin.tier?.rank ?? -1) === edition));
    cards.replaceChildren(...shown.map((skin, index) => skinTile(skin, index,
      skin.price === null ? { priceNote: 'No se vende' } : { price: skin.price })));
    const value = data.skins.reduce((sum, skin) => sum + (skin.price ?? 0), 0);
    element('inventory-summary').textContent = `${data.skins.length} skins · ${number.format(value)} PV a precio de tienda`
      + ` · Actualizado ${date.format(data.fetchedAt)}`;
    inventoryBar.hidden = false;
    description.textContent = data.error ?? 'Precio habitual de su edición en la tienda: Riot ya no publica el de cada skin. «No se vende»: pase de batalla, contratos, eventos y esports.';
    showState(shown.length ? '' : data.skins.length ? 'Ninguna skin con esa búsqueda y esa edición.' : 'Riot no devuelve skins en esta cuenta.');
  }

  function renderList() {
    if (detail === 'tuyas') {
      const account = currentAccount();
      if (account) inventory(account).then((data) => { if (detail === 'tuyas') renderOwned(data); }).catch(() => {});
    } else if (detail === 'favoritos') {
      const account = currentAccount();
      if (account) renderFavorites(account);
    } else if (!detail && summaries) {
      summaries.then((packs) => { if (!detail) renderPacks(packs); }).catch(() => {});
    }
  }

  function updateCount() {
    const count = currentAccount()?.favorites.length;
    element('favorite-count').textContent = count ? String(count) : '';
  }

  function packDetail(id) {
    if (!packRequests.has(id)) {
      const request = load(`/api/catalogo/${encodeURIComponent(id)}`).catch((error) => {
        packRequests.delete(id);
        throw error;
      });
      packRequests.set(id, request);
    }
    return packRequests.get(id);
  }

  function showBanner(pack) {
    const art = element('pack-banner-art');
    art.hidden = !pack.image;
    if (pack.image) art.src = pack.image;
    const entry = tiers[pack.edition];
    if (entry) banner.style.setProperty('--tier', entry.color);
    else banner.style.removeProperty('--tier');
    const label = element('pack-banner-edition');
    label.replaceChildren();
    const icon = tierIcon(tierOf(pack.edition));
    if (icon) label.append(iconImage(icon, 'pack-banner-icon', ''));
    label.append(pack.edition >= 0 ? `Edición ${normalize(tierNames[pack.edition])}` : 'Colección');
    element('pack-banner-name').textContent = pack.name;
    const summary = element('pack-banner-summary');
    const melee = pack.skins.filter((skin) => skin.melee);
    const parts = [`${pack.skins.length} ${pack.skins.length === 1 ? 'skin' : 'skins'}`];
    for (const skin of melee) {
      if ((skin.tier?.rank ?? -1) !== pack.edition && skin.tier) parts.push(`${skin.name}: ${normalize(skin.tier.name)}`);
    }
    const have = owned ? pack.skins.filter((skin) => owned.has(skin.id)).length : 0;
    if (have) parts.push(ownedLabel(have, pack.skins.length));
    summary.replaceChildren(parts.join(' · '));
    if (availability().bundles.has(pack.id)) {
      const link = document.createElement('a');
      link.className = 'pack-banner-live';
      link.href = `#lote/${pack.id}`;
      link.textContent = 'Está en tu tienda: ver el lote';
      summary.append(link);
    }
    banner.hidden = false;
  }

  async function open(nextDetail) {
    if (detail !== nextDetail) {
      visiblePacks = batchSize;
      search.value = '';
    }
    detail = nextDetail;
    const ticket = ++revision;
    owned = null;
    const favoritesView = detail === 'favoritos';
    const ownedView = detail === 'tuyas';
    const packView = Boolean(detail) && !favoritesView && !ownedView;
    const kind = favoritesView ? 'favorites' : ownedView ? 'owned' : 'packs';
    // Each list starts unfiltered; a pack page keeps the list's filter.
    if (!packView && listKind !== kind) {
      listKind = kind;
      edition = null;
      updateChips();
    }
    const account = currentAccount();
    element('all-packs-link').setAttribute('aria-current', String(kind === 'packs' ? 'page' : false));
    element('favorite-skins-link').setAttribute('aria-current', String(favoritesView ? 'page' : false));
    element('owned-skins-link').setAttribute('aria-current', String(ownedView ? 'page' : false));
    search.placeholder = favoritesView ? 'Buscar favorita…' : ownedView ? 'Buscar skin…' : 'Buscar pack…';
    tools.hidden = packView;
    banner.hidden = true;
    inventoryBar.hidden = true;
    cards.className = packView || favoritesView || ownedView ? 'catalog-grid offers skin-grid' : 'catalog-grid pack-grid';
    description.textContent = '';
    updateCount();
    more.hidden = true;
    cards.replaceChildren();
    showState('Cargando catálogo…');

    try {
      if (ownedView) {
        if (!account) return showState('Vincula o selecciona una cuenta para ver sus skins.');
        showState('Leyendo tus skins en Riot…');
        const data = await inventory(account);
        if (ticket === revision) renderOwned(data);
      } else if (favoritesView) {
        if (!account) return showState('Vincula o selecciona una cuenta para guardar favoritas.');
        favorites = account.favorites.length ? await load(`/api/cuentas/${account.id}/favoritos`) : [];
        if (ticket === revision) renderFavorites(account);
      } else if (packView) {
        const [pack, mine] = await Promise.all([packDetail(detail), ownedSkins(account)]);
        if (ticket !== revision) return;
        owned = mine;
        showBanner(pack);
        const { flag } = availability();
        cards.replaceChildren(...knifeFirst(pack.skins).map((skin, index) => {
          const have = owned?.has(skin.id);
          const card = itemTile(skin, index, account, saveFavorite, showState, { ...storeLine(skin), flag: have ? 'Ya la tienes' : flag(skin.id) });
          if (have) card.dataset.owned = 'true';
          return card;
        }));
        description.textContent = account ? 'Marca con la estrella las skins de las que quieras recibir aviso.' : '';
        showState(account ? '' : 'Vincula o selecciona una cuenta para guardar favoritas.');
      } else {
        summaries ??= load('/api/catalogo?resumen=1').catch((error) => {
          summaries = undefined;
          throw error;
        });
        const packs = await summaries;
        if (ticket !== revision) return;
        renderPacks(packs);
        // Ownership badges arrive after the list, which never waits on Riot.
        const mine = await ownedSkins(account);
        if (ticket !== revision || !mine) return;
        owned = mine;
        renderPacks(packs);
      }
    } catch (error) {
      if (ticket === revision) showState(error.message, true);
    }
  }

  search.addEventListener('input', () => {
    visiblePacks = batchSize;
    renderList();
  });
  more.addEventListener('click', async () => {
    visiblePacks += batchSize;
    const packs = await summaries;
    if (!detail && packs) renderPacks(packs, true);
  });
  retry.addEventListener('click', () => {
    const account = currentAccount();
    if (detail === 'tuyas' && account) inventories.delete(account.id);
    void open(detail);
  });
  inventoryRefresh.addEventListener('click', async () => {
    const account = currentAccount();
    if (!account) return;
    inventoryRefresh.disabled = true;
    try {
      const data = await inventory(account, { refresh: true });
      if (detail === 'tuyas') renderOwned(data);
    } catch (error) {
      inventories.delete(account.id);
      if (detail === 'tuyas') showState(error.message, true);
    } finally {
      inventoryRefresh.disabled = false;
    }
  });
  return { open, ownedSkins };
}
