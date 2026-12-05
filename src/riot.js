import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { request } from 'node:https';
import { basename, join } from 'node:path';
import { getBundleCatalog, getCatalog, isUuid, ShopError, toRotation } from './store.js';

export const regions = new Set(['eu', 'na', 'latam', 'br', 'ap', 'kr']);
export const defaultRegion = 'eu';
const platform = Buffer.from(JSON.stringify({
  platformType: 'PC', platformOS: 'Windows', platformOSVersion: '10.0.19045.1.256.64bit', platformChipset: 'Unknown',
})).toString('base64');

export async function localRiotSession() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) {
    throw new ShopError(503, 'La conexión local con Riot Client está disponible en Windows.');
  }

  const lockfile = join(process.env.LOCALAPPDATA, 'Riot Games', 'Riot Client', 'Config', 'lockfile');
  const raw = await readFile(lockfile, 'utf8').catch(() => '');
  const [name, pid, rawPort, secret, protocol] = raw.trim().split(':');
  const port = Number(rawPort);
  if (name !== 'Riot Client' || !/^\d+$/.test(pid) || !Number.isInteger(port) || port < 1 || port > 65535 || !secret || protocol !== 'https') {
    throw new ShopError(503, 'Abre Riot Client desde Cuentas e inicia sesión.');
  }

  // Riot's local client uses a self-signed certificate. This exception is limited
  // to this single HTTPS request to 127.0.0.1; remote requests use normal TLS.
  const session = await new Promise((resolve, reject) => {
    const unavailable = () => reject(new ShopError(503, 'Riot Client no responde. Ábrelo en este PC y comprueba que has iniciado sesión.'));
    const req = request({
      hostname: '127.0.0.1', port, path: '/entitlements/v1/token', rejectUnauthorized: false,
      agent: false, signal: AbortSignal.timeout(4000),
      headers: { Authorization: `Basic ${Buffer.from(`riot:${secret}`).toString('base64')}`, Accept: 'application/json' },
    }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new ShopError(401, 'Riot Client aún no tiene una sesión activa. Inicia sesión en el cliente y vuelve a intentarlo.'));
        return;
      }
      let rawBody = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        rawBody += chunk;
        if (rawBody.length > 512_000) req.destroy();
      });
      response.on('error', unavailable);
      response.on('end', () => {
        try { resolve(JSON.parse(rawBody)); }
        catch { unavailable(); }
      });
    });
    req.on('error', unavailable);
    req.end();
  });

  if (!isUuid(session?.subject) || !isToken(session.accessToken) || !isToken(session.token)) {
    throw new ShopError(401, 'Riot Client aún no tiene una sesión de VALORANT disponible. Comprueba que has iniciado sesión.');
  }
  return session;
}

function isToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}$/.test(value);
}

export function riotKey(subject) {
  return createHash('sha256').update(subject.toLowerCase()).digest('hex');
}

export async function getLocalRiotKey() {
  return riotKey((await localRiotSession()).subject);
}

export async function openRiotClient() {
  if (process.platform !== 'win32' || !process.env.ProgramData) {
    throw new ShopError(503, 'El acceso a Riot Client está disponible en Windows.');
  }
  try {
    const config = JSON.parse(await readFile(join(process.env.ProgramData, 'Riot Games', 'RiotClientInstalls.json'), 'utf8'));
    const path = await realpath(config.rc_live);
    if (!/^[a-z]:[\\/]/i.test(path) || basename(path).toLowerCase() !== 'riotclientservices.exe') throw new Error();
    await new Promise((resolve, reject) => {
      const client = spawn(path, [], { detached: true, stdio: 'ignore' });
      client.once('error', reject);
      client.once('spawn', () => {
        client.unref();
        resolve();
      });
    });
  } catch {
    throw new ShopError(503, 'No se pudo abrir Riot Client. Ábrelo desde Windows y vuelve a detectar la sesión.');
  }
}

async function riotVersion() {
  try {
    const response = await fetch('https://valorant-api.com/v1/version', {
      signal: AbortSignal.timeout(6000), redirect: 'error',
    });
    if (!response.ok) throw new Error('Versión no disponible');
    const { data } = await response.json();
    if (!/^[\w.\d-]{1,100}$/.test(data?.riotClientVersion ?? '')) throw new Error('Versión inválida');
    return data.riotClientVersion;
  } catch {
    throw new ShopError(502, 'No se pudo consultar la versión de VALORANT. Comprueba la conexión y vuelve a intentarlo.');
  }
}

export async function getLiveRotation(region, expectedRiotKey, getSession = localRiotSession) {
  if (!regions.has(region)) throw new ShopError(400, 'Elige una región válida para tu cuenta.');
  const session = await getSession();
  if (expectedRiotKey && riotKey(session.subject) !== expectedRiotKey) {
    throw new ShopError(409, 'Riot Client tiene abierta otra cuenta. Inicia sesión en la cuenta seleccionada y vuelve a consultar.');
  }
  const catalogs = Promise.all([getCatalog(), getBundleCatalog()]);
  const version = await riotVersion();
  const response = await fetch(`https://pd.${region}.a.pvp.net/store/v3/storefront/${session.subject}`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      'X-Riot-Entitlements-JWT': session.token,
      'X-Riot-ClientVersion': version,
      'X-Riot-ClientPlatform': platform,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: '{}',
  }).catch(() => { throw new ShopError(502, 'No se pudo contactar con la tienda de Riot. Inténtalo de nuevo.'); });

  if (response.status === 401 || response.status === 403) {
    throw new ShopError(401, 'Riot no aceptó la sesión de este cliente. Comprueba la cuenta y la región seleccionada.');
  }
  if (response.status === 404) throw new ShopError(502, 'Riot no encontró la tienda en esa región. Comprueba dónde está tu cuenta.');
  if (response.status === 429) throw new ShopError(429, 'Riot está limitando las consultas. Espera un momento antes de actualizar.');
  if (!response.ok) throw new ShopError(502, `La tienda de Riot devolvió el error ${response.status}.`);

  const fetchedAt = Date.now();
  const storefront = await response.json().catch(() => null);
  const [catalog, bundleCatalog] = await catalogs;
  return toRotation(storefront, region, fetchedAt, catalog, bundleCatalog);
}
