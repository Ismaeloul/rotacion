import { isUuid, ShopError } from './store.js';

// Riot's web sign-in (the same one playvalorant.com uses). With a valid `ssid`
// cookie it answers with a redirect that carries a fresh access token, so the
// server can read the shop without Riot Client and without the password.
export const signInUrl = 'https://auth.riotgames.com/authorize?redirect_uri=https%3A%2F%2Fplayvalorant.com%2Fopt_in'
  + '&client_id=play-valorant-web-prod&response_type=token%20id_token&nonce=1&scope=account%20openid';
const entitlementsUrl = 'https://entitlements.auth.riotgames.com/api/token/v1';
const cookieNames = new Set(['ssid', 'clid', 'csid', 'ccid', 'sub', 'tdid']);
const cookieValue = /^[A-Za-z0-9._~+/=-]{1,4096}$/;
const expired = () => new ShopError(401, 'La sesión guardada de Riot caducó. Copia una cookie nueva en Cuentas.');

function isToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}$/.test(value);
}

// Accepts the `ssid` value alone, `ssid=…`, or a whole Cookie header copied
// from the browser. Only the cookies Riot's sign-in needs are kept.
export function parseCookieInput(input) {
  const text = typeof input === 'string' ? input.trim().replace(/^cookie:\s*/i, '') : '';
  const jar = {};
  if (text.includes('=')) {
    for (const part of text.split(';')) {
      const index = part.indexOf('=');
      if (index < 1) continue;
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (cookieNames.has(name) && cookieValue.test(value)) jar[name] = value;
    }
  } else if (cookieValue.test(text)) {
    jar.ssid = text;
  }
  if (!jar.ssid || jar.ssid.length < 20) {
    throw new ShopError(400, 'No se encontró la cookie «ssid» de Riot. Copia su valor o la cabecera Cookie completa.');
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar).map(([name, value]) => `${name}=${value}`).join('; ');
}

function updateJar(jar, setCookies) {
  const next = { ...jar };
  for (const line of setCookies) {
    const [pair, ...attributes] = line.split(';');
    const index = pair.indexOf('=');
    if (index < 1) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!cookieNames.has(name)) continue;
    const removed = !value || attributes.some((attribute) => /^\s*max-age\s*=\s*0\s*$/i.test(attribute));
    if (removed) delete next[name];
    else if (cookieValue.test(value)) next[name] = value;
  }
  return next;
}

export function tokenSubject(accessToken) {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'));
    return isUuid(payload?.sub) ? payload.sub.toLowerCase() : null;
  } catch {
    return null;
  }
}

// Returns { session: { subject, accessToken, token }, jar } where jar holds the
// cookies Riot rotated during the request, ready to be stored again.
export async function reauthorize(jar, fetchImpl = fetch) {
  const unreachable = () => { throw new ShopError(502, 'No se pudo contactar con el inicio de sesión de Riot. Inténtalo de nuevo.'); };
  const response = await fetchImpl(signInUrl, {
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: { Cookie: cookieHeader(jar), Accept: 'text/html,application/json' },
  }).catch(unreachable);
  await response.body?.cancel().catch(() => {});

  if (response.status === 429) throw new ShopError(429, 'Riot está limitando los inicios de sesión. Espera un momento antes de actualizar.');
  if (response.status === 403) throw new ShopError(502, 'Riot rechazó la conexión del servidor. Inténtalo más tarde.');
  const location = response.headers.get('location') ?? '';
  const fragment = new URLSearchParams(location.split('#')[1] ?? '');
  const accessToken = fragment.get('access_token');
  if (response.status < 300 || response.status > 399 || !isToken(accessToken)) throw expired();
  const subject = tokenSubject(accessToken);
  if (!subject) throw expired();

  const entitlements = await fetchImpl(entitlementsUrl, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: '{}',
  }).catch(unreachable);
  if (entitlements.status === 401 || entitlements.status === 403) throw expired();
  if (!entitlements.ok) throw new ShopError(502, `Riot devolvió el error ${entitlements.status} al validar la sesión.`);
  const token = (await entitlements.json().catch(() => null))?.entitlements_token;
  if (!isToken(token)) throw new ShopError(502, 'Riot devolvió una sesión que Rotación no reconoce.');

  return {
    session: { subject, accessToken, token },
    jar: updateJar(jar, response.headers.getSetCookie?.() ?? []),
  };
}
