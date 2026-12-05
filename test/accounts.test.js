import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { accountFields, openAccounts } from '../src/accounts.js';

const firstKey = 'a'.repeat(64);
const secondKey = 'b'.repeat(64);

test('gestiona y conserva varias cuentas y sus rotaciones por separado', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'rotacion-accounts-'));
  const path = join(directory, 'accounts.json');
  t.after(async () => {
    await rm(path, { force: true });
    await rmdir(directory);
  });

  const store = await openAccounts(path);
  const [first, second] = await Promise.all([
    store.link(firstKey, accountFields({ alias: 'Primera', region: 'eu', email: 'primera@example.test' })),
    store.link(secondKey, accountFields({ alias: 'Segunda', region: 'na', email: 'segunda@example.test' })),
  ]);
  assert.notEqual(first.id, second.id);
  assert.equal(first.riotKey, undefined);
  await assert.rejects(store.link(firstKey, { alias: 'Duplicada', region: 'eu', email: '' }), { status: 409 });

  const rotation = { region: 'eu', fetchedAt: 1234, offers: [{ name: 'Skin de ejemplo' }] };
  await store.saveRotation(first.id, rotation);
  await assert.rejects(store.saveRotation(second.id, rotation), { status: 409 });
  await store.update(second.id, accountFields({ alias: 'Segunda editada', region: 'na', email: 'nuevo@example.test' }));

  const reopened = await openAccounts(path);
  assert.deepEqual(reopened.get(first.id).rotation, rotation);
  assert.equal(reopened.get(second.id).rotation, null);
  assert.deepEqual(reopened.list(), [
    { ...first, lastCheckedAt: 1234 },
    { ...second, alias: 'Segunda editada', email: 'nuevo@example.test' },
  ]);

  const skinId = 'c9678d8c-4327-f397-b0ec-dca3c3d6fb15';
  await reopened.setFavorite(first.id, skinId, true);
  await reopened.setFavorite(first.id, skinId, true);
  assert.deepEqual((await openAccounts(path)).list().map((entry) => entry.favorites), [[skinId], []]);
  await reopened.setFavorite(first.id, skinId, false);
  assert.deepEqual(reopened.list().map((entry) => entry.favorites), [[], []]);

  await reopened.update(first.id, accountFields({ alias: 'Primera', region: 'ap', email: '' }));
  assert.equal(reopened.get(first.id).rotation, null);
});

test('rechaza destinatarios múltiples y permite dejar el correo vacío', () => {
  const fields = { alias: '  Cuenta de prueba  ', region: 'eu' };
  assert.deepEqual(accountFields(fields), { alias: 'Cuenta de prueba', region: 'eu', email: '' });
  assert.throws(() => accountFields({ ...fields, email: 'uno@example.test,dos@example.test' }), { status: 400 });
  assert.throws(() => accountFields({ ...fields, region: 'invalid' }), { status: 400 });
});
