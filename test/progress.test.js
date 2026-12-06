import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexPasses, toProgress } from '../src/progress.js';

const passId = '6f4fd526-4cef-26a1-e138-3e9b84e76170';
const actId = 'ce2783e8-44fc-dd48-3da3-33b5ba6c4a22';
const rewardId = '34306910-4783-d3be-134a-6ea547cf8098';

test('lee el saldo, el progreso del pase y los pases prémium comprados', () => {
  const progress = toProgress(
    { Balances: { '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741': 1250, 'e59aa87c-4cbf-517a-5983-6e81511be9b7': 40, otro: 3 } },
    { Contracts: [{ ContractDefinitionID: passId.toUpperCase(), ProgressionLevelReached: 12, ProgressionTowardsNextLevel: 3400 }, { ContractDefinitionID: 'roto' }] },
    { Entitlements: [{ ItemID: passId }] },
    1000,
  );
  assert.deepEqual(progress, {
    fetchedAt: 1000,
    wallet: { vp: 1250, radianite: 40, kingdom: 0 },
    contracts: [{ id: passId, level: 12, xp: 3400 }],
    premium: [passId],
  });
});

test('sin contratos ni pases comprados guarda que no se sabe, no un cero', () => {
  const progress = toProgress({ Balances: {} }, null, null, 1);
  assert.equal(progress.contracts, null);
  assert.equal(progress.premium, null);
  assert.throws(() => toProgress(null, null, null, 1), { status: 502 });
});

test('ordena los niveles del pase y sitúa las recompensas gratuitas al final de cada capítulo', () => {
  const level = (xp) => ({ xp, reward: { type: 'Spray', uuid: rewardId, amount: 1 } });
  const passes = indexPasses([
    { uuid: 'no-es-pase', content: { relationType: 'Agent' } },
    {
      uuid: passId, displayName: 'Acto III',
      content: {
        relationType: 'Season', relationUuid: actId, premiumVPCost: 1000,
        chapters: [
          { isEpilogue: false, levels: [level(0), level(2000)], freeRewards: [{ type: 'Title', uuid: rewardId }] },
          { isEpilogue: true, levels: [level(36500)], freeRewards: null },
        ],
      },
    },
  ]);
  assert.equal(passes.size, 1);
  const pass = passes.get(actId);
  assert.equal(pass.price, 1000);
  assert.deepEqual(pass.levels.map(({ xp, chapter, epilogue }) => [xp, chapter, epilogue]), [[0, 1, false], [2000, 1, false], [36500, 2, true]]);
  assert.deepEqual(pass.free, [{ level: 2, chapter: 1, reward: { type: 'Title', uuid: rewardId, amount: 1 } }]);
});
