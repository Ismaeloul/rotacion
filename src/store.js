const valorantPoints = '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const catalogUrl = 'https://valorant-api.com/v1/weapons/skins?language=es-ES';
const bundleCatalogUrl = 'https://valorant-api.com/v1/bundles?language=es-ES';
const themeCatalogUrl = 'https://valorant-api.com/v1/themes?language=es-ES';
const contractCatalogUrl = 'https://valorant-api.com/v1/contracts';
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

export function safeImage(value) {
  return typeof value === 'string' && /^https:\/\/media\.valorant-api\.com\/[a-z\d/.-]+\.png$/i.test(value)
    ? value : null;
}

function safeVideo(value) {
  return typeof value === 'string' && /^https:\/\/valorant\.dyn\.riotcdn\.net\/[\w/.-]+\.mp4$/i.test(value) ? value : null;
}

const levelItems = {
  VFX: 'Efectos visuales', Animation: 'Animación', SoundEffects: 'Sonido', Finisher: 'Remate', KillCounter: 'Contador de bajas',
  KillBanner: 'Estandarte de bajas', KillEffect: 'Efecto de baja', InspectAndKill: 'Inspección y bajas', Transformation: 'Transformación',
  TopFrag: 'Mejor jugador', AttackerDefenderSwap: 'Cambio de bando', HeartbeatAndMapSensor: 'Sensor de latidos', FishAnimation: 'Pez',
  SongShuffle: 'Canciones', Randomizer: 'Aleatorio', Voiceover: 'Voz',
};

// Upgrade levels and color variants with Riot's preview videos, for the skin viewer.
function skinMedia(skin) {
  return {
    levels: (skin.levels ?? []).map((level, index) => ({
      level: index + 1,
      item: index === 0 ? 'Base' : levelItems[level.levelItem?.split('::')[1]] ?? 'Mejora',
      video: safeVideo(level.streamedVideo),
      image: safeImage(level.displayIcon),
    })),
    chromas: (skin.chromas ?? []).map((chroma, index) => {
      const variant = /\(variante \d+:\s*([^)]+)\)/i.exec(chroma.displayName ?? '')?.[1]?.trim();
      return {
        name: index === 0 ? 'Original' : variant ? variant[0].toUpperCase() + variant.slice(1) : 'Variante ' + index,
        swatch: safeImage(chroma.swatch),
        image: safeImage(chroma.fullRender) ?? safeImage(chroma.displayIcon),
        video: safeVideo(chroma.streamedVideo),
      };
    }),
  };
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
      melee: /\/Melee\//i.test(skin.assetPath ?? ''),
      media: skinMedia(skin),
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

export function catalogReader(url, indexEntries) {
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

// Skin levels given by battle passes, agent contracts and events: never sold.
function indexContractSkins(contracts) {
  const index = new Map();
  for (const contract of contracts) {
    for (const chapter of contract.content?.chapters ?? []) {
      const rewards = [...(chapter.levels ?? []).map((level) => level.reward), ...(chapter.freeRewards ?? [])];
      for (const reward of rewards) {
        if (reward?.type === 'EquippableSkinLevel' && isUuid(reward.uuid)) index.set(reward.uuid.toLowerCase(), true);
      }
    }
  }
  return index;
}
const getContractSkins = catalogReader(contractCatalogUrl, indexContractSkins);

export function skinDetails({ id, name, image, tier, melee = false }) {
  return { id, name, image, tier, melee };
}

// The edition most of a pack's guns share; the knife often has a higher one,
// so it only decides when the pack has no guns.
export function packEdition(skins) {
  const guns = skins.filter((skin) => !skin.melee);
  const counts = new Map();
  for (const skin of guns.length ? guns : skins) {
    const rank = skin.tier?.rank ?? -1;
    counts.set(rank, (counts.get(rank) ?? 0) + 1);
  }
  let best = -1;
  let bestCount = 0;
  for (const [rank, count] of counts) {
    if (count > bestCount || (count === bestCount && rank > best)) [best, bestCount] = [rank, count];
  }
  return best;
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
    const sorted = items?.toSorted((left, right) => Number(left.melee) - Number(right.melee));
    return sorted ? [{ id, name: bundle.name, image: bundle.image, edition: packEdition(sorted), skins: sorted }] : [];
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
      summaries: packs.map(({ id, name, image, edition, skins }) => ({
        id, name, image: image ? `/arte/packs/${id}.webp` : null, preview: skins.slice(0, 2).map((skin) => skin.name),
        count: skins.length, edition, skinIds: skins.map((skin) => skin.id),
        editions: [...new Set(skins.map((skin) => skin.tier?.rank ?? -1))].sort((left, right) => left - right),
      })),
      expiresAt: Date.now() + 10 * 60 * 1000,
    };
    return packCache;
  })().finally(() => { pendingPacks = undefined; });
  return pendingPacks;
}

