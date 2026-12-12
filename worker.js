/**
 * LibreTV 点播 CORSAPI Worker。
 *
 * Cloudflare Worker Secret binding required: CORSAPI_KEY
 * Endpoints: GET /health, GET|HEAD /?url=<media>, GET|HEAD /m3u8?url=<playlist>
 */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Range, If-Range, If-None-Match, If-Modified-Since, Content-Type',
  'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, ETag, Last-Modified',
  'Access-Control-Max-Age': '600',
  'Cache-Control': 'no-store',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isAuthorized(request, url, secret) {
  const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] || '';
  const provided = bearer || url.searchParams.get('key') || '';
  if (provided.length !== secret.length) return false;
  let difference = 0;
  for (let i = 0; i < secret.length; i++) difference |= provided.charCodeAt(i) ^ secret.charCodeAt(i);
  return difference === 0;
}

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return parts[0] === 10 || parts[0] === 127 || (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 169 && parts[1] === 254);
}

function proxiedUrl(rawUrl, targetUrl, workerOrigin, queryKey) {
  const target = new URL(rawUrl, targetUrl);
  if (!['http:', 'https:'].includes(target.protocol)) return rawUrl;
  const path = /\.m3u8?$/i.test(target.pathname) ? '/m3u8' : '/';
  const proxy = new URL(path, workerOrigin);
  proxy.searchParams.set('url', target.toString());
  if (queryKey) proxy.searchParams.set('key', queryKey);
  return proxy.toString();
}

function rewritePlaylist(text, targetUrl, workerOrigin, queryKey) {
  return text.split(/\r?\n/).map((line) => {
    if (!line) return line;
    if (line.startsWith('#')) {
      return line.replace(/URI=(['"])(.*?)\1/gi, (_match, quote, uri) =>
        `URI=${quote}${proxiedUrl(uri, targetUrl, workerOrigin, queryKey)}${quote}`
      );
    }
    return proxiedUrl(line.trim(), targetUrl, workerOrigin, queryKey);
  }).join('\n');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (!env.CORSAPI_KEY) return json({ error: 'CORSAPI_KEY is not configured' }, 503);
    if (!isAuthorized(request, url, env.CORSAPI_KEY)) return json({ error: 'Unauthorized' }, 401);
    if (url.pathname === '/health') return json({ ok: true, authRequired: true });
    if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'Method not allowed' }, 405);

    const rawTarget = url.searchParams.get('url');
    if (!rawTarget) {
      return new Response('LibreTV CORSAPI Worker is ready. Use /health to test it.', {
        headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    let target;
    try {
      target = new URL(rawTarget);
    } catch {
      return json({ error: 'Invalid url parameter' }, 400);
    }
    if (!['http:', 'https:'].includes(target.protocol) || isPrivateHost(target.hostname) || target.origin === url.origin) {
      return json({ error: 'Target URL is not allowed' }, 403);
    }

    const upstreamHeaders = new Headers();
    for (const name of ['Range', 'If-Range', 'If-None-Match', 'If-Modified-Since']) {
      const value = request.headers.get(name);
      if (value) upstreamHeaders.set(name, value);
    }

    let upstream;
    try {
      upstream = await fetch(target, { method: request.method, headers: upstreamHeaders });
    } catch {
      return json({ error: 'Upstream request failed' }, 502);
    }

    const contentType = upstream.headers.get('Content-Type') || '';
    const isPlaylist = url.pathname === '/m3u8' || /mpegurl/i.test(contentType) || /\.m3u8?$/i.test(target.pathname);
    const headers = new Headers(CORS_HEADERS);
    for (const name of ['Accept-Ranges', 'Content-Range', 'Content-Length', 'ETag', 'Last-Modified', 'Cache-Control']) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (contentType) headers.set('Content-Type', contentType);

    if (!isPlaylist || !upstream.ok || request.method === 'HEAD') {
      return new Response(upstream.body, { status: upstream.status, headers });
    }

    const text = await upstream.text();
    const keyFromQuery = url.searchParams.get('key') || '';
    const rewritten = rewritePlaylist(text, target, url.origin, keyFromQuery);
    headers.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    headers.delete('Content-Length');
    return new Response(rewritten, { status: upstream.status, headers });
  },
};
