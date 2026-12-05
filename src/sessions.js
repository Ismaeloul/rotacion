import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { writePrivateJson } from './accounts.js';
import { ShopError } from './store.js';

// The key comes from ROTACION_SECRET when it is set. Otherwise Rotación creates
// a random key file next to the data, so a copy of sessions.json alone (a backup,
// a shared folder) does not reveal the cookies.
export async function loadSessionKey(path, secret = process.env.ROTACION_SECRET) {
  if (secret) return createHash('sha256').update(secret).digest();
  const existing = await readFile(path).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing?.length === 32) return existing;
  if (existing) throw new Error('La clave de sesiones guardadas no es válida.');
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const key = randomBytes(32);
  try {
    await writeFile(path, key, { flag: 'wx', mode: 0o600 });
    return key;
  } catch (error) {
    if (error.code === 'EEXIST') return loadSessionKey(path, secret);
    throw error;
  }
}

function encrypt(key, accountId, jar) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(accountId));
  const data = Buffer.concat([cipher.update(JSON.stringify(jar), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function decrypt(key, accountId, entry) {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(entry.iv, 'base64'));
    decipher.setAAD(Buffer.from(accountId));
    decipher.setAuthTag(Buffer.from(entry.tag, 'base64'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(entry.data, 'base64')), decipher.final()]).toString('utf8'));
  } catch {
    throw new ShopError(401, 'No se pudo leer la sesión guardada. Copia una cookie nueva en Cuentas.');
  }
}

export async function openSessions(path, key) {
  let entries = await readFile(path, 'utf8').then(JSON.parse).catch((error) => {
    if (error.code === 'ENOENT') return {};
    throw error;
  });
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('El archivo de sesiones no es válido.');
  let writes = Promise.resolve();

  function change(action) {
    const operation = writes.then(async () => {
      const next = { ...entries };
      const result = action(next);
      await writePrivateJson(path, next);
      entries = next;
      return result;
    });
    writes = operation.catch(() => {});
    return operation;
  }

  return {
    // What the browser may see: never the cookie itself.
    status(accountId) {
      const entry = entries[accountId];
      return entry ? { state: entry.state, updatedAt: entry.updatedAt } : null;
    },
    get(accountId) {
      const entry = entries[accountId];
      return entry ? decrypt(key, accountId, entry) : null;
    },
    // `connected` marks a cookie the owner just pasted; otherwise this stores
    // the cookies Riot rotated during a refresh and keeps the original date.
    save: (accountId, jar, { connected = false, now = Date.now() } = {}) => change((next) => {
      const previous = next[accountId];
      if (!connected && previous?.state !== 'ok') return;
      next[accountId] = { ...encrypt(key, accountId, jar), state: 'ok', updatedAt: connected ? now : previous.updatedAt };
    }),
    // Resolves true only the first time a working session is found expired,
    // so the owner is told once.
    markExpired: (accountId) => change((next) => {
      const entry = next[accountId];
      if (!entry || entry.state === 'expired') return false;
      next[accountId] = { ...entry, state: 'expired' };
      return true;
    }),
    remove: (accountId) => change((next) => { delete next[accountId]; }),
  };
}
