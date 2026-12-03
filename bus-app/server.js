import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arrivals, info, nearby } from './lib/api.js';
import { getProvider } from './lib/provider.js';

export { createRegionalProvider, pickProvider } from './lib/provider.js';

const PUBLIC_DIR = resolve(fileURLToPath(new URL('./public', import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const API = {
  '/api/info': (_request, provider) => info(provider),
  '/api/nearby': nearby,
  '/api/arrivals': arrivals,
};

async function sendResponse(res, response) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

export function createApp(provider = getProvider()) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        const handler = API[url.pathname];
        if (!handler) {
          res.writeHead(404, { 'content-type': MIME['.json'] }).end(JSON.stringify({ error: 'not found' }));
          return;
        }
        return await sendResponse(res, await handler(new Request(url), provider));
      }

      const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
      const file = normalize(join(PUBLIC_DIR, rel));
      if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + sep)) {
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
      console.error('server error:', err?.message);
      res.writeHead(500, { 'content-type': MIME['.json'] }).end(JSON.stringify({ error: 'server error' }));
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const provider = getProvider();
  createApp(provider).listen(port, '0.0.0.0', () => {
    console.log(`bus-app listening on http://0.0.0.0:${port} (provider: ${provider.name})`);
  });
}
