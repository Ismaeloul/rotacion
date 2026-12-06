import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountFields, openAccounts } from './src/accounts.js';
import { openMail } from './src/mail.js';
import { defaultRegion, getInventory, getProgress, getLiveRotation, getLocalRiotKey, localRiotSession, openRiotClient, riotKey } from './src/riot.js';
import { parseCookieInput, reauthorize } from './src/riot-auth.js';
import { createQrLogin } from './src/qr-login.js';
import { loadSessionKey, openSessions } from './src/sessions.js';
import { decorateProgress } from './src/progress.js';
import { decorateInventory, decorateSavedRotation, demoRotation, getBundleCatalog, getFavoriteSkins, getPackCatalog, getPricedPack, getSkinMedia, isUuid, ShopError } from './src/store.js';
import { thumbnailReader } from './src/thumbnails.js';

const port = Number(process.env.PORT ?? 8787);
// On a PC Rotación only answers on 127.0.0.1. Behind Umbrel's sign-in proxy it
// listens on the container network (ROTACION_HOST) and accepts any Host header
// (ROTACION_ALLOWED_HOSTS="*"), because the proxy decides who gets through.
// Several addresses can be given separated by commas (e.g. 127.0.0.1 and a
// Tailscale address for testing from a phone).
const [listenHost, ...extraHosts] = (process.env.ROTACION_HOST ?? '127.0.0.1').split(',').map((host) => host.trim()).filter(Boolean);
const allowedHosts = process.env.ROTACION_ALLOWED_HOSTS ?? '';
const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, ...allowedHosts.split(',').map((host) => host.trim()).filter(Boolean)]);
const anyHost = hosts.has('*');
const riotClientHere = process.platform === 'win32';
const demo = demoRotation();
const dataDirectory = process.env.ROTACION_DATA_DIR ?? fileURLToPath(new URL('./.rotacion/', import.meta.url));
const accounts = await openAccounts(join(dataDirectory, 'accounts.json'));
const mail = await openMail(join(dataDirectory, 'smtp.json'));
const sessions = await openSessions(join(dataDirectory, 'sessions.json'), await loadSessionKey(join(dataDirectory, 'sessions.key')));
const linkSecret = randomBytes(32);
const linkProof = (key) => createHmac('sha256', linkSecret).update(key).digest('hex');
const alertInterval = 15 * 60_000;
const packThumbnail = thumbnailReader(join(dataDirectory, 'pack-thumbnails'));
const staticFiles = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/ui.js', 'ui.js', 'text/javascript; charset=utf-8'],
  ['/skins.js', 'skins.js', 'text/javascript; charset=utf-8'],
  ['/skin-controls.js', 'skin-controls.js', 'text/javascript; charset=utf-8'],
  ['/mail-settings.js', 'mail-settings.js', 'text/javascript; charset=utf-8'],
  ['/saved-session.js', 'saved-session.js', 'text/javascript; charset=utf-8'],
  ['/tiers.js', 'tiers.js', 'text/javascript; charset=utf-8'],
  ['/bundle-view.js', 'bundle-view.js', 'text/javascript; charset=utf-8'],
  ['/catalog.css', 'catalog.css', 'text/css; charset=utf-8'],
  ['/pass.css', 'pass.css', 'text/css; charset=utf-8'],
  ['/skin-viewer.css', 'skin-viewer.css', 'text/css; charset=utf-8'],
  ['/skin-viewer.js', 'skin-viewer.js', 'text/javascript; charset=utf-8'],
  ['/pass-view.js', 'pass-view.js', 'text/javascript; charset=utf-8'],
  ['/qr-login.js', 'qr-login.js', 'text/javascript; charset=utf-8'],
  ['/qr-login.css', 'qr-login.css', 'text/css; charset=utf-8'],
  ['/shop.css', 'shop.css', 'text/css; charset=utf-8'],
  ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/manifest.webmanifest', 'manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['/icons/icon-192.png', 'icons/icon-192.png', 'image/png'],
  ['/icons/icon-512.png', 'icons/icon-512.png', 'image/png'],
  ['/icons/maskable-512.png', 'icons/maskable-512.png', 'image/png'],
  ['/icons/apple-touch-icon.png', 'icons/apple-touch-icon.png', 'image/png'],
  ['/fonts/barlow-condensed-700.woff2', 'fonts/barlow-condensed-700.woff2', 'font/woff2'],
  ['/fonts/plus-jakarta-sans.woff2', 'fonts/plus-jakarta-sans.woff2', 'font/woff2'],
  ['/fonts/jetbrains-mono-600.woff2', 'fonts/jetbrains-mono-600.woff2', 'font/woff2'],
].map(async ([route, file, type]) => [route, { type, data: await readFile(new URL(`./public/${file}`, import.meta.url)) }])));

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function requireLocalOrigin(req) {
  let origin;
  try { origin = new URL(req.headers.origin); }
  catch { origin = null; }
  // Same host as the page; https too, for Umbrel opened through a TLS front.
  if (!['http:', 'https:'].includes(origin?.protocol) || origin.host !== req.headers.host) {
    throw new ShopError(403, 'La consulta debe iniciarse desde el visor.');
  }
}

