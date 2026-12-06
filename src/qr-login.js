import { randomBytes } from 'node:crypto';
import { startQrLogin } from './riot-qr.js';
import { ShopError } from './store.js';

// One QR sign-in at a time. `complete(target, jar)` saves the session once the
// person approves it in Riot Mobile; the page asks for the state every few seconds.
export function createQrLogin({ complete }) {
  let current = null;

  function find(id) {
    if (!current || typeof id !== 'string' || id !== current.id) throw new ShopError(404, 'Ese código QR ya no está activo. Genera otro.');
    return current;
  }

  return {
    async start(target) {
      current?.login.stop();
      const login = await startQrLogin();
      const entry = { id: randomBytes(18).toString('base64url'), login, state: { state: 'waiting' } };
      current = entry;
      login.wait()
        .then(async (jar) => {
          entry.state = { state: 'saving' };
          entry.state = { state: 'done', ...await complete(target, jar) };
        })
        .catch((error) => {
          entry.state = { state: 'error', error: error instanceof ShopError ? error.message : 'No se pudo guardar la sesión.' };
        });
      return { id: entry.id, url: login.url, svg: login.svg };
    },

    status(id) {
      const entry = find(id);
      if (entry.state.state === 'done' || entry.state.state === 'error') current = null;
      return entry.state;
    },

    stop(id) {
      if (current && current.id === id) {
        current.login.stop();
        current = null;
      }
    },
  };
}
