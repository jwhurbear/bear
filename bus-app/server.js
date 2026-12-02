import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTagoProvider } from './lib/tago.js';
import { createMockProvider } from './lib/mock.js';
import { createSeoulProvider, isInSeoul } from './lib/seoul.js';

const PUBLIC_DIR = resolve(fileURLToPath(new URL('./public', import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
};

export function createRegionalProvider({ serviceKey, fetchImpl }) {
  const seoul = createSeoulProvider({ serviceKey, fetchImpl });
  const tago = createTagoProvider({ serviceKey, fetchImpl });
  return {
    name: 'live',
    nearbyStops: (lat, lng) => (isInSeoul(lat, lng) ? seoul : tago).nearbyStops(lat, lng),
    arrivals: (stopId) => (stopId.startsWith('seoul:') ? seoul : tago).arrivals(stopId),
  };
}

export function pickProvider(env = process.env) {
  const key = env.DATA_GO_KR_KEY;
  if (key && env.BUS_MOCK !== '1') return createRegionalProvider({ serviceKey: key });
  return createMockProvider();
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function createApp(provider = pickProvider()) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/info') {
        return sendJson(res, 200, { provider: provider.name });
      }
      if (url.pathname === '/api/stops/nearby') {
        const lat = Number(url.searchParams.get('lat'));
        const lng = Number(url.searchParams.get('lng'));
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
          return sendJson(res, 400, { error: 'lat, lng 값이 올바르지 않습니다.' });
        }
        return sendJson(res, 200, { stops: await provider.nearbyStops(lat, lng) });
      }
      const m = url.pathname.match(/^\/api\/stops\/([^/]+)\/arrivals$/);
      if (m) {
        const stopId = decodeURIComponent(m[1]);
        return sendJson(res, 200, {
          stopId,
          updatedAt: Date.now(),
          arrivals: await provider.arrivals(stopId),
        });
      }
      if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });

      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = normalize(join(PUBLIC_DIR, rel));
      if (!file.startsWith(PUBLIC_DIR)) {
        res.writeHead(403).end();
        return;
      }
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      console.error(err);
      sendJson(res, 502, { error: '버스 정보를 가져오지 못했습니다.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const provider = pickProvider();
  createApp(provider).listen(port, '0.0.0.0', () => {
    console.log(`bus-app listening on http://0.0.0.0:${port} (provider: ${provider.name})`);
  });
}
