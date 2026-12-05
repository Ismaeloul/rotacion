import { favoriteControl, qualityBadge } from './skin-controls.js';

const batchSize = 24;
const normalize = (text) => text.trim().toLocaleLowerCase('es');

export function createSkinsView({ load, saveFavorite, currentAccount }) {
  const element = (id) => document.getElementById(id);
  const cards = element('skin-cards');
  const state = element('skin-state');
  const retry = element('retry-catalog');
  const search = element('pack-search');
  const more = element('more-packs');
  const packRequests = new Map();
  let summaries;
  let detail;
  let revision = 0;
  let visiblePacks = batchSize;

  function showState(message, canRetry = false) {
    state.hidden = !message;
    state.textContent = message;
    retry.hidden = !canRetry;
  }

  function imageFor(entry) {
    const art = document.createElement('span');
    art.className = 'catalog-art';
    if (entry.image) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove(), { once: true });
      img.src = entry.image;
      art.append(img);
    }
    return art;
  }

  function packCard(pack, showContents) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    const title = document.createElement('h2');
    link.className = 'pack-card';
    link.href = `#skins/${pack.id}`;
    title.textContent = pack.name;
    link.append(imageFor(pack), title);
    if (showContents) {
      const contents = document.createElement('p');
      contents.className = 'pack-caption';
      contents.textContent = pack.preview.join(' · ');
      link.append(contents);
    }
    li.append(link);
    return li;
  }

  function skinCard(skin, account) {
    const li = document.createElement('li');
    const summary = document.createElement('div');
    const name = document.createElement('h2');
    li.className = 'skin-card';
    summary.className = 'skin-summary';
    name.textContent = skin.name;
    summary.append(name, qualityBadge(skin.tier));
    li.append(imageFor(skin), summary);
    const control = favoriteControl(skin, account, async (id, skinId, selected) => {
      await saveFavorite(id, skinId, selected);
      if (detail === 'favoritos' && !selected && currentAccount()?.id === id && li.isConnected) {
        const next = li.nextElementSibling ?? li.previousElementSibling;
        li.remove();
        if (cards.children.length === 0) showState('Todavía no tienes skins favoritas. Abre un pack para elegir una.');
        (next?.querySelector('button') ?? element('all-packs-link')).focus();
      }
    }, showState);
    if (control) li.append(control);
    return li;
  }

  function renderPacks(packs, append = false) {
    const query = normalize(search.value);
    const results = packs.filter((item) => normalize(item.name).includes(query));
    const counts = new Map();
    for (const item of results) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    const start = append ? cards.childElementCount : 0;
    const items = results.slice(start, visiblePacks).map((item) => packCard(item, counts.get(item.name) > 1));
    if (!append) cards.replaceChildren();
    cards.append(...items);
    more.hidden = cards.childElementCount >= results.length;
    showState(results.length ? '' : 'No hay packs que coincidan con la búsqueda.');
    if (append) items[0]?.firstElementChild.focus();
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

  async function open(nextDetail) {
    if (detail !== nextDetail) visiblePacks = batchSize;
    detail = nextDetail;
    const ticket = ++revision;
    const favoritesView = detail === 'favoritos';
    const account = currentAccount();
    const heading = element('skins-heading');
    const description = element('skins-description');
    element('back-to-packs').hidden = !detail || favoritesView;
    element('pack-search-field').hidden = Boolean(detail);
    element('all-packs-link').setAttribute('aria-current', detail ? 'false' : 'page');
    element('favorite-skins-link').setAttribute('aria-current', favoritesView ? 'page' : 'false');
    heading.textContent = favoritesView ? 'Favoritos' : 'Skins / Packs';
    description.textContent = favoritesView && account ? `Skins guardadas para ${account.alias}.` : 'Abre un pack para ver sus skins.';
    more.hidden = true;
    cards.replaceChildren();
    showState('Cargando catálogo…');

    try {
      if (favoritesView) {
        if (!account) return showState('Vincula o selecciona una cuenta para guardar favoritos.');
        const skins = account.favorites.length ? await load(`/api/cuentas/${account.id}/favoritos`) : [];
        if (ticket !== revision) return;
        cards.replaceChildren(...skins.map((skin) => skinCard(skin, account)));
        showState(skins.length ? '' : 'Todavía no tienes skins favoritas. Abre un pack para elegir una.');
      } else if (detail) {
        const pack = await packDetail(detail);
        if (ticket !== revision) return;
        heading.textContent = pack.name;
        description.textContent = 'Marca con la estrella las skins que quieras seguir.';
        cards.replaceChildren(...pack.skins.map((skin) => skinCard(skin, account)));
        showState(account ? '' : 'Vincula o selecciona una cuenta para guardar favoritos.');
      } else {
        summaries ??= load('/api/catalogo?resumen=1').catch((error) => {
          summaries = undefined;
          throw error;
        });
        const packs = await summaries;
        if (ticket === revision) renderPacks(packs);
      }
    } catch (error) {
      if (ticket === revision) showState(error.message, true);
    }
  }

  search.addEventListener('input', async () => {
    visiblePacks = batchSize;
    if (summaries) {
      try {
        const packs = await summaries;
        if (!detail) renderPacks(packs);
      } catch { /* The catalog view already reports the download error. */ }
    }
  });
  more.addEventListener('click', async () => {
    visiblePacks += batchSize;
    const packs = await summaries;
    if (!detail && packs) renderPacks(packs, true);
  });
  retry.addEventListener('click', () => { void open(detail); });
  return { open };
}
