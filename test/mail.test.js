import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openAccounts } from '../src/accounts.js';
import { openMail } from '../src/mail.js';

test('mantiene el remitente privado y reintenta los avisos fallidos sin repetir los entregados', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'rotacion-mail-'));
  const accountPath = join(directory, 'accounts.json');
  const mailPath = join(directory, 'smtp.json');
  t.after(async () => {
    await Promise.all([accountPath, mailPath].map((path) => rm(path, { force: true })));
    await rmdir(directory);
  });
  const accounts = await openAccounts(accountPath);
  const first = await accounts.link('a'.repeat(64), { alias: 'A', email: 'a@example.test', region: 'eu' });
  const second = await accounts.link('b'.repeat(64), { alias: 'B', email: 'b@example.test', region: 'eu' });
  await accounts.setFavorite(first.id, 'prime', true);
  await accounts.setFavorite(second.id, 'oni', true);

  let failing = false;
  const delivered = [];
  const transport = (options) => ({
    async sendMail(message) {
      assert.equal(options.requireTLS, true);
      assert.equal(options.auth.pass, 'mail-secret');
      if (failing) throw new Error('red simulada');
      delivered.push(message);
      return { accepted: [message.to] };
    },
    close() {},
  });
  const settings = { host: 'smtp.example.test', port: 587, security: 'starttls', user: 'umbrel@example.test',
    from: 'umbrel@example.test', password: 'mail-secret', enabled: false };
  const mail = await openMail(mailPath, transport);
  await assert.rejects(mail.test(first), { status: 409 });
  assert.equal((await mail.save(settings)).password, undefined);
  const rotation = { source: 'riot', expiresAt: Date.now() + 60_000, offers: [
    { skinId: 'prime', name: 'Vandal Prime' }, { skinId: 'oni', name: 'Phantom Oni' },
  ] };
  await mail.notify(accounts, first.id, rotation);
  assert.equal(delivered.length, 0);
  await mail.test(first);
  assert.match(delivered.pop().subject, /prueba/);
  await assert.rejects(mail.save({ ...settings, host: 'otro.example.test', password: '' }), { status: 400 });
  await mail.save({ ...settings, password: '', enabled: true });

  const reopened = await openMail(mailPath, transport);
  assert.equal(reopened.status().password, undefined);
  assert.equal(reopened.status().enabled, true);
  failing = true;
  await assert.rejects(reopened.notify(accounts, first.id, rotation), { status: 502 });
  assert.equal(accounts.get(first.id).alerts, undefined);
  failing = false;
  await Promise.all([reopened.notify(accounts, first.id, rotation), reopened.notify(accounts, first.id, rotation)]);
  await reopened.notify(await openAccounts(accountPath), first.id, rotation);
  await reopened.notify(accounts, second.id, rotation);
  assert.deepEqual(delivered.map(({ from, to }) => [from, to]), [
    ['umbrel@example.test', 'a@example.test'], ['umbrel@example.test', 'b@example.test'],
  ]);
  assert.match(delivered[0].text, /Vandal Prime/);
  assert.doesNotMatch(delivered[0].text, /Phantom Oni/);
  assert.match(delivered[1].text, /Phantom Oni/);

  // The night market has its own cycle: a favorite there is announced once,
  // with its discounted price, and does not repeat the daily alert.
  const withNight = { ...rotation, nightMarket: { expiresAt: Date.now() + 86_400_000, offers: [
    { skinId: 'prime', name: 'Vandal Prime', price: 1775, discountedPrice: 1065, discountPercent: 40 },
  ] } };
  await reopened.notify(accounts, first.id, withNight);
  await reopened.notify(accounts, first.id, withNight);
  assert.equal(delivered.length, 3);
  assert.match(delivered[2].subject, /mercado nocturno/);
  assert.match(delivered[2].text, /Vandal Prime · 1\.065 PV \(−40 %\)/);
  assert.doesNotMatch(delivered[2].text, /tienda diaria/);
});
