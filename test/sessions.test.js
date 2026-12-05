import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseCookieInput, reauthorize, signInUrl } from '../src/riot-auth.js';
import { loadSessionKey, openSessions } from '../src/sessions.js';

const subject = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const ssid = 'eyJhbGciOiJIUzI1NiJ9.c2Vzc2lvbi1kZS1wcnVlYmE.firma-de-prueba';
const jwt = (payload) => `eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.firma`;

function fakeRiot({ location, setCookie = [], entitlementsStatus = 200 }) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url === signInUrl) {
      const headers = new Headers({ location });
      for (const line of setCookie) headers.append('set-cookie', line);
      return new Response(null, { status: 303, headers });
    }
    return new Response(JSON.stringify({ entitlements_token: jwt({ ent: true }) }), { status: entitlementsStatus });
  };
  return { calls, fetchImpl };
}

test('lee la cookie ssid sola, con nombre o dentro de la cabecera completa', () => {
  assert.deepEqual(parseCookieInput(` ${ssid} `), { ssid });
  assert.deepEqual(parseCookieInput(`ssid=${ssid}`), { ssid });
  assert.deepEqual(parseCookieInput(`Cookie: __cf_bm=x; clid=ec1; ssid=${ssid}; tdid=abc; did=1`), { clid: 'ec1', ssid, tdid: 'abc' });
  assert.throws(() => parseCookieInput('clid=ec1; tdid=abc'), { status: 400 });
  assert.throws(() => parseCookieInput('demasiado corta'), { status: 400 });
  assert.throws(() => parseCookieInput(undefined), { status: 400 });
});

test('renueva el token con la cookie y guarda la cookie que Riot rota', async () => {
  const accessToken = jwt({ sub: subject.toUpperCase() });
  const { calls, fetchImpl } = fakeRiot({
    location: `https://playvalorant.com/opt_in#access_token=${accessToken}&id_token=x&token_type=Bearer`,
    setCookie: ['ssid=nueva-cookie-de-sesion-rotada.1234; Path=/; HttpOnly; Secure', 'tdid=; Max-Age=0', 'asid=ignorada'],
  });
  const { session, jar } = await reauthorize({ ssid, tdid: 'abc' }, fetchImpl);
  assert.deepEqual(session, { subject, accessToken, token: jwt({ ent: true }) });
  assert.deepEqual(jar, { ssid: 'nueva-cookie-de-sesion-rotada.1234' });
  assert.equal(calls[0].options.headers.Cookie, `ssid=${ssid}; tdid=abc`);
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[1].options.headers.Authorization, `Bearer ${accessToken}`);
});

test('distingue una sesión caducada de un fallo de Riot', async () => {
  const login = fakeRiot({ location: 'https://authenticate.riotgames.com/?client_id=play-valorant-web-prod' });
  await assert.rejects(reauthorize({ ssid }, login.fetchImpl), { status: 401 });
  assert.equal(login.calls.length, 1);

  const location = `https://playvalorant.com/opt_in#access_token=${jwt({ sub: subject })}`;
  await assert.rejects(reauthorize({ ssid }, fakeRiot({ location, entitlementsStatus: 401 }).fetchImpl), { status: 401 });
  await assert.rejects(reauthorize({ ssid }, fakeRiot({ location, entitlementsStatus: 500 }).fetchImpl), { status: 502 });
  await assert.rejects(reauthorize({ ssid }, async () => { throw new TypeError('fetch failed'); }), { status: 502 });
});

test('guarda las sesiones cifradas por perfil y avisa una sola vez al caducar', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'rotacion-sessions-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'sessions.json');
  const keyPath = join(directory, 'sessions.key');
  const first = '11111111-1111-4111-8111-111111111111';
  const second = '22222222-2222-4222-8222-222222222222';

  const key = await loadSessionKey(keyPath, '');
  assert.deepEqual(await loadSessionKey(keyPath, ''), key);
  const store = await openSessions(path, key);
  await store.save(first, { ssid }, { connected: true, now: 1000 });
  await store.save(second, { ssid: 'otra' }, { connected: true, now: 2000 });
  assert.ok(!(await readFile(path, 'utf8')).includes(ssid));

  const reopened = await openSessions(path, key);
  assert.deepEqual(reopened.get(first), { ssid });
  await reopened.save(first, { ssid: 'rotada' }, { now: 5000 });
  assert.deepEqual(reopened.status(first), { state: 'ok', updatedAt: 1000 });
  assert.deepEqual((await openSessions(path, key)).get(first), { ssid: 'rotada' });

  assert.equal(await reopened.markExpired(first), true);
  assert.equal(await reopened.markExpired(first), false);
  await reopened.save(first, { ssid: 'tarde' });
  assert.deepEqual(reopened.get(first), { ssid: 'rotada' });
  assert.equal(reopened.status(first).state, 'expired');

  await reopened.remove(second);
  assert.equal(reopened.status(second), null);
  assert.equal(reopened.get(second), null);

  const otherKey = await openSessions(path, await loadSessionKey(keyPath, 'otra clave'));
  assert.throws(() => otherKey.get(first), { status: 401 });
});
