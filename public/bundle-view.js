import { favoriteControl } from './skin-controls.js';
import { iconImage, pointsIcon, skinTile } from './tiers.js';

const number = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const date = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

// The knife leads, on a double-width card, as in the game's bundle screen.
export function knifeFirst(skins) {
  return [...skins.filter((skin) => skin.melee), ...skins.filter((skin) => !skin.melee)];
}

export function itemTile(skin, index, account, saveFavorite, report, options = {}) {
  const card = skinTile(skin, index, { ...options, flag: options.flag ?? (skin.melee ? 'Cuerpo a cuerpo' : undefined) });
  if (skin.melee) card.dataset.melee = 'true';
  const star = favoriteControl({ id: skin.id, name: skin.name ?? 'esta skin' }, account, saveFavorite, report);
  if (star) card.append(star);
  return card;
}

function points(element, value) {
  element.replaceChildren(iconImage(pointsIcon, 'points-icon', 'PV'), number.format(value));
}

export function createBundleView({ load, saveFavorite }) {
  const element = (id) => document.getElementById(id);
  const art = element('bundle-view-art');
  const items = element('bundle-items');
  const state = element('bundle-view-state');
  const note = element('bundle-view-note');
  const packRequests = new Map();
  let revision = 0;

  function showState(message) {
    state.hidden = !message;
    state.textContent = message;
  }

  function pack(id) {
    if (!packRequests.has(id)) {
      packRequests.set(id, load(`/api/catalogo/${encodeURIComponent(id)}`).catch((error) => {
        packRequests.delete(id);
        throw error;
      }));
    }
    return packRequests.get(id);
  }

  function clear(message) {
    revision += 1;
    items.replaceChildren();
    note.textContent = '';
    art.hidden = true;
    element('bundle-view-name').textContent = 'Lote destacado';
    element('bundle-view-summary').textContent = '';
    element('bundle-view-time').textContent = '';
    element('bundle-view-price').textContent = '—';
    element('bundle-view-separate-row').hidden = true;
    showState(message);
  }

  // Returns the countdown element so the page clock can keep it current.
  async function open(bundle, account, ownedSkins = async () => null) {
    const ticket = ++revision;
    items.replaceChildren();
    note.textContent = '';
    showState('');
    const time = element('bundle-view-time');
    element('bundle-view-name').textContent = bundle?.name ?? 'Lote destacado';
    element('bundle-view-summary').textContent = '';
    element('bundle-view-separate-row').hidden = true;
    if (!bundle) {
      clear('Este lote ya no está en tu tienda.');
      return null;
    }

    art.hidden = !bundle.image;
    if (bundle.image) art.src = bundle.image;
    if (bundle.price === null) element('bundle-view-price').textContent = 'Precio no disponible';
    else points(element('bundle-view-price'), bundle.price);
    time.title = bundle.expiresAt === null ? '' : date.format(bundle.expiresAt);
    if (bundle.expiresAt === null) time.textContent = 'Sin fecha de fin';

    let skins = bundle.items;
    let priced = true;
    if (!skins?.length) {
      priced = false;
      showState('Cargando el contenido del lote…');
      try {
        skins = (await pack(bundle.id)).skins;
      } catch {
        if (ticket === revision) showState('No se pudo saber qué skins trae este lote.');
        return bundle.expiresAt === null ? null : time;
      }
      if (ticket !== revision) return null;
      showState('');
      note.textContent = 'Riot no detalló este lote: estas son las skins de su colección en el catálogo.';
    }

    const owned = await ownedSkins();
    if (ticket !== revision) return null;
    const ordered = knifeFirst(skins);
    const melee = ordered.filter((skin) => skin.melee).length;
    const parts = [`${ordered.length} ${ordered.length === 1 ? 'skin' : 'skins'}`];
    if (melee) parts.push(melee === 1 ? 'arma cuerpo a cuerpo incluida' : `${melee} armas cuerpo a cuerpo`);
    if (bundle.extras) parts.push(`${bundle.extras} ${bundle.extras === 1 ? 'objeto más' : 'objetos más'}`);
    const have = owned ? ordered.filter((skin) => owned.has(skin.id)).length : 0;
    if (have) parts.push(have === ordered.length ? 'ya las tienes todas' : `ya tienes ${have}`);
    element('bundle-view-summary').textContent = parts.join(' · ');

    if (priced) {
      if (bundle.bundleOnly) note.textContent = 'Riot solo vende estas skins con el lote completo.';
      else if (bundle.extras) note.textContent = 'El lote también trae llaveros, tarjetas, sprays o títulos que no se venden por separado.';
      const prices = ordered.map((skin) => skin.price);
      if (!bundle.bundleOnly && prices.every((price) => price > 0)) {
        const total = prices.reduce((sum, price) => sum + price, 0);
        element('bundle-view-separate-row').hidden = false;
        points(element('bundle-view-separate'), total);
        if (bundle.price !== null && total > bundle.price) {
          const saving = document.createElement('span');
          saving.className = 'bundle-saving';
          saving.textContent = `Ahorras ${number.format(total - bundle.price)}`;
          element('bundle-view-separate').append(saving);
        }
      }
    }

    items.replaceChildren(...ordered.map((skin, index) => {
      const mine = owned?.has(skin.id);
      const card = itemTile(skin, index, account, saveFavorite, showState, {
        ...(priced ? (bundle.bundleOnly ? { priceNote: 'Solo en el lote' } : { price: skin.price }) : {}),
        ...(mine ? { flag: 'Ya la tienes' } : {}),
      });
      if (mine) card.dataset.owned = 'true';
      return card;
    }));
    return bundle.expiresAt === null ? null : time;
  }

  return { open, clear };
}
