import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { regions } from './riot.js';
import { ShopError } from './store.js';

export function accountFields(body) {
  const alias = typeof body?.alias === 'string' ? body.alias.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const region = body?.region;
  if (!alias || alias.length > 40 || /[\p{Cc}]/u.test(alias)) throw new ShopError(400, 'Indica un nombre de hasta 40 caracteres.');
  if (!regions.has(region)) throw new ShopError(400, 'Elige una región válida para la cuenta.');
  if (email && !isEmail(email)) {
    throw new ShopError(400, 'Indica un correo válido para los avisos.');
  }
  return { alias, email, region };
}

export function isEmail(value) {
  return value.length <= 254 && /^[^\s@<>;,:()"\\\p{Cc}]+@[^\s@<>;,:()"\\.\p{Cc}]+(?:\.[^\s@<>;,:()"\\.\p{Cc}]+)+$/u.test(value);
}

export async function writePrivateJson(path, data) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600 });
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath).catch(() => {});
    throw error;
  }
}

function publicAccount({ id, alias, email, region, rotation, favorites = [] }) {
  return { id, alias, email, region, lastCheckedAt: rotation?.fetchedAt ?? null, favorites };
}

function findAccount(accounts, id) {
  const account = accounts.find((entry) => entry.id === id);
  if (!account) throw new ShopError(404, 'No se encontró esa cuenta.');
  return account;
}

export async function openAccounts(path) {
  const contents = await readFile(path, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '[]';
    throw error;
  });
  let accounts = JSON.parse(contents);
  if (!Array.isArray(accounts)) throw new Error('El archivo de cuentas no contiene una lista.');
  let writes = Promise.resolve();

  function change(action) {
    const operation = writes.then(async () => {
      const next = accounts.map((account) => ({ ...account }));
      const result = action(next);
      await writePrivateJson(path, next);
      accounts = next;
      return result;
    });
    writes = operation.catch(() => {});
    return operation;
  }

  return {
    list: () => accounts.map(publicAccount),
    get: (id) => findAccount(accounts, id),
    forRiotKey: (riotKey) => accounts.find((entry) => entry.riotKey === riotKey),

    link: (riotKey, fields) => change((next) => {
      const existing = next.find((entry) => entry.riotKey === riotKey);
      if (existing) throw new ShopError(409, `Riot Client ya tiene abierta la cuenta «${existing.alias}». Para añadir otra, cambia de cuenta en Riot Client.`);
      const account = { ...fields, id: randomUUID(), riotKey, rotation: null };
      next.push(account);
      return publicAccount(account);
    }),

    update: (id, fields) => change((next) => {
      const account = findAccount(next, id);
      if (fields.region !== account.region) Object.assign(account, { rotation: null, inventory: null, progress: null });
      Object.assign(account, fields);
      return publicAccount(account);
    }),

    saveRotation: (id, rotation) => change((next) => {
      const account = findAccount(next, id);
      if (account.region !== rotation.region) throw new ShopError(409, 'Cambió la región de esta cuenta. Vuelve a consultar la tienda.');
      account.rotation = rotation;
    }),

    saveInventory: (id, inventory) => change((next) => {
      findAccount(next, id).inventory = inventory;
    }),

    saveProgress: (id, progress) => change((next) => {
      findAccount(next, id).progress = progress;
    }),

    setFavorite: (id, skinId, selected) => change((next) => {
      const account = findAccount(next, id);
      const favorites = new Set(account.favorites);
      if (selected) favorites.add(skinId);
      else favorites.delete(skinId);
      account.favorites = [...favorites];
      return publicAccount(account);
    }),

    // `field` keeps the daily shop (alerts) and the night market (nightAlerts)
    // apart: each has its own cycle, so one never silences the other.
    markAlerts: (id, cycle, skinIds, field = 'alerts') => change((next) => {
      const account = findAccount(next, id);
      const previous = account[field]?.cycle === cycle ? account[field].skinIds : [];
      account[field] = { cycle, skinIds: [...new Set([...previous, ...skinIds])] };
    }),
  };
}
