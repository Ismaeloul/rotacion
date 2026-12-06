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
      const favorites = new Set(account.favorites);
      // Favorites in a list that were not announced yet in that list's cycle.
      const pending = (offers, expiresAt, record) => {
        const cycle = Math.round(expiresAt / 3_600_000);
        const sent = new Set(record?.cycle === cycle ? record.skinIds : []);
        const matches = new Map(offers.filter(({ skinId }) => favorites.has(skinId) && !sent.has(skinId))
          .map((offer) => [offer.skinId, offer]));
        return { cycle, matches };
      };
      const daily = pending(rotation.offers, rotation.expiresAt, account.alerts);
      const market = rotation.nightMarket;
      const night = market?.expiresAt > Date.now()
        ? pending(market.offers, market.expiresAt, account.nightAlerts) : { matches: new Map() };
      if (!daily.matches.size && !night.matches.size) return;

      const list = (offers, line) => [...offers.values()].map(line).join('\n');
      const price = (value) => `${new Intl.NumberFormat('es-ES', { useGrouping: 'always' }).format(value)} PV`;
      const sections = [];
      if (daily.matches.size) {
        sections.push(`Estas skins favoritas están en tu tienda diaria de VALORANT:\n\n${
          list(daily.matches, ({ name }) => `• ${name ?? 'Skin favorita'}`)}`);
      }
      if (night.matches.size) {
        sections.push(`Estas skins favoritas están en tu mercado nocturno:\n\n${
          list(night.matches, ({ name, price: full, discountedPrice, discountPercent }) => {
            const now = discountedPrice ?? full;
            const deal = now === null ? '' : ` · ${price(now)}${discountPercent ? ` (−${discountPercent} %)` : ''}`;
            return `• ${name ?? 'Skin favorita'}${deal}`;
          })}`);
      }
      const subject = !night.matches.size ? 'Rotación · Favoritas en tu tienda diaria'
        : daily.matches.size ? 'Rotación · Favoritas en tu tienda y en el mercado nocturno' : 'Rotación · Favoritas en tu mercado nocturno';
      pendingAlerts.add(id);
      try {
        await send(account.email, subject, `Hola, ${account.alias}. ${sections.join('\n\n')}`);
        if (daily.matches.size) await accounts.markAlerts(id, daily.cycle, [...daily.matches.keys()]);
        if (night.matches.size) await accounts.markAlerts(id, night.cycle, [...night.matches.keys()], 'nightAlerts');
      } finally {
        pendingAlerts.delete(id);
      }
    },
  };
}
