import { randomBytes, randomUUID } from 'node:crypto';
import qrcode from 'qrcode-generator';
import { parseCookieInput } from './riot-auth.js';
import { ShopError } from './store.js';

// Sign-in with a QR code that the person scans and approves in Riot Mobile,
// the same way Riot Client offers it. No password or captcha goes through
// Rotación: Riot hands over a one-time login token, which becomes the session
// cookie (ssid) that the rest of the app already uses.

const authenticate = 'https://authenticate.riotgames.com/api/v1/login';
const loginToken = 'https://auth.riotgames.com/api/v1/login-token';
const client = 'RiotGamesApi/24.10.1.4471';
const agent = (part) => `${client} ${part} (Windows;10;;Professional, x64) riot_client/0`;
const unreachable = () => { throw new ShopError(502, 'No se pudo contactar con el inicio de sesión de Riot. Inténtalo de nuevo.'); };

// A small cookie jar per host, enough for Riot's sign-in.
function cookieJar() {
  const hosts = new Map();
  return {
    header(url) {
      const jar = hosts.get(new URL(url).host) ?? {};
      return Object.entries(jar).map(([name, value]) => `${name}=${value}`).join('; ');
    },
    take(url, response) {
      const host = new URL(url).host;
      const jar = hosts.get(host) ?? {};
      for (const line of response.headers.getSetCookie?.() ?? []) {
        const [pair] = line.split(';');
        const index = pair.indexOf('=');
        if (index < 1) continue;
        const name = pair.slice(0, index).trim();
        const value = pair.slice(index + 1).trim();
        if (value) jar[name] = value; else delete jar[name];
      }
      hosts.set(host, jar);
    },
    cookies(url) { return { ...(hosts.get(new URL(url).host) ?? {}) }; },
  };
}

async function call(jar, url, { method = 'GET', body, part = 'rso-authenticator', sdk } = {}, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
    headers: {
      'User-Agent': agent(part),
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(jar.header(url) ? { Cookie: jar.header(url) } : {}),
      baggage: `sdksid=${sdk}`,
      traceparent: `00-${randomBytes(16).toString('hex')}-${randomBytes(8).toString('hex')}-00`,
    },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(unreachable);
  jar.take(url, response);
  if (response.status === 429) throw new ShopError(429, 'Riot está limitando los inicios de sesión. Espera un momento y vuelve a intentarlo.');
  const text = await response.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: response.status, data };
}

export function qrSvg(text) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  return code.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

// Starts a QR sign-in. Returns { url, svg, wait } where wait() polls until the
// person approves on the phone and resolves with the cookie jar for reauthorize().
export async function startQrLogin({ language = 'es_ES', fetchImpl = fetch } = {}) {
  const jar = cookieJar();
  const sdk = randomUUID();
  const created = await call(jar, authenticate, {
    method: 'POST',
    sdk,
    body: { client_id: 'riot-client', language, platform: 'windows', remember: false, type: 'auth', qrcode: {} },
  }, fetchImpl);
  const { cluster, suuid, timestamp } = created.data ?? {};
  if (created.status !== 200 || !cluster || !suuid || !timestamp) {
    throw new ShopError(502, 'Riot no generó el código QR. Inténtalo de nuevo en un momento.');
  }
  const url = `https://qrlogin.riotgames.com/riotmobile?${new URLSearchParams({
    cluster, suuid, timestamp, utm_source: 'riotclient', utm_medium: 'client', utm_campaign: 'qrlogin-riotmobile',
  })}`;

  let stopped = false;
  return {
    url,
    svg: qrSvg(url),
    stop() { stopped = true; },
    // Resolves with the jar once approved; rejects if the code expires.
    async wait({ interval = 2000, limit = 5 * 60_000 } = {}) {
      const end = Date.now() + limit;
      while (!stopped && Date.now() < end) {
        await new Promise((resolve) => setTimeout(resolve, interval));
        if (stopped) break;
        const polled = await call(jar, authenticate, { sdk }, fetchImpl);
        if (polled.status !== 200) throw new ShopError(410, 'El código QR caducó. Genera otro.');
        const type = polled.data?.type;
        if (type === 'success') {
          const token = polled.data.success?.login_token;
          if (typeof token !== 'string' || !token) throw new ShopError(502, 'Riot aprobó el código pero no devolvió la sesión.');
          return exchange(token);
        }
        if (polled.data?.error) throw new ShopError(410, 'Riot rechazó el código QR. Genera otro.');
      }
      throw new ShopError(410, stopped ? 'Se canceló el inicio de sesión.' : 'El código QR caducó. Genera otro.');
    },
  };

  // The one-time login token becomes a lasting session cookie on auth.riotgames.com.
  async function exchange(token) {
    const sessionJar = cookieJar();
    const result = await call(sessionJar, loginToken, {
      method: 'POST',
      part: 'rso-auth',
      sdk: randomUUID(),
      body: { authentication_type: null, code_verifier: '', login_token: token, persist_login: true },
    }, fetchImpl);
    if (result.status !== 204 && result.status !== 200) throw new ShopError(502, 'Riot no aceptó el código aprobado. Genera otro.');
    const cookies = sessionJar.cookies(loginToken);
    return parseCookieInput(Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; '));
  }
}
