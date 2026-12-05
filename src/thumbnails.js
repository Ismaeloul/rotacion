import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ShopError } from './store.js';

const maxImageBytes = 44 * 1024 * 1024;

async function resizePoster(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000), redirect: 'error' });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxImageBytes) {
      await response.body?.cancel();
      throw new Error('Imagen fuera de los límites');
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > maxImageBytes) throw new Error('Imagen fuera de los límites');
      chunks.push(chunk);
    }
    return await sharp(Buffer.concat(chunks, length), { limitInputPixels: 40_000_000 })
      .resize(480, 270, { fit: 'cover' })
      .webp({ quality: 77 })
      .toBuffer();
  } catch {
    throw new ShopError(502, 'No se pudo preparar la portada del pack.');
  }
}

export function thumbnailReader(directory) {
  const pending = new Map();
  // Limit simultaneous downloads and decodes of full-size source art.
  const slots = [Promise.resolve(), Promise.resolve()];
  let slot = 0;

  return async (id, url) => {
    const signature = createHash('sha256').update(url).digest('hex').slice(0, 12);
    const path = join(directory, `${id}-${signature}.webp`);
    const cached = await readFile(path).catch(() => undefined);
    if (cached) return cached;
    if (pending.has(path)) return pending.get(path);

    const job = slots[slot].then(async () => {
      const image = await resizePoster(url);
      const temp = `${path}.${randomUUID()}.tmp`;
      try {
        await mkdir(directory, { recursive: true });
        await writeFile(temp, image, { flag: 'wx' });
        await rename(temp, path);
      } catch {
        await unlink(temp).catch(() => {});
      }
      return image;
    }).finally(() => pending.delete(path));
    slots[slot] = job.catch(() => {});
    slot = (slot + 1) % slots.length;
    pending.set(path, job);
    return job;
  };
}
