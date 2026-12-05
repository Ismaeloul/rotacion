const valorantPoints = '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const catalogUrl = 'https://valorant-api.com/v1/weapons/skins?language=es-ES';
const bundleCatalogUrl = 'https://valorant-api.com/v1/bundles?language=es-ES';
const themeCatalogUrl = 'https://valorant-api.com/v1/themes?language=es-ES';
// VALORANT Content Tiers use stable IDs across locales.
const tiers = new Map([
  ['12683d76-48d7-84a3-4e09-6985794f0445', { rank: 0, name: 'Edición selecta' }],
  ['0cebb8be-46d7-c12a-d306-e9907bfc5a25', { rank: 1, name: 'Edición de lujo' }],
  ['60bca009-4182-7998-dee7-b8a2558dc369', { rank: 2, name: 'Edición prémium' }],
  ['e046854e-406c-37f4-6607-19a9ba8426fc', { rank: 3, name: 'Edición exclusiva' }],
  ['411e4a55-4e59-7757-41f0-86a53f101bb5', { rank: 4, name: 'Edición ultra' }],
]);
const premium = tiers.get('60bca009-4182-7998-dee7-b8a2558dc369');
const exclusive = tiers.get('e046854e-406c-37f4-6607-19a9ba8426fc');
const demoSkins = [
  ['30388628-42f0-606c-82c0-73ad43de997f', 'Vandal Reaver', 1775, premium],
  ['36791b03-452d-8dad-0091-898cc28d2196', 'Phantom Oni', 1775, premium],
  ['b73f455a-4d77-44e7-fd90-1db9db82a8f6', 'Sheriff Neo Frontier', 2175, exclusive],
  ['bbf8ffb9-49c0-75c0-cc7d-8f8f03a4bd36', 'Operator Ion', 1775, premium],
];

export class ShopError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function isUuid(id) {
  return typeof id === 'string' && uuid.test(id);
}

function safeImage(value) {
  return typeof value === 'string' && /^https:\/\/media\.valorant-api\.com\/[a-z\d/.-]+\.png$/i.test(value)
    ? value : null;
}

export function indexCatalog(skins) {
  const index = new Map();
  for (const skin of skins) {
    if (!isUuid(skin.uuid) || typeof skin.displayName !== 'string') continue;
    const entry = {
      id: skin.uuid.toLowerCase(),
      theme: typeof skin.themeUuid === 'string' ? skin.themeUuid.toLowerCase() : null,
      name: skin.displayName,
      image: safeImage(skin.levels?.[0]?.displayIcon) ?? safeImage(skin.displayIcon) ?? safeImage(skin.chromas?.[0]?.fullRender),
      tier: isUuid(skin.contentTierUuid) ? tiers.get(skin.contentTierUuid.toLowerCase()) ?? null : null,
    };
    index.set(skin.uuid.toLowerCase(), entry);
    for (const level of skin.levels ?? []) {
      if (isUuid(level.uuid)) index.set(level.uuid.toLowerCase(), entry);
    }
  }
  return index;
}

function indexBundleCatalog(bundles) {
  const index = new Map();
  for (const bundle of bundles) {
    if (!isUuid(bundle.uuid) || typeof bundle.displayName !== 'string') continue;
    index.set(bundle.uuid.toLowerCase(), {
      name: bundle.displayName,
      image: safeImage(bundle.displayIcon) ?? safeImage(bundle.displayIcon2),
      thumbnailSource: safeImage(bundle.displayIcon2) ?? safeImage(bundle.displayIcon),
      themeKey: bundle.assetPath?.match(/\/StorefrontItem_(.+?)_?ThemeBundle_DataAsset$/i)?.[1]?.toLowerCase(),
    });
  }
  return index;
}

function indexThemes(themes) {
  const index = new Map();
  for (const theme of themes) {
    const key = theme.assetPath?.match(/\/Theme_(.+)_PrimaryAsset$/i)?.[1]?.toLowerCase();
    if (key && isUuid(theme.uuid)) index.set(key, theme.uuid.toLowerCase());
  }
  return index;
}

function catalogReader(url, indexEntries) {
  let cache;
  let pending;

  return async () => {
    if (cache?.expiresAt > Date.now()) return cache.index;
    pending ??= (async () => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'error' });
        if (!response.ok) throw new Error('Catálogo no disponible');
        const { data } = await response.json();
        const index = indexEntries(data);
        cache = { index, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
        return index;
      } catch {
        return cache?.index ?? new Map();
      } finally {
        pending = undefined;
      }
    })();
    return pending;
  };
}

export const getCatalog = catalogReader(catalogUrl, indexCatalog);
export const getBundleCatalog = catalogReader(bundleCatalogUrl, indexBundleCatalog);
const getThemeCatalog = catalogReader(themeCatalogUrl, indexThemes);

function skinDetails({ id, name, image, tier }) {
  return { id, name, image, tier };
}

export function groupSkinPacks(skins, bundles, themes) {
  const byTheme = new Map();
  for (const [key, skin] of skins) {
    if (key !== skin.id || !skin.theme) continue;
    const list = byTheme.get(skin.theme) ?? [];
    list.push(skinDetails(skin));
    byTheme.set(skin.theme, list);
  }
  return [...bundles].flatMap(([id, bundle]) => {
    const items = byTheme.get(themes.get(bundle.themeKey));
    return items ? [{ id, name: bundle.name, image: bundle.image, skins: items }] : [];
  }).sort((left, right) => left.name.localeCompare(right.name, 'es'));
}

let packCache;
let pendingPacks;

