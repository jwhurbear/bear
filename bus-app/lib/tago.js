const BASE = 'https://apis.data.go.kr/1613000';

function toArray(items) {
  if (!items || items === '') return [];
  const item = items.item;
  if (!item) return [];
  return Array.isArray(item) ? item : [item];
}

function unwrap(json) {
  const header = json?.response?.header;
  if (header && header.resultCode !== '00') {
    throw new Error(`TAGO API error ${header.resultCode}: ${header.resultMsg}`);
  }
  return toArray(json?.response?.body?.items);
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

function normalizeStops(items, lat, lng) {
  return items
    .map((s) => ({
      id: `${s.citycode}:${s.nodeid}`,
      name: s.nodenm,
      number: s.nodeno ? String(s.nodeno) : '',
      lat: Number(s.gpslati),
      lng: Number(s.gpslong),
      distance: distanceMeters(lat, lng, Number(s.gpslati), Number(s.gpslong)),
    }))
    .sort((a, b) => a.distance - b.distance);
}

function normalizeArrivals(items) {
  return items
    .map((a) => ({
      routeId: a.routeid,
      route: String(a.routeno),
      type: a.routetp || '',
      seconds: Number(a.arrtime),
      stopsAway: Number(a.arrprevstationcnt),
    }))
    .sort((a, b) => a.seconds - b.seconds);
}

export function createTagoProvider({ serviceKey, fetchImpl = fetch }) {
  async function call(path, params) {
    const url = new URL(`${BASE}/${path}`);
    url.searchParams.set('serviceKey', serviceKey);
    url.searchParams.set('_type', 'json');
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`TAGO HTTP ${res.status}`);
    return res.json();
  }

  return {
    name: 'tago',
    async nearbyStops(lat, lng) {
      const json = await call('BusSttnInfoInqireService/getCrdntPrxmtSttnList', {
        gpsLati: lat,
        gpsLong: lng,
        numOfRows: 20,
        pageNo: 1,
      });
      return normalizeStops(unwrap(json), lat, lng);
    },
    async arrivals(stopId) {
      const [cityCode, nodeId] = stopId.split(':');
      const json = await call('ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList', {
        cityCode,
        nodeId,
        numOfRows: 30,
        pageNo: 1,
      });
      return normalizeArrivals(unwrap(json));
    },
  };
}

export { normalizeStops, normalizeArrivals, toArray, distanceMeters };
