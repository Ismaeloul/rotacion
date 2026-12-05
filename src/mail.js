import { readFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { isEmail, writePrivateJson } from './accounts.js';
import { ShopError } from './store.js';

const empty = { host: '', port: 587, security: 'starttls', user: '', from: '', enabled: false };

function parseSettings(body, current) {
  const host = typeof body?.host === 'string' ? body.host.trim().toLowerCase() : '';
  const { port, security, enabled } = body ?? {};
  const user = typeof body?.user === 'string' ? body.user.trim() : '';
  const from = typeof body?.from === 'string' ? body.from.trim() : '';
  const unchangedLogin = host === current.host && port === current.port && security === current.security && user === current.user;
  const password = body?.password || (unchangedLogin ? current.password : '');
  if (!host || host.length > 253 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(host)) {
    throw new ShopError(400, 'Indica el nombre del servidor SMTP, sin protocolo ni puerto.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !['tls', 'starttls'].includes(security)) {
    throw new ShopError(400, 'Indica el puerto y el cifrado que proporciona tu buzón.');
  }
  if (!user || user.length > 254 || /[\p{Cc}]/u.test(user) || !isEmail(from)) {
    throw new ShopError(400, 'Indica el usuario SMTP y la dirección del remitente.');
  }
  if (typeof password !== 'string' || !password || password.length > 256 || /[\p{Cc}]/u.test(password)) {
    throw new ShopError(400, 'Introduce la contraseña de aplicación del buzón.');
  }
  return { host, port, security, user, from, password, enabled: enabled === true };
}

export async function openMail(path, createTransport = nodemailer.createTransport) {
  let settings = await readFile(path, 'utf8').then(JSON.parse).catch((error) => {
    if (error.code === 'ENOENT') return empty;
    throw error;
  });
  let writes = Promise.resolve();
  const pendingAlerts = new Set();

  function status() {
    const { password, ...fields } = settings;
    return { ...fields, configured: Boolean(password) };
  }

  async function send(to, subject, text) {
    if (!settings.password) throw new ShopError(409, 'Guarda primero la configuración SMTP.');
    if (!to || !isEmail(to)) throw new ShopError(400, 'Guarda un correo válido en el perfil destinatario.');
    const { host, port, security, user, password, from } = settings;
    const transport = createTransport({
      host, port, secure: security === 'tls', requireTLS: security === 'starttls',
      auth: { user, pass: password }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10_000,
      disableFileAccess: true, disableUrlAccess: true,
    });
    try {
      const result = await transport.sendMail({ from, to, subject, text });
      if (!result.accepted?.length) throw new Error('SMTP no aceptó al destinatario');
    } catch (error) {
      const message = error.code === 'EAUTH'
        ? 'El servidor SMTP rechazó las credenciales. Comprueba el usuario y la contraseña de aplicación.'
        : 'No se pudo enviar el correo. Comprueba el servidor, el puerto y el cifrado SMTP.';
      throw new ShopError(502, message);
    } finally {
      transport.close();
    }
  }

  return {
    status,
    save(body) {
      const operation = writes.then(async () => {
        const next = parseSettings(body, settings);
        await writePrivateJson(path, next);
        settings = next;
        return status();
      });
      writes = operation.catch(() => {});
      return operation;
    },
    async sessionExpired(account) {
      if (!settings.enabled || !account.email) return;
      await send(account.email, 'Rotación · Vuelve a conectar tu cuenta de Riot',
        `Hola, ${account.alias}. La sesión guardada de Riot caducó y Rotación ya no puede consultar tu tienda ni avisarte de tus favoritas.\n\nEntra en Cuentas y copia una cookie nueva para volver a activarla.`);
    },
    test: (account) => send(account.email, 'Rotación · Correo de prueba', `Hola, ${account.alias}. Este es un correo de prueba de tus avisos de VALORANT.`),
    async notify(accounts, id, rotation) {
      if (!settings.enabled || rotation.source !== 'riot' || rotation.expiresAt <= Date.now() || pendingAlerts.has(id)) return;
      const account = accounts.get(id);
      if (!account.email || !account.favorites?.length) return;
      const cycle = Math.round(rotation.expiresAt / 3_600_000);
      const favorites = new Set(account.favorites);
      const sent = new Set(account.alerts?.cycle === cycle ? account.alerts.skinIds : []);
      const matches = new Map(rotation.offers.filter(({ skinId }) => favorites.has(skinId) && !sent.has(skinId))
        .map(({ skinId, name }) => [skinId, name ?? 'Skin favorita']));
      if (!matches.size) return;
      pendingAlerts.add(id);
      try {
        const lines = [...matches.values()].map((name) => `• ${name}`);
        await send(account.email, 'Rotación · Favoritas en tu tienda diaria',
          `Hola, ${account.alias}. Estas skins favoritas están en tu tienda diaria de VALORANT:\n\n${lines.join('\n')}`);
        await accounts.markAlerts(id, cycle, [...matches.keys()]);
      } finally {
        pendingAlerts.delete(id);
      }
    },
  };
}