export async function getPackCatalog() {
  if (packCache?.expiresAt > Date.now()) return packCache;
  pendingPacks ??= (async () => {
    const [skins, bundles, themes] = await Promise.all([getCatalog(), getBundleCatalog(), getThemeCatalog()]);
    if (!skins.size || !bundles.size || !themes.size) throw new ShopError(502, 'No se pudo cargar el catálogo de skins.');
    const packs = groupSkinPacks(skins, bundles, themes);
    packCache = {
      packs,
      byId: new Map(packs.map((pack) => [pack.id, pack])),
      summaries: packs.map(({ id, name, image, skins }) => ({
        id, name, image: image ? `/arte/packs/${id}.webp` : null, preview: skins.slice(0, 2).map((skin) => skin.name),
      })),
      expiresAt: Date.now() + 10 * 60 * 1000,
    };
    return packCache;
  })().finally(() => { pendingPacks = undefined; });
  return pendingPacks;
}

export async function getFavoriteSkins(ids = []) {
  if (!ids.length) return [];
  const catalog = await getCatalog();
  if (!catalog.size) throw new ShopError(502, 'No se pudo cargar el catálogo de skins.');
  return ids.map((id) => catalog.get(id)).filter(Boolean).map(skinDetails);
}

export async function decorateSavedRotation(rotation) {
  if (!rotation?.offers.some((offer) => !offer.skinId)) return rotation;
  const catalog = await getCatalog();
  return {
    ...rotation,
    offers: rotation.offers.map((offer) => {
      const details = catalog.get((offer.skinId ?? offer.id).toLowerCase());
      return { ...offer, skinId: details?.id ?? offer.skinId ?? null, tier: details?.tier ?? offer.tier ?? null };
    }),
  };
}

function bundlePrice(bundle) {
  const total = bundle.TotalDiscountedCost?.[valorantPoints];
  if (Number.isSafeInteger(total) && total >= 0) return total;

  const items = bundle.Items;
  if (!Array.isArray(items) || items.length === 0) return null;
  let sum = 0;
  for (const item of items) {
    const price = item?.DiscountedPrice;
    const currency = item?.CurrencyID ?? bundle.CurrencyID;
    if (currency !== valorantPoints || !Number.isSafeInteger(price) || price < 0) return null;
    sum += price;
  }
  return Number.isSafeInteger(sum) ? sum : null;
}

function toFeaturedBundles(featured, fetchedAt, catalog) {
  if (!featured || (!Array.isArray(featured.Bundles) && !featured.Bundle)) return null;

  const primary = featured.Bundle;
  const primaryId = isUuid(primary?.DataAssetID) ? primary.DataAssetID.toLowerCase() : null;
  const offers = Array.isArray(featured.Bundles) ? [...featured.Bundles, primary] : [primary];
  const bundles = new Map();
  for (const offer of offers) {
    if (!isUuid(offer?.DataAssetID)) continue;
    const id = offer.DataAssetID.toLowerCase();
    if (id === '00000000-0000-0000-0000-000000000000' || bundles.has(id)) continue;

    const details = catalog.get(id);
    const seconds = offer.DurationRemainingInSeconds ?? (id === primaryId ? featured.BundleRemainingDurationInSeconds : null);
    const deadline = fetchedAt + seconds * 1000;
    bundles.set(id, {
      id,
      name: details?.name ?? null,
      image: details?.image ?? null,
      price: bundlePrice(offer),
      expiresAt: Number.isSafeInteger(seconds) && seconds >= 0 && Number.isSafeInteger(deadline) ? deadline : null,
    });
  }
  return [...bundles.values()];
}

export function toRotation(storefront, region, fetchedAt, catalog, bundleCatalog = new Map()) {
  const panel = storefront?.SkinsPanelLayout;
  const remaining = panel?.SingleItemOffersRemainingDurationInSeconds;
  const entries = panel?.SingleItemStoreOffers;
  if (!Array.isArray(entries) || !Number.isSafeInteger(remaining) || remaining < 0 || remaining > 48 * 3600) {
    throw new ShopError(502, 'Riot devolvió un formato de tienda que el visor todavía no reconoce.');
  }

  const offers = entries.map((entry) => {
    const rewardId = entry?.Rewards?.[0]?.ItemID;
    const fallbackId = entry?.OfferID;
    const id = isUuid(rewardId) ? rewardId : fallbackId;
    if (!isUuid(id)) throw new ShopError(502, 'Riot devolvió una oferta sin identificador de skin.');

    const details = catalog.get(id.toLowerCase()) ?? (isUuid(fallbackId) ? catalog.get(fallbackId.toLowerCase()) : undefined);
    const price = entry.Cost?.[valorantPoints];
    return {
      id,
      skinId: details?.id ?? null,
      name: details?.name ?? null,
      image: details?.image ?? null,
      tier: details?.tier ?? null,
      price: Number.isSafeInteger(price) && price >= 0 ? price : null,
    };
  });

  return {
    source: 'riot', region, fetchedAt, expiresAt: fetchedAt + remaining * 1000, offers,
    bundles: toFeaturedBundles(storefront.FeaturedBundle, fetchedAt, bundleCatalog),
  };
}

export function demoRotation(now = Date.now()) {
  return {
    source: 'demo',
    fetchedAt: now,
    expiresAt: now + (7 * 3600 + 42 * 60) * 1000,
    offers: demoSkins.map(([id, name, price, tier]) => ({
      id, skinId: id, name, price, tier, image: `https://media.valorant-api.com/weaponskins/${id}/displayicon.png`,
    })),
    bundles: [{
      id: 'f7dcf7e1-485e-0524-ec82-0d97b2c8b40b',
      name: 'Reaver',
      image: 'https://media.valorant-api.com/bundles/f7dcf7e1-485e-0524-ec82-0d97b2c8b40b/displayicon.png',
      price: 7100,
      expiresAt: now + (12 * 24 + 6) * 3600 * 1000,
    }],
  };
}
