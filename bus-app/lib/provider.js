import { createTagoProvider } from './tago.js';
import { createSeoulProvider, isInSeoul } from './seoul.js';
import { createMockProvider } from './mock.js';

export function createRegionalProvider({ serviceKey, fetchImpl }) {
  const seoul = createSeoulProvider({ serviceKey, fetchImpl });
  const tago = createTagoProvider({ serviceKey, fetchImpl });
  return {
    name: 'live',
    nearbyStops: (lat, lng) => (isInSeoul(lat, lng) ? seoul : tago).nearbyStops(lat, lng),
    arrivals: (stopId) => (stopId.startsWith('seoul:') ? seoul : tago).arrivals(stopId),
  };
}

export function withCache(provider, { nearbyTtl = 60_000, arrivalsTtl = 10_000, maxEntries = 500, now = Date.now } = {}) {
  const store = new Map();

  async function cached(key, ttl, load) {
    const hit = store.get(key);
    if (hit && hit.expires > now()) return hit.value;
    const value = await load();
    if (store.size >= maxEntries) store.delete(store.keys().next().value);
    store.set(key, { value, expires: now() + ttl });
    return value;
  }

  return {
    name: provider.name,
    nearbyStops: (lat, lng) =>
      cached(`n:${lat.toFixed(4)},${lng.toFixed(4)}`, nearbyTtl, () => provider.nearbyStops(lat, lng)),
    arrivals: (stopId) => cached(`a:${stopId}`, arrivalsTtl, () => provider.arrivals(stopId)),
  };
}

export function pickProvider(env = process.env) {
  const key = env.DATA_GO_KR_KEY;
  if (key && env.BUS_MOCK !== '1') return withCache(createRegionalProvider({ serviceKey: key }));
  return createMockProvider();
}

let shared;
export function getProvider() {
  shared ??= pickProvider();
  return shared;
}
