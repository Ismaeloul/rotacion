import { catalogReader, getCatalog, isUuid, safeImage, ShopError, skinDetails } from './store.js';

const seasonCatalogUrl = 'https://valorant-api.com/v1/seasons';
const passCatalogUrl = 'https://valorant-api.com/v1/contracts?language=es-ES';
const currencies = {
  vp: '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741',
  radianite: 'e59aa87c-4cbf-517a-5983-6e81511be9b7',
  kingdom: '85ca954a-41f2-ce94-9b45-8ca3dd39a00d',
};

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);

// What is kept from Riot's wallet, contracts and owned contracts (premium passes).
// A missing contracts or premium answer is kept as null: unknown, not zero.
export function toProgress(wallet, contracts, ownedContracts, fetchedAt) {
  const balances = wallet?.Balances;
  if (!balances || typeof balances !== 'object') throw new ShopError(502, 'Riot no devolvió el saldo de la cuenta.');
  return {
    fetchedAt,
    wallet: Object.fromEntries(Object.entries(currencies).map(([key, id]) => [key, count(balances[id])])),
    contracts: Array.isArray(contracts?.Contracts)
      ? contracts.Contracts.flatMap((contract) => isUuid(contract?.ContractDefinitionID) ? [{
        id: contract.ContractDefinitionID.toLowerCase(),
        level: count(contract.ProgressionLevelReached),
        xp: count(contract.ProgressionTowardsNextLevel),
      }] : [])
      : null,
    premium: Array.isArray(ownedContracts?.Entitlements)
      ? ownedContracts.Entitlements.flatMap((item) => isUuid(item?.ItemID) ? [item.ItemID.toLowerCase()] : [])
      : null,
  };
}

function indexActs(seasons) {
  const acts = new Map();
  for (const season of seasons) {
    const start = Date.parse(season.startTime);
    const end = Date.parse(season.endTime);
    if (isUuid(season.uuid) && season.type === 'EAresSeasonType::Act' && start < end) {
      acts.set(season.uuid.toLowerCase(), { start, end });
    }
  }
  return acts;
}

function reward(entry) {
  return isUuid(entry?.uuid) && typeof entry.type === 'string'
    ? { type: entry.type, uuid: entry.uuid.toLowerCase(), amount: count(entry.amount) || 1 }
    : null;
}

// Battle passes by the act they belong to. Level N is levels[N - 1]; a chapter's
// free rewards unlock with its last level.
export function indexPasses(contracts) {
  const passes = new Map();
  for (const contract of contracts) {
    const content = contract.content;
    if (content?.relationType !== 'Season' || !isUuid(content.relationUuid) || !isUuid(contract.uuid)) continue;
    const levels = [];
    const free = [];
    for (const [chapterIndex, chapter] of (content.chapters ?? []).entries()) {
      for (const level of chapter.levels ?? []) {
        levels.push({ xp: count(level.xp), reward: reward(level.reward), chapter: chapterIndex + 1, epilogue: chapter.isEpilogue === true });
      }
      for (const entry of chapter.freeRewards ?? []) {
        const item = reward(entry);
        if (item) free.push({ level: levels.length, reward: item, chapter: chapterIndex + 1 });
      }
    }
    if (levels.length) {
      passes.set(content.relationUuid.toLowerCase(), {
        id: contract.uuid.toLowerCase(), name: contract.displayName ?? 'Pase de batalla', price: count(content.premiumVPCost), levels, free,
      });
    }
  }
  return passes;
}

const getActs = catalogReader(seasonCatalogUrl, indexActs);
const getPasses = catalogReader(passCatalogUrl, indexPasses);

export async function currentPass(now = Date.now()) {
  const [acts, passes] = await Promise.all([getActs(), getPasses()]);
  for (const [actId, act] of acts) {
    if (act.start <= now && now < act.end && passes.has(actId)) return { ...passes.get(actId), endsAt: act.end };
  }
  return null;
}

const rewardSources = {
  EquippableCharmLevel: { label: 'Colgante', path: 'buddies/levels' },
  Spray: { label: 'Spray', path: 'sprays', image: (data) => data.fullTransparentIcon ?? data.displayIcon },
  PlayerCard: { label: 'Tarjeta', path: 'playercards', image: (data) => data.smallArt ?? data.displayIcon },
  Title: { label: 'Título', path: 'playertitles', name: (data) => data.titleText ?? data.displayName, image: () => null },
  Currency: { label: 'Moneda', path: 'currencies' },
  Totem: { label: 'Accesorio', path: 'flex' },
  Character: { label: 'Agente', path: 'agents' },
};
const rewardDetails = new Map();