async function readJson(req, limit = 4096) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw new ShopError(415, 'La consulta requiere un objeto JSON.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) {
      req.resume();
      throw new ShopError(413, 'La consulta es demasiado larga.');
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ShopError(400, 'No se pudo leer la consulta.'); }
}

const publicView = (profile) => ({ ...profile, savedSession: sessions.status(profile.id) });

// Checks a pasted cookie with Riot and returns the account it belongs to.
async function cookieSession(body) {
  const { session, jar } = await reauthorize(parseCookieInput(body?.cookie)).catch((error) => {
    if (error.status !== 401) throw error;
    throw new ShopError(400, 'Riot no aceptó esa cookie. Inicia sesión otra vez con «Mantener sesión iniciada» y copia el valor actual de ssid.');
  });
  return { key: riotKey(session.subject), jar };
}

// Saves the session approved in Riot Mobile with the QR code: to the
// chosen profile, to the profile that already has that Riot account, or to a new one.
async function saveSignIn(target, jar) {
  const { session, jar: fresh } = await reauthorize(jar);
  const key = riotKey(session.subject);
  const view = (id) => publicView(accounts.list().find((profile) => profile.id === id));
  if (target.accountId) {
    const account = accounts.get(target.accountId);
    if (key !== account.riotKey) throw new ShopError(409, `Has entrado con otra cuenta de Riot, no con la de «${account.alias}».`);
    await sessions.save(account.id, fresh, { connected: true });
    return { profile: view(account.id), created: false };
  }
  const existing = accounts.forRiotKey(key);
  if (existing) {
    await sessions.save(existing.id, fresh, { connected: true });
    return { profile: view(existing.id), created: false };
  }
  const profile = await accounts.link(key, target.fields);
  await sessions.save(profile.id, fresh, { connected: true });
  return { profile: publicView(profile), created: true };
}
const qrLogin = createQrLogin({ complete: saveSignIn });

async function savedRiotSession(account) {
  try {
    const stored = sessions.get(account.id);
    if (!stored) throw new ShopError(401, 'Este perfil no tiene una sesión guardada.');
    const { session, jar } = await reauthorize(stored);
    await sessions.save(account.id, jar);
    return session;
  } catch (error) {
    if (error.status === 401 && await sessions.markExpired(account.id)) {
      mail.sessionExpired(account).catch(() => console.warn('Rotación no pudo avisar de una sesión caducada. Revisa SMTP en Avisos.'));
    }
    throw error;
  }
}

