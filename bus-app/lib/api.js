import { getProvider } from './provider.js';
import { allowUpstream } from './limit.js';

const STOP_ID = /^[A-Za-z0-9_:-]{1,40}$/;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function tooMany() {
  return json(429, { error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
}

async function guarded(fn) {
  try {
    return await fn();
  } catch (err) {
    const message = String(err?.message ?? '').replace(/serviceKey=[^&\s]+/gi, 'serviceKey=redacted');
    console.error('bus api failure:', message);
    return json(502, { error: '버스 정보를 가져오지 못했습니다.' });
  }
}

export function info(provider = getProvider()) {
  return json(200, { provider: provider.name });
}

export function nearby(request, provider = getProvider(), limiter) {
  const params = new URL(request.url).searchParams;
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const valid =
    params.get('lat') !== null &&
    params.get('lng') !== null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180;
  if (!valid) return json(400, { error: 'lat, lng 값이 올바르지 않습니다.' });
  if (!allowUpstream('nearby', request, limiter)) return tooMany();
  return guarded(async () => json(200, { stops: await provider.nearbyStops(lat, lng) }));
}

export function arrivals(request, provider = getProvider(), limiter) {
  const stopId = new URL(request.url).searchParams.get('stop') ?? '';
  if (!STOP_ID.test(stopId)) return json(400, { error: 'stop 값이 올바르지 않습니다.' });
  if (!allowUpstream('arrivals', request, limiter)) return tooMany();
  return guarded(async () =>
    json(200, { stopId, updatedAt: Date.now(), arrivals: await provider.arrivals(stopId) }),
  );
}
