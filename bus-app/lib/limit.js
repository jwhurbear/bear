export function createLimiter({
  nearbyMax = 12,
  arrivalsMax = 40,
  globalMax = 60,
  windowMs = 60_000,
  maxClients = 2000,
  now = Date.now,
} = {}) {
  const buckets = new Map();
  let global = { start: 0, count: 0 };

  function allow(kind, client) {
    const t = now();
    if (t - global.start >= windowMs) global = { start: t, count: 0 };
    if (global.count >= globalMax) return false;
    const key = `${kind}:${client}`;
    const max = kind === 'nearby' ? nearbyMax : arrivalsMax;
    let bucket = buckets.get(key);
    if (!bucket || t - bucket.start >= windowMs) {
      bucket = { start: t, count: 0 };
      if (buckets.size >= maxClients) buckets.delete(buckets.keys().next().value);
      buckets.set(key, bucket);
    }
    if (bucket.count >= max) return false;
    bucket.count += 1;
    global.count += 1;
    return true;
  }

  return { allow };
}

const shared = createLimiter();

export function clientId(request) {
  const forwarded = request.headers?.get?.('x-forwarded-for') ?? '';
  const first = forwarded.split(',')[0].trim();
  if (first) return first.slice(0, 80);
  return 'anonymous';
}

export function allowUpstream(kind, request, limiter = shared) {
  return limiter.allow(kind, clientId(request));
}
