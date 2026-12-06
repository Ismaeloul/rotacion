// Sign-in with a QR code approved in Riot Mobile. The server asks Riot for the
// code, waits for the approval and saves the session; this page only shows the
// code and asks how it is going.
export function createQrLogin({ send }) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId('qr-login');
  const code = byId('qr-login-code');
  const app = byId('qr-login-app');
  const status = byId('qr-login-status');
  const again = byId('qr-login-again');
  const coarse = matchMedia('(pointer: coarse)');
  let session = null;
  let target = null;
  let settle = null;
  let timer = null;

  const say = (message, failed = false) => {
    status.textContent = message;
    status.dataset.error = String(failed);
  };

  function stop() {
    clearTimeout(timer);
    timer = null;
    if (session) void send('/api/qr', 'DELETE', { id: session.id }).catch(() => {});
    session = null;
  }

  function expired(message) {
    clearTimeout(timer);
    session = null;
    code.dataset.expired = 'true';
    app.hidden = true;
    again.hidden = false;
    say(message, true);
  }

  async function check(id) {
    if (!session || session.id !== id) return;
    try {
      const state = await fetch(`/api/qr?id=${encodeURIComponent(id)}`, { cache: 'no-store' }).then((response) => response.json());
      if (!session || session.id !== id) return;
      if (state.state === 'done') {
        session = null;
        const finished = settle;
        settle = null;
        dialog.close();
        finished?.(state);
        return;
      }
      if (state.state === 'error' || state.error) return expired(state.error ?? 'El código caducó. Genera otro.');
      if (state.state === 'saving') say('Aprobado. Guardando la sesión…');
    } catch { /* A dropped request: the next one tries again. */ }
    timer = setTimeout(() => void check(id), 2000);
  }

  async function begin() {
    stop();
    delete code.dataset.expired;
    code.replaceChildren();
    again.hidden = true;
    app.hidden = true;
    say('Pidiendo el código a Riot…');
    try {
      session = await send('/api/qr', 'POST', target);
    } catch (error) {
      return expired(error.message);
    }
    if (!dialog.open) return stop();
    // The SVG is drawn by the server's QR library: only shapes, no script.
    const svg = new DOMParser().parseFromString(session.svg, 'image/svg+xml').documentElement;
    svg.setAttribute('aria-hidden', 'true');
    code.replaceChildren(document.importNode(svg, true));
    // On the phone itself the code cannot be scanned: the link opens Riot Mobile.
    app.href = session.url;
    app.hidden = !coarse.matches;
    say('Esperando a que confirmes en Riot Mobile… El código dura unos minutos.');
    timer = setTimeout(() => void check(session.id), 2000);
  }

  again.addEventListener('click', () => void begin());
  byId('qr-login-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    stop();
    const finished = settle;
    settle = null;
    finished?.(null);
  });

  return {
    // Resolves with { profile, created } once the session is saved, or null if closed.
    open(next) {
      target = next;
      const result = new Promise((resolve) => { settle = resolve; });
      if (!dialog.open) dialog.showModal();
      void begin();
      return result;
    },
  };
}