// A saved session works with Riot Client closed or absent (Umbrel). Riot Client
// stays as the fallback on Windows.
async function riotSessionFor(account) {
  const saved = account && sessions.status(account.id);
  if (saved?.state === 'ok') {
    try { return await savedRiotSession(account); }
    catch (error) { if (error.status !== 401) throw error; }
  }
  try { return await localRiotSession(); }
  catch (error) {
    if (saved) throw new ShopError(401, `La sesión guardada de «${account.alias}» caducó. Copia una cookie nueva en Cuentas.`);
    throw error;
  }
}

let liveRequest;
async function refreshRotation(account) {
  const accountId = account?.id;
  if (liveRequest) {
    if (liveRequest.accountId === accountId) return liveRequest.pending;
    throw new ShopError(429, 'Ya hay una consulta en curso. Espera un momento y vuelve a intentarlo.');
  }
  const pending = (async () => {
    const rotation = await getLiveRotation(account?.region ?? defaultRegion, account?.riotKey, () => riotSessionFor(account));
    if (account) {
      await accounts.saveRotation(accountId, rotation);
      void notify(accountId, rotation);
    }
    return rotation;
  })();
  liveRequest = { accountId, pending };
  try { return await pending; }
  finally { liveRequest = undefined; }
}

async function notify(id, rotation) {
  try { await mail.notify(accounts, id, rotation); }
  catch { console.warn('Rotación no pudo enviar un aviso de favoritas. Revisa SMTP en Avisos.'); }
}

async function checkAlerts() {
  const watched = accounts.list().filter(({ email, favorites }) => email && favorites.length);
  if (!mail.status().enabled || !watched.length) return;
  const localKey = await getLocalRiotKey().catch(() => null);
  for (const { id } of watched) {
    try {
      const account = accounts.get(id);
      if (account.rotation?.expiresAt > Date.now()) await notify(id, account.rotation);
      else if (sessions.status(id)?.state === 'ok' || account.riotKey === localKey) await refreshRotation(account);
    } catch (error) {
      if (![401, 409, 429, 503].includes(error.status)) console.warn('Rotación no pudo consultar la tienda para los avisos.');
    }
  }
}