// Everything the skin viewer shows for one skin.
export async function getSkinMedia(id) {
  const catalog = await getCatalog();
  const skin = catalog.get(id);
  if (!skin || skin.id !== id) return null;
  const rewards = await soldSkins(catalog);
  return { ...skinDetails(skin), price: storePrice(skin, rewards), ...skin.media };
}

export async function getFavoriteSkins(ids = []) {
  if (!ids.length) return [];
  const catalog = await getCatalog();
  if (!catalog.size) throw new ShopError(502, 'No se pudo cargar el catálogo de skins.');
  const rewards = await soldSkins(catalog);
  return ids.map((id) => catalog.get(id)).filter(Boolean).map((skin) => ({ ...skinDetails(skin), price: storePrice(skin, rewards) }));
}

export async function decorateSavedRotation(rotation) {
  const night = rotation?.nightMarket?.offers ?? [];
  if (!rotation || ![...rotation.offers, ...night].some((offer) => !offer.skinId)) return rotation;
  const catalog = await getCatalog();
  const decorate = (offer) => {
    const details = catalog.get((offer.skinId ?? offer.id).toLowerCase());
    return { ...offer, skinId: details?.id ?? offer.skinId ?? null, tier: details?.tier ?? offer.tier ?? null };
  };
  return {
    ...rotation,
    offers: rotation.offers.map(decorate),
    nightMarket: rotation.nightMarket ? { ...rotation.nightMarket, offers: night.map(decorate) } : rotation.nightMarket ?? null,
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

const skinLevelType = 'e7c63390-eda7-46e0-bb7a-a6abdacd2433';

// What a featured bundle holds: its weapon skins, each with the price it has
// on its own and inside the bundle, plus a count of the other items.
function bundleItems(bundle, skins) {
  if (!Array.isArray(bundle.Items)) return { items: null, extras: 0 };
  const items = [];
  let extras = 0;
  for (const entry of bundle.Items) {
    const type = entry?.Item?.ItemTypeID?.toLowerCase();
    const itemId = entry?.Item?.ItemID;
    const details = type === skinLevelType && isUuid(itemId) ? skins.get(itemId.toLowerCase()) : null;
    if (!details) {
      if (isUuid(itemId)) extras += 1;
      continue;
    }
    if (items.some((item) => item.id === details.id)) continue;
    items.push({ ...skinDetails(details), price: points(entry.BasePrice), bundlePrice: points(entry.DiscountedPrice) });
  }
  items.sort((left, right) => Number(left.melee) - Number(right.melee));
  return { items, extras };
}

function toFeaturedBundles(featured, fetchedAt, catalog, skins = new Map()) {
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
      ...bundleItems(offer, skins),
      bundleOnly: offer.WholesaleOnly === true,
    });
  }
  return [...bundles.values()];
}

const points = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);

