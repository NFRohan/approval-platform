// createServerFn, run in the page. The real build turns a server
// function into a network call; here the handler is the call. Input
// goes through the same validator, and the result through a JSON-like
// copy, so nothing the client holds is shared with the "server".

type Validator = ((v: unknown) => unknown) | { parse: (v: unknown) => unknown } | null;

function copy<T>(v: T): T {
  if (v === undefined || v === null || typeof v !== 'object') return v;
  if (v instanceof Response || v instanceof Blob) return v;
  try { return structuredClone(v); } catch { return v; }
}

export function createServerFn(_opts?: { method?: string }) {
  let validator: Validator = null;
  const builder = {
    inputValidator(v: Validator) { validator = v; return builder; },
    validator(v: Validator) { validator = v; return builder; },
    middleware() { return builder; },
    handler<A, R>(fn: (ctx: { data: A; context: Record<string, unknown> }) => Promise<R> | R) {
      return async (arg?: { data?: A }) => {
        let data = copy(arg?.data) as unknown;
        if (validator) data = typeof validator === 'function' ? await validator(data) : validator.parse(data);
        return copy(await fn({ data: data as A, context: {} }));
      };
    },
  };
  return builder;
}

export function createMiddleware() {
  const m = { server: () => m, client: () => m, validator: () => m, inputValidator: () => m };
  return m;
}

export const useServerFn = <T,>(fn: T) => fn;
