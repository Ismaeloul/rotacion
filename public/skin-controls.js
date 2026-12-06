import { iconImage, tierIcon } from './tiers.js';

export function qualityBadge(tier) {
  const badge = document.createElement('span');
  badge.className = 'skin-tier';
  if (tier) badge.dataset.tier = tier.rank;
  const icon = tierIcon(tier);
  if (icon) badge.append(iconImage(icon, 'skin-tier-icon'));
  badge.append(tier?.name ?? 'Calidad no disponible');
  return badge;
}

export function updateFavoriteControl(button, selected) {
  button.textContent = selected ? '★' : '☆';
  button.setAttribute('aria-pressed', String(selected));
  button.title = selected ? 'Quitar de favoritas' : 'Guardar en favoritas';
}

export function favoriteControl(skin, account, save, report) {
  if (!skin.id) return null;
  if (!account) {
    const link = document.createElement('a');
    link.className = 'favorite-button';
    link.href = '#cuentas';
    link.textContent = '☆';
    link.setAttribute('aria-label', `Vincular una cuenta para guardar ${skin.name}`);
    link.title = 'Vincula una cuenta para guardar favoritas';
    return link;
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'favorite-button';
  button.dataset.favoriteAccount = account.id;
  button.dataset.favoriteSkin = skin.id;
  button.setAttribute('aria-label', `Favorita: ${skin.name}`);
  updateFavoriteControl(button, account.favorites.includes(skin.id));
  button.addEventListener('click', async () => {
    const selected = button.getAttribute('aria-pressed') !== 'true';
    button.disabled = true;
    try {
      await save(account.id, skin.id, selected);
      updateFavoriteControl(button, selected);
    } catch (error) {
      if (button.isConnected) report(error.message);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}
