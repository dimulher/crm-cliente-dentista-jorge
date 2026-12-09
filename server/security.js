import { randomBytes, scryptSync, timingSafeEqual, createHash, randomInt } from 'node:crypto';

export function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function checkPassword(password, stored) {
  const [salt, key] = String(stored).split(':');
  if (!salt || !key) return false;
  const expected = Buffer.from(key, 'hex');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), expected.length), expected);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const randomText = (size) =>
  Array.from({ length: size }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export function referralCode(name) {
  const slug = name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .slice(0, 2)
    .join('-')
    .slice(0, 30);
  return `${slug || 'amigo'}-${randomText(4)}`;
}

const buckets = new Map();
/** Limite simples em memória: devolve false quando passa de `max` na janela. */
export function allow(key, max, windowMs, now = Date.now()) {
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  // Teto de memória: descarta as chaves mais antigas.
  if (!buckets.has(key) && buckets.size >= 5000) buckets.delete(buckets.keys().next().value);
  buckets.set(key, hits);
  return true;
}
export const resetLimits = () => buckets.clear();
