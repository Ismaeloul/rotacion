import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoRotation, groupSkinPacks, indexCatalog, toRotation } from '../src/store.js';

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
    { id: 'first', name: 'Prime', image: null, skins: [{ id: skinId, name: 'Una skin', image: null, tier: null }] },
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
  assert.deepEqual(result.bundles, [{ id: bundleId, name: 'Prime', image: artwork, price: 7100, expiresAt: 1000 + 31 * 86400 * 1000 }]);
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
  }), [{ id: bundleId, name: null, image: null, price: 1775, expiresAt: 901_000 }]);
});