const serverOptions = { requestTimeout: 15_000, headersTimeout: 10_000 };
const server = createServer(serverOptions, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https://media.valorant-api.com; media-src https://valorant.dyn.riotcdn.net; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if (!req.headers.host || (!anyHost && !hosts.has(req.headers.host))) return sendJson(res, 403, { error: 'Abre el visor desde este PC.' });

  const [path, query] = req.url.split('?', 2);
  try {
    if (req.method === 'GET' && staticFiles.has(path)) {
      const { type, data } = staticFiles.get(path);
      if (type === 'font/woff2') res.setHeader('Cache-Control', 'public, max-age=86400');
      res.writeHead(200, { 'Content-Type': type });
      return res.end(data);
    }
    if (req.method === 'GET' && path === '/api/demo') return sendJson(res, 200, demo);
    if (req.method === 'GET' && path === '/api/cuentas') return sendJson(res, 200, accounts.list().map(publicView));
    if (req.method === 'GET' && path === '/api/sesion') {
      if (!riotClientHere) return sendJson(res, 200, { state: 'unsupported' });
      try {
        const key = await getLocalRiotKey();
        const account = accounts.forRiotKey(key);
        return sendJson(res, 200, account ? { state: 'linked', accountId: account.id } : { state: 'new', proof: linkProof(key) });
      } catch (error) {
        if (![401, 503].includes(error.status)) throw error;
        return sendJson(res, 200, { state: 'inactive', message: error.message });
      }
    }
    if (req.method === 'POST' && path === '/api/sesion/abrir') {
      requireLocalOrigin(req);
      await readJson(req);
      await openRiotClient();
      return sendJson(res, 200, { opened: true });
    }
    if (req.method === 'POST' && path === '/api/qr') {
      requireLocalOrigin(req);
      const body = await readJson(req);
      const target = body?.accountId
        ? { accountId: accounts.get(String(body.accountId)).id }
        : { fields: accountFields({ ...body, region: defaultRegion }) };
      return sendJson(res, 201, await qrLogin.start(target));
    }
    if (req.method === 'GET' && path === '/api/qr') {
      return sendJson(res, 200, qrLogin.status(new URLSearchParams(query).get('id')));
    }
    if (req.method === 'DELETE' && path === '/api/qr') {
      requireLocalOrigin(req);
      const body = await readJson(req);
      qrLogin.stop(body?.id);
      return sendJson(res, 200, { closed: true });
    }
    if (req.method === 'GET' && path === '/api/correo') return sendJson(res, 200, mail.status());
    if (req.method === 'POST' && path === '/api/correo') {
      requireLocalOrigin(req);
      const status = await mail.save(await readJson(req));
      return sendJson(res, 200, status);
    }
    if (req.method === 'POST' && path === '/api/correo/prueba') {
      requireLocalOrigin(req);
      const body = await readJson(req);
      await mail.test(accounts.get(body?.accountId));
      return sendJson(res, 200, { sent: true });
    }
    if (req.method === 'GET' && path.startsWith('/arte/packs/') && path.endsWith('.webp')) {
      const id = path.slice('/arte/packs/'.length, -'.webp'.length);
      if (!isUuid(id)) throw new ShopError(404, 'No se encontró esa portada.');
      const url = (await getBundleCatalog()).get(id.toLowerCase())?.thumbnailSource;
      if (!url) throw new ShopError(404, 'No se encontró esa portada.');
      const image = await packThumbnail(id.toLowerCase(), url);
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400', 'Content-Length': image.length });
      return res.end(image);
    }
    if (req.method === 'GET' && path === '/api/catalogo') {
      const { summaries, packs } = await getPackCatalog();
      res.setHeader('Cache-Control', 'public, max-age=300');
      return sendJson(res, 200, new URLSearchParams(query).get('resumen') === '1' ? summaries : packs);
    }
    if (req.method === 'GET' && path.startsWith('/api/skins/')) {
      const id = path.slice('/api/skins/'.length).toLowerCase();
      const skin = isUuid(id) ? await getSkinMedia(id) : null;
      if (!skin) throw new ShopError(404, 'Esa skin no está en el catálogo.');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return sendJson(res, 200, skin);
    }
    if (req.method === 'GET' && path.startsWith('/api/catalogo/')) {
      const id = path.slice('/api/catalogo/'.length);
      if (!isUuid(id)) throw new ShopError(404, 'Ese pack no está en el catálogo.');
      const pack = await getPricedPack(id.toLowerCase());
      if (!pack) throw new ShopError(404, 'Ese pack no está en el catálogo.');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return sendJson(res, 200, pack);
    }
    if (req.method === 'POST' && path === '/api/cuentas') {
      requireLocalOrigin(req);
      const body = await readJson(req, 16_384);
      const fields = accountFields({ ...body, region: defaultRegion });
      if (body?.cookie) {
        const { key, jar } = await cookieSession(body);
        const existing = accounts.forRiotKey(key);
        if (existing) throw new ShopError(409, `Esa cuenta de Riot ya está guardada como «${existing.alias}». Usa «Conectar sesión» en ese perfil.`);
        const profile = await accounts.link(key, fields);
        await sessions.save(profile.id, jar, { connected: true });
        return sendJson(res, 201, publicView(profile));
      }
      const key = await getLocalRiotKey();
      if (body?.proof !== linkProof(key)) throw new ShopError(409, 'Cambió la sesión de Riot Client. Vuelve a detectarla antes de guardar.');
      return sendJson(res, 201, publicView(await accounts.link(key, fields)));
    }

    const accountRoute = /^\/api\/cuentas\/([a-f0-9-]{36})(?:\/(tienda|favoritos|sesion|inventario|progreso))?$/.exec(path);
    if (accountRoute) {
      const [, id, shopSuffix] = accountRoute;
      if (req.method === 'GET' && shopSuffix === 'tienda') return sendJson(res, 200, await decorateSavedRotation(accounts.get(id).rotation));
      if (req.method === 'GET' && shopSuffix === 'inventario') return sendJson(res, 200, await decorateInventory(accounts.get(id).inventory));
      if (req.method === 'POST' && shopSuffix === 'inventario') {
        requireLocalOrigin(req);
        const account = accounts.get(id);
        const inventory = await getInventory(account.region, account.riotKey, () => riotSessionFor(account));
        await accounts.saveInventory(id, inventory);
        return sendJson(res, 200, await decorateInventory(inventory));
      }
      if (req.method === 'GET' && shopSuffix === 'progreso') return sendJson(res, 200, await decorateProgress(accounts.get(id).progress));
      if (req.method === 'POST' && shopSuffix === 'progreso') {
        requireLocalOrigin(req);
        const account = accounts.get(id);
        const progress = await getProgress(account.region, account.riotKey, () => riotSessionFor(account));
        await accounts.saveProgress(id, progress);
        return sendJson(res, 200, await decorateProgress(progress));
      }
      if (req.method === 'GET' && shopSuffix === 'favoritos') return sendJson(res, 200, await getFavoriteSkins(accounts.get(id).favorites));
      if (req.method === 'PUT' && shopSuffix === 'favoritos') {
        requireLocalOrigin(req);
        const body = await readJson(req);
        if (!isUuid(body?.skinId) || typeof body.selected !== 'boolean') throw new ShopError(400, 'Indica la skin que quieres guardar.');
        return sendJson(res, 200, publicView(await accounts.setFavorite(id, body.skinId.toLowerCase(), body.selected)));
      }
      if (req.method === 'PUT' && shopSuffix === 'sesion') {
        requireLocalOrigin(req);
        const account = accounts.get(id);
        const { key, jar } = await cookieSession(await readJson(req, 16_384));
        if (key !== account.riotKey) throw new ShopError(409, `Esa cookie es de otra cuenta de Riot, no de «${account.alias}».`);
        await sessions.save(id, jar, { connected: true });
        return sendJson(res, 200, publicView(accounts.list().find((profile) => profile.id === id)));
      }
      if (req.method === 'DELETE' && shopSuffix === 'sesion') {
        requireLocalOrigin(req);
        await readJson(req);
        accounts.get(id);
        await sessions.remove(id);
        return sendJson(res, 200, publicView(accounts.list().find((profile) => profile.id === id)));
      }
      if (req.method === 'PATCH' && !shopSuffix) {
        requireLocalOrigin(req);
        const fields = accountFields({ ...await readJson(req), region: accounts.get(id).region });
        return sendJson(res, 200, publicView(await accounts.update(id, fields)));
      }
    }

    if (req.method === 'POST' && path === '/api/tienda') {
      requireLocalOrigin(req);
      const body = await readJson(req);
      const account = body?.accountId ? accounts.get(body.accountId) : null;
      return sendJson(res, 200, await refreshRotation(account));
    }
    return sendJson(res, 404, { error: 'No se encontró esa página.' });
  } catch (error) {
    if (error instanceof ShopError) return sendJson(res, error.status, { error: error.message });
    return sendJson(res, 500, { error: 'El visor encontró un error inesperado.' });
  }
});

server.listen(port, listenHost, () => {
  console.log(listenHost === '127.0.0.1' ? `Rotación está disponible en http://127.0.0.1:${port}` : `Rotación escucha en ${listenHost}:${port}`);
  void checkAlerts();
});
for (const host of extraHosts) {
  createServer(serverOptions, server.listeners('request')[0]).listen(port, host, () => console.log(`Rotación escucha también en ${host}:${port}`));
}
const alertTimer = setInterval(checkAlerts, alertInterval).unref();
server.once('close', () => clearInterval(alertTimer));
