// Password hashing with scrypt (built into Node, memory-hard).
// Stored format: scrypt$N$r$p$salt$hash (salt and hash in base64).
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const N = 2 ** 15;
const R = 8;
const P = 1;
const KEYLEN = 32;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

const maxmem = (n, r) => 128 * n * r * 2 + 1024 * 1024;

// Same text on every device: "é" typed two different ways is one password.
const normalize = (password) => String(password).normalize('NFKC');

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(normalize(password), salt, KEYLEN, { N, r: R, p: P, maxmem: maxmem(N, R) });
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
  // Refuse odd parameters rather than letting a bad row burn CPU or memory.
  if (!Number.isInteger(n) || n < 2 ** 14 || n > 2 ** 20 || (n & (n - 1)) !== 0) return false;
  if (!Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 4) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (salt.length < 16 || expected.length < 16) return false;
  const key = await scrypt(normalize(password), salt, expected.length, { N: n, r, p, maxmem: maxmem(n, r) });
  return crypto.timingSafeEqual(key, expected);
}

// Used when the username does not exist, so a wrong username takes as long
// as a wrong password and does not reveal which usernames exist.
let dummyHash = null;
export async function getDummyHash() {
  if (!dummyHash) dummyHash = await hashPassword(crypto.randomBytes(16).toString('hex'));
  return dummyHash;
}

export function checkPasswordRules(password, username = '') {
  if (typeof password !== 'string') return 'Password is required.';
  const length = [...normalize(password)].length;
  if (length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`;
  if (length > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} characters.`;
  if (username && normalize(password).toLowerCase() === normalize(username).toLowerCase()) {
    return 'Password must not be the same as the username.';
  }
  if (/^(.)\1+$/u.test(password)) return 'Password must not be one character repeated.';
  return null;
}