// Night market (`BonusStore`). Riot only sends it while one is running, so a
// missing field means "no night market", not an error. Offers come with their
// list price, the discounted price and whether the player has revealed them.
function toNightMarket(bonus, fetchedAt, catalog) {
  const seconds = bonus?.BonusStoreRemainingDurationInSeconds;
  if (!Array.isArray(bonus?.BonusStoreOffers) || !Number.isSafeInteger(seconds) || seconds <= 0) return null;
  const offers = [];
  for (const entry of bonus.BonusStoreOffers) {
    const offer = entry?.Offer;
    const rewardId = offer?.Rewards?.[0]?.ItemID;
    const id = isUuid(rewardId) ? rewardId : offer?.OfferID;
    if (!isUuid(id)) continue;
    const details = catalog.get(id.toLowerCase()) ?? (isUuid(offer?.OfferID) ? catalog.get(offer.OfferID.toLowerCase()) : undefined);
    const percent = entry.DiscountPercent;
    offers.push({
      id,
      skinId: details?.id ?? null,
      name: details?.name ?? null,
      image: details?.image ?? null,
      tier: details?.tier ?? null,
      price: points(offer?.Cost?.[valorantPoints]),
      discountedPrice: points(entry.DiscountCosts?.[valorantPoints]),
      discountPercent: Number.isFinite(percent) && percent > 0 && percent < 100 ? Math.round(percent) : null,
      seen: entry.IsSeen === true,
    });
  }
  return { expiresAt: fetchedAt + seconds * 1000, offers };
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
    bundles: toFeaturedBundles(storefront.FeaturedBundle, fetchedAt, bundleCatalog, catalog),
    nightMarket: toNightMarket(storefront.BonusStore, fetchedAt, catalog),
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

// Owned skins from Riot's entitlements: one per skin level, upgrades included.
export function toInventory(owned, catalog, fetchedAt) {
  if (!Array.isArray(owned?.Entitlements)) throw new ShopError(502, 'Riot cambió el formato de tu colección de skins.');
  const items = new Set();
  for (const entitlement of owned.Entitlements) {
    const skin = isUuid(entitlement?.ItemID) ? catalog.get(entitlement.ItemID.toLowerCase()) : null;
    if (skin) items.add(skin.id);
  }
  return { fetchedAt, items: [...items].map((skinId) => ({ skinId })) };
}

// The store's usual price for each edition, guns and melee. Riot no longer
// publishes per-skin prices, and almost every store skin follows this table.
const editionPrices = { gun: [875, 1275, 1775, 2175, 2475], melee: [1750, 2550, 3550, 4350, 4950] };
// Esports and one-time event skins: sold once, never back in the shop.
// Esports and one-off releases Riot does not sell again: VCT team and year
// capsules, LOCK//IN, Champions, Arcane, Team Ace, the Prime Gaming Wayfinder
// Shorty and the China launch Ignite fan.
const limitedSkin = /(?:^|\s)(?:VCT\d*\s+x\b|VCT \d{4}\b|VCT LOCK\/\/IN\b|Champions \d{4}\b|Arcane\b|Team Ace\b|Wayfinder\b|Ignite\b)/i;

// The usual store price, or null when the skin is not sold in the shop:
// battle pass, contract and event rewards, and esports skins.
export function storePrice(skin, rewards) {
  if (!skin.tier || rewards.has(skin.id) || limitedSkin.test(skin.name)) return null;
  return editionPrices[skin.melee ? 'melee' : 'gun'][skin.tier.rank] ?? null;
}

async function soldSkins(catalog) {
  return new Set([...(await getContractSkins()).keys()].flatMap((level) => catalog.get(level)?.id ?? []));
}

// One pack, each skin with its usual store price (null when it is not sold).
export async function getPricedPack(id) {
  const pack = (await getPackCatalog()).byId.get(id);
  if (!pack) return null;
  const catalog = await getCatalog();
  const rewards = await soldSkins(catalog);
  return { ...pack, skins: pack.skins.map((skin) => ({ ...skin, price: storePrice(catalog.get(skin.id) ?? skin, rewards) })) };
}

export async function decorateInventory(inventory) {
  if (!inventory) return null;
  const catalog = await getCatalog();
  if (!catalog.size) throw new ShopError(502, 'No se pudo cargar el catálogo de skins.');
  const rewards = new Set([...(await getContractSkins()).keys()].flatMap((level) => catalog.get(level)?.id ?? []));
  const skins = inventory.items.flatMap(({ skinId }) => {
    const skin = catalog.get(skinId);
    return skin ? [{ ...skinDetails(skin), price: storePrice(skin, rewards) }] : [];
  }).sort((left, right) => (right.tier?.rank ?? -1) - (left.tier?.rank ?? -1) || left.name.localeCompare(right.name, 'es'));
  return { fetchedAt: inventory.fetchedAt, skins };
}