async function lookUp(type, uuid) {
  const source = rewardSources[type];
  if (!source) return { label: 'Recompensa', name: null, image: null };
  const key = `${type}:${uuid}`;
  if (!rewardDetails.has(key)) {
    rewardDetails.set(key, (async () => {
      const response = await fetch(`https://valorant-api.com/v1/${source.path}/${uuid}?language=es-ES`, {
        signal: AbortSignal.timeout(6000), redirect: 'error',
      });
      if (!response.ok) throw new Error('Recompensa no disponible');
      const { data } = await response.json();
      const name = (source.name ?? ((entry) => entry.displayName))(data);
      return {
        label: source.label,
        name: typeof name === 'string' ? name : null,
        image: safeImage((source.image ?? ((entry) => entry.displayIcon))(data)),
      };
    })().catch(() => {
      rewardDetails.delete(key);
      return { label: source.label, name: null, image: null };
    }));
  }
  return rewardDetails.get(key);
}

async function describe(item, catalog) {
  if (item.type === 'EquippableSkinLevel') {
    const skin = catalog.get(item.uuid);
    return { kind: 'skin', label: 'Skin', amount: item.amount, ...(skin ? { skin: skinDetails(skin), name: skin.name, image: skin.image } : { name: null, image: null }) };
  }
  const details = await lookUp(item.type, item.uuid);
  const kind = item.type === 'Currency' ? 'currency' : item.type === 'EquippableCharmLevel' ? 'buddy'
    : item.type === 'PlayerCard' ? 'card' : item.type === 'Title' ? 'title' : item.type === 'Spray' ? 'spray' : 'other';
  if (kind === 'currency' && details.name) details.name = details.name[0] + details.name.slice(1).toLowerCase();
  return { kind, amount: item.amount, ...details };
}

export async function decorateProgress(saved, now = Date.now()) {
  if (!saved) return null;
  const pass = await currentPass(now);
  if (!pass) return { fetchedAt: saved.fetchedAt, wallet: saved.wallet, pass: null };

  const progress = saved.contracts?.find(({ id }) => id === pass.id);
  const known = saved.contracts !== null;
  const total = pass.levels.length;
  const main = pass.levels.filter(({ epilogue }) => !epilogue).length;
  // Level 1 costs no XP: it is reached as soon as the act starts.
  const leading = pass.levels.findIndex(({ xp }) => xp > 0);
  const level = Math.min(total, Math.max(progress?.level ?? 0, leading < 0 ? total : leading));
  const xp = level < total ? Math.min(progress?.xp ?? 0, pass.levels[level].xp) : 0;
  const remaining = (until) => Math.max(0, pass.levels.slice(level, until).reduce((sum, entry) => sum + entry.xp, 0) - xp);
  const premium = saved.premium === null ? null : saved.premium.includes(pass.id);

  const catalog = await getCatalog();
  const premiumRewards = pass.levels.map((entry, index) => ({ level: index + 1, chapter: entry.chapter, epilogue: entry.epilogue, item: entry.reward, free: false }));
  const freeRewards = pass.free.map((entry) => ({ level: entry.level, chapter: entry.chapter, epilogue: false, item: entry.reward, free: true }));
  const rewards = await Promise.all([...premiumRewards, ...freeRewards]
    .filter(({ item }) => item)
    .sort((left, right) => left.level - right.level || Number(left.free) - Number(right.free))
    .map(async ({ item, ...entry }) => ({ ...entry, ...await describe(item, catalog), earned: known && entry.level <= level && (entry.free || premium !== false) })));

  return {
    fetchedAt: saved.fetchedAt,
    wallet: saved.wallet,
    pass: {
      id: pass.id,
      name: pass.name,
      price: pass.price,
      endsAt: pass.endsAt,
      known,
      premium,
      level,
      levels: total,
      mainLevels: main,
      xp,
      xpForNext: level < total ? pass.levels[level].xp : 0,
      xpToMain: remaining(main),
      xpToEnd: remaining(total),
      rewards,
    },
  };
}
