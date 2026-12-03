import { distanceMeters } from './tago.js';

const BASE = 'http://ws.bus.go.kr/api/rest';

export const SEOUL_BOUNDS = { minLat: 37.41, maxLat: 37.72, minLng: 126.76, maxLng: 127.19 };

export function isInSeoul(lat, lng) {
  const b = SEOUL_BOUNDS;
  return lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
}

const ROUTE_TYPES = {
  1: '공항버스',
  2: '마을버스',
  3: '간선버스',
  4: '지선버스',
  5: '순환버스',
  6: '광역버스',
  7: '인천버스',
  8: '경기버스',
  9: '폐지노선',
  10: '관광버스',
  13: '동행버스',
  14: '한강버스',
  15: '심야버스',
  0: '공용버스',
};

function unwrap(json) {
  const header = json?.msgHeader;
  const code = String(header?.headerCd ?? '');
  if (code === '4') return [];
  if (code !== '0') {
    throw new Error(`Seoul bus API error ${code}: ${header?.headerMsg ?? 'unknown'}`);
  }
  const list = json?.msgBody?.itemList;
  if (!list) return [];
  return Array.isArray(list) ? list : [list];
}

// 응답 필드(gps/pos/tm)마다 좌표계가 달라, WGS84 범위에 들어오는 첫 쌍을 사용한다.
function pickCoords(s) {
  for (const [x, y] of [['gpsX', 'gpsY'], ['posX', 'posY'], ['tmX', 'tmY']]) {
    const lng = Number(s[x]);
    const lat = Number(s[y]);
    if (lat > 30 && lat < 40 && lng > 120 && lng < 135) return { lat, lng };
  }
  return { lat: NaN, lng: NaN };
}

export function normalizeSeoulStops(items, lat, lng) {
  return items
    .filter((s) => s.arsId && s.arsId !== '0' && s.arsId !== '00000')
    .map((s) => {
      const { lat: sLat, lng: sLng } = pickCoords(s);
      return {
        id: `seoul:${s.arsId}`,
        name: s.stationNm,
        number: String(s.arsId),
        lat: sLat,
        lng: sLng,
        distance: s.dist !== undefined ? Math.round(Number(s.dist)) : distanceMeters(lat, lng, sLat, sLng),
      };
    })
    .sort((a, b) => a.distance - b.distance);
}

function stopsAwayFromMessage(msg) {
  if (!msg) return null;
  if (msg.includes('곧 도착')) return 0;
  const m = msg.match(/\[(\d+)번째 전\]/);
  return m ? Number(m[1]) : null;
}

function isRunning(msg) {
  return !!msg && !/운행종료|출발대기|운행대기/.test(msg);
}

// rtNm은 DB 관리용 이름이다. 승객에게 보이는 이름은 busRouteAbrv이고, 마을버스처럼 비어 있으면 rtNm을 쓴다.
function routeLabel(item) {
  const guidance = String(item.busRouteAbrv ?? '').trim();
  if (guidance) return guidance;
  return String(item.rtNm ?? '').trim();
}

export function normalizeSeoulArrivals(items) {
  const out = items.map((a) => {
    const running = isRunning(a.arrmsg1);
    const seconds = running ? Number(a.traTime1) : null;
    const next = isRunning(a.arrmsg2) && Number(a.traTime2) > 0 ? Number(a.traTime2) : null;
    return {
      routeId: a.busRouteId,
      route: routeLabel(a),
      type: ROUTE_TYPES[a.routeType] || '',
      seconds: Number.isFinite(seconds) ? seconds : null,
      stopsAway: running ? stopsAwayFromMessage(a.arrmsg1) : null,
      nextSeconds: next,
      message: running ? '' : a.arrmsg1,
    };
  });
  return out.sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity));
}

export function createSeoulProvider({ serviceKey, fetchImpl = fetch }) {
  async function call(path, params) {
    const query = new URLSearchParams({ resultType: 'json', ...params });
    // 공공데이터포털 인증키는 이미 인코딩된 형태일 수 있어 직접 이어 붙인다.
    const key = /%[0-9A-Fa-f]{2}/.test(serviceKey) ? serviceKey : encodeURIComponent(serviceKey);
    let res;
    try {
      // 이 API는 serviceKey 쿼리와 HTTP만 받는다. 리다이렉트를 따라가면 키가 다른 주소로 넘어간다.
      res = await fetchImpl(`${BASE}/${path}?serviceKey=${key}&${query}`, { redirect: 'manual' });
    } catch {
      throw new Error('Seoul bus API request failed');
    }
    if (res.status >= 300 && res.status < 400) throw new Error('Seoul bus API redirect refused');
    if (!res.ok) throw new Error(`Seoul bus API HTTP ${res.status}`);
    return res.json();
  }

  return {
    name: 'seoul',
    async nearbyStops(lat, lng) {
      const json = await call('stationinfo/getStationByPos', {
        tmX: lng,
        tmY: lat,
        radius: 500,
      });
      return normalizeSeoulStops(unwrap(json), lat, lng).slice(0, 20);
    },
    async arrivals(stopId) {
      const arsId = stopId.replace(/^seoul:/, '');
      const json = await call('stationinfo/getStationByUid', { arsId });
      return normalizeSeoulArrivals(unwrap(json));
    },
  };
}
