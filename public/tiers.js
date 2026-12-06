// Skin editions by rank (the server sends { rank, name }). Icons come from the
// public Valorant-API media host, which the page already loads skins from.
const media = 'https://media.valorant-api.com';

export const tiers = [
  { id: '12683d76-48d7-84a3-4e09-6985794f0445', color: '#5a9fe2' },
  { id: '0cebb8be-46d7-c12a-d306-e9907bfc5a25', color: '#1fb39f' },
  { id: '60bca009-4182-7998-dee7-b8a2558dc369', color: '#d1548d' },
  { id: 'e046854e-406c-37f4-6607-19a9ba8426fc', color: '#f5955b' },
  { id: '411e4a55-4e59-7757-41f0-86a53f101bb5', color: '#fad663' },
];

export const pointsIcon = `${media}/currencies/85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741/displayicon.png`;

export function tierIcon(tier) {
  const entry = tiers[tier?.rank];
  return entry ? `${media}/contenttiers/${entry.id}/displayicon.png` : null;
}

export function iconImage(src, className, alt = '') {
  const img = document.createElement('img');
  img.className = className;
  img.src = src;
  img.alt = alt;
  img.decoding = 'async';
  img.addEventListener('error', () => img.remove(), { once: true });
  return img;
}

// The invisible button that covers a skin card and opens the sheet.
export function viewControl(skin) {
  if (!skin?.id) return null;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'offer-open';
  button.dataset.viewSkin = skin.id;
  button.setAttribute('aria-label', `Ver niveles, variantes y vídeos de ${skin.name ?? 'esta skin'}`);
  return button;
}

export const tierNames = ['Selecta', 'De lujo', 'Prémium', 'Exclusiva', 'Ultra'];
const number = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });

// Colors a card after the skin's edition, with its emblem as a watermark.
export function paintTier(card, tier, index) {
  card.style.setProperty('--i', index);
  const entry = tiers[tier?.rank];
  if (!entry) return;
  card.dataset.tier = tier.rank;
  card.style.setProperty('--tier', entry.color);
  card.style.setProperty('--tier-icon', `url("${tierIcon(tier)}")`);
}

export function setArt(card, image) {
  const img = card.querySelector('.offer-art img');
  if (image) {
    img.src = image;
    img.addEventListener('error', () => img.remove(), { once: true });
  } else {
    img.remove();
  }
}

export function priceLine(element, value, tier) {
  if (value === null) element.append('Precio no disponible');
  else element.append(iconImage(pointsIcon, 'points-icon', 'PV'), number.format(value));
  const icon = tierIcon(tier);
  if (icon) element.append(iconImage(icon, 'tier-icon', tier.name));
}

// The shop's edition-colored card for any skin. Without a price it shows the
// edition instead; `flag` is a short label in the top corner.
export function skinTile(skin, index, { price, priceNote, flag } = {}) {
  const card = document.getElementById('offer-template').content.firstElementChild.cloneNode(true);
  paintTier(card, skin.tier, index);
  card.querySelector('.offer-name').textContent = skin.name ?? 'Skin sin ficha';
  const open = viewControl(skin);
  if (open) card.append(open);
  const top = card.querySelector('.offer-price');
  if (priceNote) {
    top.classList.add('offer-price-note');
    top.append(priceNote);
    const icon = tierIcon(skin.tier);
    if (icon) top.append(iconImage(icon, 'tier-icon', skin.tier.name));
  } else if (price !== undefined) {
    priceLine(top, price, skin.tier);
  } else {
    top.classList.add('offer-edition');
    top.append(skin.tier ? tierNames[skin.tier.rank] ?? skin.tier.name : 'Sin edición');
    const icon = tierIcon(skin.tier);
    if (icon) top.append(iconImage(icon, 'tier-icon', ''));
  }
  if (flag) {
    const label = document.createElement('p');
    label.className = 'offer-flag';
    label.textContent = flag;
    card.append(label);
  }
  setArt(card, skin.image);
  return card;
}
