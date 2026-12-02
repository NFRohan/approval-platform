// node:util's promisify, for scrypt.
export function promisify(fn: (...a: any[]) => void) {
  return (...args: any[]) => new Promise((res, rej) => fn(...args, (e: Error | null, v: unknown) => (e ? rej(e) : res(v))));
}
export default { promisify };
