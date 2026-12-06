import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoRotation, groupSkinPacks, indexCatalog, packEdition, storePrice, toInventory, toRotation } from '../src/store.js';

const skinId = '30388628-42f0-606c-82c0-73ad43de997f';
const levelId = 'ba42fe63-457a-78ce-4499-47950a698129';
const offerId = '1c2ac7a7-175e-4aff-b561-59e2081ebd10';
const image = `https://media.valorant-api.com/weaponskins/${skinId}/displayicon.png`;

function storefront(offers, seconds) {
  return { SkinsPanelLayout: { SingleItemStoreOffers: offers, SingleItemOffersRemainingDurationInSeconds: seconds } };
}

test('agrupa por identidad del tema aunque dos packs compartan nombre', () => {
  const catalog = indexCatalog([{ uuid: skinId, themeUuid: 'one', displayName: 'Una skin', levels: [{ uuid: levelId }] }]);
  const bundles = new Map([
    ['first', { name: 'Prime', image: null, themeKey: 'one' }],
    ['second', { name: 'Prime', image: null, themeKey: 'two' }],
  ]);
  const themes = new Map([['one', 'one'], ['two', 'two']]);
  assert.deepEqual(groupSkinPacks(catalog, bundles, themes), [
    { id: 'first', name: 'Prime', image: null, edition: -1, skins: [{ id: skinId, name: 'Una skin', image: null, tier: null, melee: false }] },
  ]);
});

test('resuelve la recompensa por su nivel de skin y lee el precio en PV', () => {
  const catalog = indexCatalog([{
    uuid: skinId, displayName: 'Vandal Reaver', displayIcon: image,
    contentTierUuid: '60bca009-4182-7998-dee7-b8a2558dc369', levels: [{ uuid: levelId }],
  }]);
  const result = toRotation(storefront([
    { OfferID: offerId, Rewards: [{ ItemID: levelId.toUpperCase() }], Cost: { otraMoneda: 900, '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741': 1775 } },
  ], 120), 'eu', 1000, catalog);
  assert.equal(result.expiresAt, 121_000);
  assert.deepEqual(result.offers, [{
    id: levelId.toUpperCase(), skinId, name: 'Vandal Reaver', image, price: 1775,
    tier: { rank: 2, name: 'Edición prémium' },
  }]);
  assert.equal(result.source, 'riot');
});

test('permite una rotación agotada o vacía y muestra campos desconocidos sin inventarlos', () => {
  const catalog = new Map();
  const empty = toRotation(storefront([], 0), 'eu', 120, catalog);
  assert.equal(empty.expiresAt, 120);
  assert.deepEqual(empty.offers, []);
  const partial = toRotation(storefront([{ OfferID: offerId, Cost: { otraMoneda: 1200 } }], 60), 'eu', 120, catalog);
  assert.deepEqual(partial.offers[0], { id: offerId, skinId: null, name: null, image: null, tier: null, price: null });
});

test('señala cambios de formato y mantiene los ejemplos identificados', () => {
  assert.throws(() => toRotation({}, 'eu', 1000, new Map()), { status: 502 });
  assert.throws(() => toRotation(storefront([], -1), 'eu', 1000, new Map()), { status: 502 });
  assert.equal(demoRotation().source, 'demo');
  assert.equal(demoRotation().offers.length, 4);
});

test('el lote usa el precio final y su propio plazo aunque Riot lo devuelva dos veces', () => {
  const bundleId = 'ce704bae-498d-61d1-76a7-66ac82bb2b88';
  const artwork = `https://media.valorant-api.com/bundles/${bundleId}/displayicon.png`;
  const bundle = {
    DataAssetID: bundleId,
    TotalDiscountedCost: { '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741': 7100 },
    DurationRemainingInSeconds: 31 * 86400,
  };
  const data = {
    ...storefront([], 120),
    FeaturedBundle: { Bundle: bundle, Bundles: [bundle], BundleRemainingDurationInSeconds: 900 },
  };
  const result = toRotation(data, 'eu', 1000, new Map(), new Map([[bundleId, { name: 'Prime', image: artwork }]]));
  assert.equal(result.expiresAt, 121_000);
  assert.deepEqual(result.bundles, [{ id: bundleId, name: 'Prime', image: artwork, price: 7100, expiresAt: 1000 + 31 * 86400 * 1000, items: null, extras: 0, bundleOnly: false }]);
});

test('admite un lote antiguo con precios desglosados y distingue tienda vacía de una respuesta sin lotes', () => {
  const bundleId = 'ce704bae-498d-61d1-76a7-66ac82bb2b88';
  const basic = storefront([], 120);
  const parse = (FeaturedBundle) => toRotation({ ...basic, FeaturedBundle }, 'eu', 1000, new Map()).bundles;
  assert.equal(parse(undefined), null);
  assert.deepEqual(parse({ Bundles: [] }), []);
  assert.deepEqual(parse({
    Bundle: {
      DataAssetID: bundleId,
      CurrencyID: '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741',
      Items: [{ DiscountedPrice: 0 }, { DiscountedPrice: 1775 }],
    },
    BundleRemainingDurationInSeconds: 900,
  }), [{ id: bundleId, name: null, image: null, price: 1775, expiresAt: 901_000, items: [], extras: 0, bundleOnly: false }]);
});

