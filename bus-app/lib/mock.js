import { distanceMeters } from './tago.js';

const STOP_NAMES = ['동네 정류장', '우리집 앞', '시장입구', '초등학교앞', '주민센터', '공원앞'];
const ROUTES = [
  { route: '3412', type: '일반버스', period: 540, stopsPerMin: 0.6 },
  { route: '7016', type: '간선버스', period: 420, stopsPerMin: 0.5 },
  { route: '마을05', type: '마을버스', period: 780, stopsPerMin: 0.7 },
  { route: '9714', type: '광역버스', period: 1200, stopsPerMin: 0.4 },
];

function hash(str) {
  let h = 0;
  for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function createMockProvider({ now = () => Date.now() } = {}) {
  return {
    name: 'mock',
    async nearbyStops(lat, lng) {
      return STOP_NAMES.map((name, i) => {
        const angle = (i / STOP_NAMES.length) * Math.PI * 2;
        const meters = 80 + i * 90;
        const sLat = lat + (Math.sin(angle) * meters) / 111320;
        const sLng = lng + (Math.cos(angle) * meters) / (111320 * Math.cos((lat * Math.PI) / 180));
        return {
          id: `mock:${i}`,
          name,
          number: String(10000 + i * 137),
          lat: sLat,
          lng: sLng,
          distance: distanceMeters(lat, lng, sLat, sLng),
        };
      });
    },
    async arrivals(stopId) {
      const t = Math.floor(now() / 1000);
      const seed = hash(stopId);
      return ROUTES.filter((_, i) => (seed >> i) & 1 || i === 0)
        .map((r, i) => {
          const offset = (seed + i * 97) % r.period;
          const seconds = r.period - ((t + offset) % r.period);
          return {
            routeId: `mock-${r.route}`,
            route: r.route,
            type: r.type,
            seconds,
            stopsAway: Math.max(0, Math.round((seconds / 60) * r.stopsPerMin)),
          };
        })
        .sort((a, b) => a.seconds - b.seconds);
    },
  };
}
