// Downloads and other server routes (/records/…, /files/…, /exports/…),
// answered in the page. A link to one runs its handler and opens or
// saves what it returns; any other link to a path in the app is a
// navigation, since the page lives at one address and routes by #.
import type { AnyRouter } from '@tanstack/react-router';

type Handler = (ctx: { request: Request; params: Record<string, string> }) => Promise<Response> | Response;
type ServerRoute = { re: RegExp; keys: string[]; handlers: Record<string, Handler> };

const BASE = /^https?:/.test(location.origin) ? location.origin : 'https://ams.example';

export function installServerRoutes(router: AnyRouter) {
  const table: ServerRoute[] = [];
  for (const route of Object.values(router.routesById) as any[]) {
    const handlers = route.options?.server?.handlers as Record<string, Handler> | undefined;
    if (!handlers || !route.fullPath) continue;
    const keys: string[] = [];
    const pattern = String(route.fullPath).replace(/\/$/, '').split('/').map((seg: string) => {
      if (seg === '$') { keys.push('_splat'); return '(.*)'; }
      if (seg.startsWith('$')) { keys.push(seg.slice(1)); return '([^/]+)'; }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('/');
    table.push({ re: new RegExp('^' + pattern + '/?$'), keys, handlers });
  }

  const match = (path: string) => {
    for (const r of table) {
      const m = r.re.exec(path);
      if (m) return { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  };

  async function serve(href: string, init?: RequestInit): Promise<Response | null> {
    const url = new URL(href, BASE);
    const hit = match(url.pathname);
    const method = (init?.method ?? 'GET').toUpperCase();
    const handler = hit?.r.handlers[method];
    if (!hit || !handler) return null;
    return handler({ request: new Request(url.toString(), init), params: hit.params });
  }

  // fetch('/files/…') from the client.
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // The app's own address: a path, or the absolute URL the server code
    // builds from APP_URL (a webhook to the built-in receiver, say).
    const own = (href.startsWith('/') && !href.startsWith('//')) || href.startsWith(BASE + '/');
    if (own) {
      const req = input instanceof Request ? input : null;
      const res = await serve(href.startsWith(BASE) ? href.slice(BASE.length) : href,
        req ? { method: req.method, headers: req.headers, body: await req.text() } : init);
      if (res) return res;
    }
    return realFetch(input as any, init);
  };

  document.addEventListener('click', async (ev) => {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = (ev.target as Element | null)?.closest?.('a');
    const href = a?.getAttribute('href');
    // The router's own links carry the route after '#'; they are its to follow.
    if (!a || !href || !href.startsWith('/') || href.startsWith('//') || href.includes('#')) return;
    ev.preventDefault();
    const url = new URL(href, BASE);
    if (!match(url.pathname)) {
      router.navigate({ href: url.pathname + url.search + url.hash });
      return;
    }
    // Open the tab now, inside the click, or the browser blocks it.
    const wantsDownload = a.hasAttribute('download');
    const tab = wantsDownload ? null : window.open('', '_blank');
    try {
      const res = (await serve(href))!;
      const blob = await res.blob();
      if (!res.ok) { tab?.close(); alert(await blob.text()); return; }
      const name = a.getAttribute('download')
        || /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1] || 'download';
      const blobUrl = URL.createObjectURL(blob);
      if (tab && !/attachment/.test(res.headers.get('content-disposition') ?? '')) {
        tab.location.href = blobUrl;
      } else {
        tab?.close();
        const dl = document.createElement('a');
        dl.href = blobUrl; dl.download = name; document.body.appendChild(dl); dl.click(); dl.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (e) {
      tab?.close();
      alert('Could not open that here: ' + (e instanceof Error ? e.message : String(e)));
    }
  }, true);
}