test('lee el mercado nocturno con su descuento y lo ignora cuando no hay', () => {
  const catalog = indexCatalog([{ uuid: skinId, displayName: 'Vandal Reaver', displayIcon: image, levels: [{ uuid: levelId }] }]);
  const daily = storefront([], 3600);
  assert.equal(toRotation(daily, 'eu', 1000, catalog).nightMarket, null);
  assert.equal(toRotation({ ...daily, BonusStore: { BonusStoreOffers: [], BonusStoreRemainingDurationInSeconds: 0 } }, 'eu', 1000, catalog).nightMarket, null);

  const night = toRotation({ ...daily, BonusStore: {
    BonusStoreRemainingDurationInSeconds: 86_400,
    BonusStoreOffers: [
      { Offer: { OfferID: offerId, Cost: { '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741': 1775 }, Rewards: [{ ItemID: levelId }] },
        DiscountPercent: 34.6, DiscountCosts: { '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741': 1161 }, IsSeen: false },
      { Offer: { OfferID: 'no-es-un-uuid' }, DiscountPercent: 20 },
      { Offer: { OfferID: offerId.replace('1c', '2c'), Rewards: [] }, IsSeen: true },
    ],
  } }, 'eu', 1000, catalog).nightMarket;
  assert.equal(night.expiresAt, 86_401_000);
  assert.deepEqual(night.offers, [
    { id: levelId, skinId, name: 'Vandal Reaver', image, tier: null, price: 1775, discountedPrice: 1161, discountPercent: 35, seen: false },
    { id: offerId.replace('1c', '2c'), skinId: null, name: null, image: null, tier: null, price: null, discountedPrice: null, discountPercent: null, seen: true },
  ]);
});

test('la edición del pack es la de sus armas y el lote trae cada skin con su precio', () => {
  const gun = (rank) => ({ tier: { rank }, melee: false });
  assert.equal(packEdition([gun(1), gun(1), gun(1), { tier: { rank: 3 }, melee: true }]), 1);
  assert.equal(packEdition([{ tier: { rank: 3 }, melee: true }]), 3);
  assert.equal(packEdition([]), -1);

  const knifeId = '11111111-2222-4333-8444-555555555555';
  const knifeLevel = '66666666-7777-4888-8999-aaaaaaaaaaaa';
  const catalog = indexCatalog([
    { uuid: skinId, displayName: 'Vandal Reaver', levels: [{ uuid: levelId }], assetPath: 'ShooterGame/Content/Equippables/Guns/Rifles/AK' },
    { uuid: knifeId, displayName: 'Karambit Reaver', levels: [{ uuid: knifeLevel }], assetPath: 'ShooterGame/Content/Equippables/Melee/Karambit' },
  ]);
  const bundleId = 'ce704bae-498d-61d1-76a7-66ac82bb2b88';
  const skinType = 'e7c63390-eda7-46e0-bb7a-a6abdacd2433';
  const [bundle] = toRotation({ ...storefront([], 120), FeaturedBundle: { Bundle: {
    DataAssetID: bundleId,
    TotalDiscountedCost: { '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741': 4000 },
    Items: [
      { Item: { ItemTypeID: skinType, ItemID: knifeLevel }, BasePrice: 3550, DiscountedPrice: 2840 },
      { Item: { ItemTypeID: skinType, ItemID: levelId }, BasePrice: 1775, DiscountedPrice: 1420 },
      { Item: { ItemTypeID: 'dd3bf334-87f3-40bd-b043-682a57a8dc3a', ItemID: '77777777-8888-4999-8aaa-bbbbbbbbbbbb' }, BasePrice: 475 },
    ],
    WholesaleOnly: true,
  }, BundleRemainingDurationInSeconds: 900 } }, 'eu', 1000, catalog).bundles;
  assert.deepEqual(bundle.items.map(({ name, melee, price, bundlePrice }) => [name, melee, price, bundlePrice]),
    [['Vandal Reaver', false, 1775, 1420], ['Karambit Reaver', true, 3550, 2840]]);
  assert.equal(bundle.extras, 1);
  assert.equal(bundle.bundleOnly, true);
});

test('lee las skins de la cuenta una vez por skin y les pone el precio de su edición si se venden', () => {
  const upgrade = 'cccccccc-dddd-4eee-8fff-000000000000';
  const unknown = '99999999-8888-4777-8666-555555555555';
  const catalog = indexCatalog([{ uuid: skinId, displayName: 'Vandal Reaver', levels: [{ uuid: levelId }, { uuid: upgrade }] }]);
  const owned = { Entitlements: [{ ItemID: levelId }, { ItemID: upgrade.toUpperCase() }, { ItemID: unknown }] };
  assert.deepEqual(toInventory(owned, catalog, 5), { fetchedAt: 5, items: [{ skinId }] });
  assert.throws(() => toInventory({}, catalog, 5), { status: 502 });

  const rewards = new Set(['e']);
  const premium = { rank: 2, name: 'Edición prémium' };
  assert.equal(storePrice({ id: 'a', name: 'Vandal Reaver', tier: premium, melee: false }, rewards), 1775);
  assert.equal(storePrice({ id: 'b', name: 'Karambit Reaver', tier: { rank: 3 }, melee: true }, rewards), 4350);
  assert.equal(storePrice({ id: 'c', name: 'Classic VCT25 x FNC', tier: { rank: 3 }, melee: false }, rewards), null);
  assert.equal(storePrice({ id: 'f', name: 'Sello VCT 2026', tier: { rank: 3 }, melee: true }, rewards), null);
  assert.equal(storePrice({ id: 'd', name: 'Vandal Champions 2021', tier: { rank: 3 }, melee: false }, rewards), null);
  assert.equal(storePrice({ id: 'e', name: 'Spectre del pase', tier: premium, melee: false }, rewards), null);
  for (const name of ['Misericórdia VCT LOCK//IN', 'Shorty Wayfinder', 'Abanico Ignite']) {
    assert.equal(storePrice({ id: 'g', name, tier: { rank: 3 }, melee: false }, rewards), null, name);
  }
  assert.equal(storePrice({ id: 'a', name: 'Sin edición', tier: null, melee: false }, rewards), null);
});
