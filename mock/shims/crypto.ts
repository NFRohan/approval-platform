// What the server code takes from node:crypto, in the browser. Hashes
// and HMAC are real (they key attachment checksums and API keys); the
// password hash is real too, so the account screens work. Ciphers are
// for sealed secrets of integrations the mock does not connect to.
import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha256';
import { sha1 } from '@noble/hashes/sha1';
import { sha512 } from '@noble/hashes/sha512';
import { hmac } from '@noble/hashes/hmac';
import { scrypt as nobleScrypt } from '@noble/hashes/scrypt';

const ALGS: Record<string, any> = { sha256, sha1, sha512 };
const bytes = (d: unknown, enc?: string): Uint8Array =>
  typeof d === 'string' ? Buffer.from(d, (enc as BufferEncoding) ?? 'utf8') : (d as Uint8Array);
const out = (u: Uint8Array, enc?: string) => (enc ? Buffer.from(u).toString(enc as BufferEncoding) : Buffer.from(u));

export function randomBytes(n: number) {
  const b = Buffer.alloc(n);
  crypto.getRandomValues(b);
  return b;
}
export const randomUUID = () => crypto.randomUUID();

export function createHash(alg: string) {
  const h = ALGS[alg.toLowerCase()].create();
  const api = { update(d: unknown, enc?: string) { h.update(bytes(d, enc)); return api; }, digest: (enc?: string) => out(h.digest(), enc) };
  return api;
}
export function createHmac(alg: string, key: unknown) {
  const h = hmac.create(ALGS[alg.toLowerCase()], bytes(key));
  const api = { update(d: unknown, enc?: string) { h.update(bytes(d, enc)); return api; }, digest: (enc?: string) => out(h.digest(), enc) };
  return api;
}
export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
export function scrypt(pw: unknown, salt: unknown, keylen: number, cb: (e: Error | null, k?: Buffer) => void) {
  try { cb(null, Buffer.from(nobleScrypt(bytes(pw), bytes(salt), { N: 16384, r: 8, p: 1, dkLen: keylen }))); } catch (e) { cb(e as Error); }
}
function unavailable(): never { throw new Error('Not available in the mock'); }
export const createCipheriv = unavailable;
export const createDecipheriv = unavailable;
export default { randomBytes, randomUUID, createHash, createHmac, timingSafeEqual, scrypt, createCipheriv, createDecipheriv };
