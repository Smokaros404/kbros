// Product photo handling.
// Uploads are checked by their first bytes (JPEG, PNG or WebP only), decoded
// and re-encoded by sharp, which strips metadata such as GPS location, and
// saved under a random name in two sizes.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ValidationError } from './validate.js';

sharp.cache(false);
sharp.concurrency(2);

export const IMAGE_ID_RE = /^[a-f0-9]{32}$/;
export const SIZES = [
  { suffix: 'sm', width: 480 },
  { suffix: 'lg', width: 1200 }
];
export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

export function sniffImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export const imageFile = (dir, id, suffix) => path.join(dir, `${id}-${suffix}.webp`);

export async function saveImage(buffer, dir) {
  const type = sniffImageType(buffer);
  if (!type) throw new ValidationError('image', 'Please upload a JPG, PNG or WebP photo.');

  const input = () => sharp(buffer, { limitInputPixels: 50_000_000, failOn: 'error', animated: false });
  let meta;
  try {
    meta = await input().metadata();
  } catch {
    throw new ValidationError('image', 'This photo could not be read. Try another one.');
  }
  if (meta.format !== type || !meta.width || !meta.height) {
    throw new ValidationError('image', 'This photo could not be read. Try another one.');
  }
  if (meta.width < 32 || meta.height < 32) throw new ValidationError('image', 'This photo is too small.');

  await fs.mkdir(dir, { recursive: true });
  const id = crypto.randomBytes(16).toString('hex');
  try {
    for (const { suffix, width } of SIZES) {
      const out = await input()
        .rotate() // apply the phone's orientation flag
        .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
      const file = imageFile(dir, id, suffix);
      await fs.writeFile(`${file}.tmp`, out, { flag: 'wx' });
      await fs.rename(`${file}.tmp`, file);
    }
  } catch (err) {
    await deleteImage(id, dir);
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('image', 'This photo could not be processed. Try another one.');
  }
  return id;
}

export async function deleteImage(id, dir) {
  if (typeof id !== 'string' || !IMAGE_ID_RE.test(id)) return;
  await Promise.all(SIZES.flatMap(({ suffix }) => [
    fs.rm(imageFile(dir, id, suffix), { force: true }),
    fs.rm(`${imageFile(dir, id, suffix)}.tmp`, { force: true })
  ]));
}

/** Remove files no product points to (left over after a crash, for example). */
export async function removeOrphans(dir, inUse, { olderThanMs = 60 * 60 * 1000 } = {}) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch {
    return 0;
  }
  const keep = new Set(inUse);
  let removed = 0;
  for (const name of names) {
    const m = /^([a-f0-9]{32})-(sm|lg)\.webp(\.tmp)?$/.exec(name);
    if (!m || (keep.has(m[1]) && !m[3])) continue;
    const file = path.join(dir, name);
    try {
      const st = await fs.stat(file);
      if (Date.now() - st.mtimeMs < olderThanMs) continue;
      await fs.rm(file, { force: true });
      removed++;
    } catch { /* already gone */ }
  }
  return removed;
}
