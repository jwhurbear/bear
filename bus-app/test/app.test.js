import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createApp } from '../dev-server.js';
import { createTagoProvider, normalizeArrivals, normalizeStops, toArray } from '../lib/tago.js';
import { createMockProvider } from '../lib/mock.js';

function tagoResponse(items) {
  return { response: { header: { resultCode: '00', resultMsg: 'OK' }, body: { items } } };
}

test('toArray handles empty, single and multiple items', () => {
  assert.deepEqual(toArray(''), []);
  assert.deepEqual(toArray(undefined), []);
  assert.deepEqual(toArray({ item: { a: 1 } }), [{ a: 1 }]);
  assert.deepEqual(toArray({ item: [{ a: 1 }, { a: 2 }] }), [{ a: 1 }, { a: 2 }]);
});

test('normalizeStops sorts by distance and builds composite id', () => {
  const stops = normalizeStops(
    [
      { citycode: 25, nodeid: 'DJB1', nodenm: '먼곳', nodeno: 2, gpslati: 36.36, gpslong: 127.36 },
      { citycode: 25, nodeid: 'DJB2', nodenm: '가까운곳', nodeno: 1, gpslati: 36.3501, gpslong: 127.3501 },
    ],
    36.35,
    127.35,
  );
  assert.equal(stops[0].name, '가까운곳');
  assert.equal(stops[0].id, '25:DJB2');
  assert.ok(stops[0].distance < stops[1].distance);
});

test('normalizeArrivals sorts by arrival time', () => {
  const list = normalizeArrivals([
    { routeid: 'a', routeno: 5, routetp: '일반', arrtime: 600, arrprevstationcnt: 6 },
    { routeid: 'b', routeno: 9, routetp: '급행', arrtime: 120, arrprevstationcnt: 2 },
  ]);
  assert.deepEqual(list.map((a) => a.route), ['9', '5']);
  assert.equal(list[0].stopsAway, 2);
});

test('tago provider calls the right endpoints with the service key', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(new URL(url));
    const isStops = url.pathname.includes('getCrdntPrxmtSttnList');
    return {
      ok: true,
      json: async () =>
        isStops
          ? tagoResponse({ item: { citycode: 25, nodeid: 'X1', nodenm: '테스트', nodeno: 1, gpslati: 36.35, gpslong: 127.35 } })
          : tagoResponse(''),
    };
  };
  const p = createTagoProvider({ serviceKey: 'KEY', fetchImpl });
  const stops = await p.nearbyStops(36.35, 127.35);
  assert.equal(stops.length, 1);
  const arrivals = await p.arrivals('25:X1');
  assert.deepEqual(arrivals, []);
  assert.equal(calls[0].searchParams.get('serviceKey'), 'KEY');
  assert.equal(calls[0].searchParams.get('gpsLati'), '36.35');
  assert.equal(calls[1].searchParams.get('cityCode'), '25');
  assert.equal(calls[1].searchParams.get('nodeId'), 'X1');
});

test('tago provider surfaces API errors', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({ response: { header: { resultCode: '30', resultMsg: 'SERVICE KEY IS NOT REGISTERED' } } }),
  });
  const p = createTagoProvider({ serviceKey: 'bad', fetchImpl });
  await assert.rejects(() => p.nearbyStops(1, 1), /SERVICE KEY IS NOT REGISTERED/);
});

test('mock arrivals count down as time passes', async () => {
  let now = 1_700_000_000_000;
  const p = createMockProvider({ now: () => now });
  const first = await p.arrivals('mock:0');
  now += 30_000;
  const later = await p.arrivals('mock:0');
  const a = first.find((x) => x.seconds > 60);
  const b = later.find((x) => x.route === a.route);
  assert.equal(b.seconds, a.seconds - 30);
});

function rawHttp(port, payload) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(port), '127.0.0.1', () => socket.end(payload));
    const chunks = [];
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('end', () => resolve(Buffer.concat(chunks).toString()));
  });
}

async function withServer(fn) {
  const server = createApp(createMockProvider());
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('HTTP API: nearby stops, arrivals, validation, static files', async () => {
  await withServer(async (base) => {
    const nearby = await (await fetch(`${base}/api/nearby?lat=37.5&lng=127.0`)).json();
    assert.ok(nearby.stops.length > 0);
    assert.ok(nearby.stops[0].id.startsWith('mock:'));

    const arr = await (await fetch(`${base}/api/arrivals?stop=${encodeURIComponent(nearby.stops[0].id)}`)).json();
    assert.ok(arr.arrivals.length > 0);
    assert.equal(typeof arr.arrivals[0].seconds, 'number');

    const bad = await fetch(`${base}/api/nearby?lat=abc&lng=1`);
    assert.equal(bad.status, 400);

    const html = await fetch(`${base}/`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /동네버스/);

    assert.equal((await fetch(`${base}/api/info`)).status, 200);
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
    assert.equal((await fetch(`${base}/api/arrivals?stop=${encodeURIComponent('a b;c')}`)).status, 400);
    assert.equal((await fetch(`${base}/api/arrivals`)).status, 400);
    assert.equal((await fetch(`${base}/icon-192.png`)).headers.get('content-type'), 'image/png');
    const profile = await fetch(`${base}/api/dongnebus.mobileconfig`);
    assert.equal(profile.status, 200);
    assert.match(profile.headers.get('content-type'), /application\/x-apple-aspen-config/);
    assert.match(profile.headers.get('content-disposition'), /filename\*=UTF-8''%EB%8F%99%EB%84%A4%EB%B2%84%EC%8A%A4\.mobileconfig/);
    const profileXml = await profile.text();
    assert.match(profileXml, /com\.apple\.webClip\.managed/);
    assert.match(profileXml, new RegExp(`<string>${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/</string>`));
    assert.match(await (await fetch(`${base}/`)).text(), /아이폰 설치 파일/);
    const port = new URL(base).port;
    const injected = await rawHttp(port, `GET //evil.example/api/dongnebus.mobileconfig HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`);
    assert.match(injected, /^HTTP\/1\.1 400/);
    assert.doesNotMatch(injected, /evil\.example/);
    assert.equal((await fetch(`${base}/nope.txt`)).status, 404);
    assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status, 404);
  });
});

test('ios profile keeps only the site origin and rejects other urls', async () => {
  const { iosWebClipProfile } = await import('../lib/ios-profile.js');
  const xml = iosWebClipProfile({ url: 'https://bus.example/path?lat=1', icon: Buffer.from('png') });
  assert.match(xml, /<string>https:\/\/bus\.example\/<\/string>/);
  assert.doesNotMatch(xml, /lat=1/);
  assert.match(xml, /<key>FullScreen<\/key>\s*<true\/>/);
  assert.throws(() => iosWebClipProfile({ url: 'javascript:alert(1)', icon: Buffer.from('x') }));
  assert.throws(() => iosWebClipProfile({ url: 'not a url', icon: Buffer.from('x') }));
});

const seoulOk = (itemList) => ({ msgHeader: { headerCd: '0', headerMsg: '정상적으로 처리되었습니다.' }, msgBody: { itemList } });

test('seoul: isInSeoul covers Gireum-dong but not Busan', async () => {
  const { isInSeoul } = await import('../lib/seoul.js');
  assert.equal(isInSeoul(37.6032, 127.0254), true);
  assert.equal(isInSeoul(35.1796, 129.0756), false);
});

test('seoul: stops are normalized, ars-less stops dropped, sorted by distance', async () => {
  const { normalizeSeoulStops } = await import('../lib/seoul.js');
  const stops = normalizeSeoulStops(
    [
      { arsId: '06119', stationNm: '길음역', gpsX: '127.0254', gpsY: '37.6032', dist: '250' },
      { arsId: '06120', stationNm: '길음뉴타운', posX: '127.0260', posY: '37.6040', dist: '90' },
      { arsId: '0', stationNm: '번호없음', gpsX: '127.0', gpsY: '37.6', dist: '10' },
    ],
    37.6035,
    127.0255,
  );
  assert.deepEqual(stops.map((s) => s.name), ['길음뉴타운', '길음역']);
  assert.equal(stops[0].id, 'seoul:06120');
  assert.equal(stops[1].distance, 250);
});

test('seoul: arrivals parse seconds, stops away, next bus and non-running messages', async () => {
  const { normalizeSeoulArrivals } = await import('../lib/seoul.js');
  const list = normalizeSeoulArrivals([
    { rtNm: '1111', busRouteId: '1', routeType: '4', arrmsg1: '운행종료', arrmsg2: '운행종료', traTime1: '0', traTime2: '0' },
    { rtNm: '성북02', busRouteId: '2', routeType: '2', arrmsg1: '5분10초후[3번째 전]', arrmsg2: '12분5초후[7번째 전]', traTime1: '310', traTime2: '725' },
    { rtNm: '143', busRouteId: '3', routeType: '3', arrmsg1: '곧 도착', arrmsg2: '8분후[4번째 전]', traTime1: '30', traTime2: '480' },
  ]);
  assert.deepEqual(list.map((a) => a.route), ['143', '성북02', '1111']);
  assert.equal(list[0].stopsAway, 0);
  assert.equal(list[0].type, '간선버스');
  assert.equal(list[1].seconds, 310);
  assert.equal(list[1].stopsAway, 3);
  assert.equal(list[1].nextSeconds, 725);
  assert.equal(list[2].seconds, null);
  assert.equal(list[2].message, '운행종료');
});

test('seoul: passenger route name and extended route types', async () => {
  const { normalizeSeoulArrivals } = await import('../lib/seoul.js');
  const list = normalizeSeoulArrivals([
    { rtNm: '110A고려대', busRouteAbrv: '110A', busRouteId: '4', routeType: '3', arrmsg1: '2분후[1번째 전]', arrmsg2: '운행종료', traTime1: '120', traTime2: '0' },
    { rtNm: '새벽A160', busRouteAbrv: '  ', busRouteId: '6', routeType: '10', arrmsg1: '운행종료', arrmsg2: '운행종료', traTime1: '0', traTime2: '0' },
    { rtNm: 'N15', busRouteAbrv: 'N15', busRouteId: '5', routeType: '15', arrmsg1: '3분후[0번째 전]', arrmsg2: '운행종료', traTime1: '180', traTime2: '0' },
    { rtNm: '한강01', busRouteId: '7', routeType: 14, arrmsg1: '곧 도착', arrmsg2: '운행종료', traTime1: '20', traTime2: '0' },
    { rtNm: '동행1', busRouteAbrv: '동행1', busRouteId: '8', routeType: '13', arrmsg1: '운행종료', arrmsg2: '운행종료', traTime1: '0', traTime2: '0' },
  ]);
  const byRoute = Object.fromEntries(list.map((a) => [a.route, a]));
  assert.equal(byRoute['110A'].type, '간선버스');
  assert.equal(byRoute['110A'].stopsAway, 1);
  assert.equal(byRoute['110A'].nextSeconds, null);
  assert.equal(byRoute['새벽A160'].type, '관광버스');
  assert.equal(byRoute['N15'].type, '심야버스');
  assert.equal(byRoute['N15'].stopsAway, 0);
  assert.equal(byRoute['한강01'].type, '한강버스');
  assert.equal(byRoute['동행1'].type, '동행버스');
});

test('seoul provider hits ws.bus.go.kr with the key, handles empty result and API errors', async () => {
  const { createSeoulProvider } = await import('../lib/seoul.js');
  const calls = [];
  const responses = [
    seoulOk({ arsId: '06119', stationNm: '길음역', gpsX: '127.0254', gpsY: '37.6032', dist: '10' }),
    { msgHeader: { headerCd: '4', headerMsg: '결과가 없습니다.' } },
    { msgHeader: { headerCd: '30', headerMsg: 'SERVICE KEY IS NOT REGISTERED ERROR.' } },
  ];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), redirect: init?.redirect });
    return { ok: true, json: async () => responses.shift() };
  };
  const p = createSeoulProvider({ serviceKey: 'a+b/c==', fetchImpl });
  const stops = await p.nearbyStops(37.6035, 127.0255);
  assert.equal(stops.length, 1);
  assert.deepEqual(await p.arrivals('seoul:06119'), []);
  await assert.rejects(() => p.arrivals('seoul:06119'), /SERVICE KEY IS NOT REGISTERED/);
  assert.equal(calls[0].redirect, 'manual');
  assert.match(calls[0].url, /^http:\/\/ws\.bus\.go\.kr\/api\/rest\/stationinfo\/getStationByPos\?serviceKey=a%2Bb%2Fc%3D%3D&/);
  assert.match(calls[0].url, /tmX=127\.0255/);
  assert.match(calls[0].url, /tmY=37\.6035/);
  assert.match(calls[1].url, /getStationByUid\?.*arsId=06119/);
  const leaking = createSeoulProvider({
    serviceKey: 'a+b/c==',
    fetchImpl: async (url) => {
      throw new Error(`network ${url}`);
    },
  });
  await assert.rejects(() => leaking.nearbyStops(37.6, 127.0), (err) => {
    assert.equal(err.message, 'Seoul bus API request failed');
    assert.doesNotMatch(err.message, /serviceKey|a%2B/);
    return true;
  });
});

test('regional provider routes Seoul coordinates and seoul: ids to the Seoul API', async () => {
  const { createRegionalProvider } = await import('../dev-server.js');
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return { ok: true, json: async () => ({ msgHeader: { headerCd: '4' }, response: { header: { resultCode: '00' }, body: { items: '' } } }) };
  };
  const p = createRegionalProvider({ serviceKey: 'K', fetchImpl });
  await p.nearbyStops(37.6032, 127.0254);
  await p.nearbyStops(35.1796, 129.0756);
  await p.arrivals('seoul:06119');
  await p.arrivals('21:BSB1');
  assert.match(urls[0], /ws\.bus\.go\.kr/);
  assert.match(urls[1], /apis\.data\.go\.kr\/1613000\/BusSttnInfoInqireService/);
  assert.match(urls[2], /ws\.bus\.go\.kr/);
  assert.match(urls[3], /apis\.data\.go\.kr\/1613000\/ArvlInfoInqireService/);
});

test('serverless handlers (web Request/Response signature) work with the mock provider', async () => {
  const { GET: nearbyGet } = await import('../api/nearby.js');
  const { GET: arrivalsGet } = await import('../api/arrivals.js');
  const { GET: infoGet } = await import('../api/info.js');
  const prev = { key: process.env.DATA_GO_KR_KEY, mock: process.env.BUS_MOCK };
  delete process.env.DATA_GO_KR_KEY;
  try {
    const info = await infoGet(new Request('https://x.test/api/info'));
    assert.deepEqual(await info.json(), { provider: 'mock' });
    const near = await nearbyGet(new Request('https://x.test/api/nearby?lat=37.6032&lng=127.0254'));
    assert.equal(near.status, 200);
    const { stops } = await near.json();
    const arr = await arrivalsGet(new Request(`https://x.test/api/arrivals?stop=${encodeURIComponent(stops[0].id)}`));
    assert.equal(arr.status, 200);
    assert.ok((await arr.json()).arrivals.length > 0);
    assert.equal((await nearbyGet(new Request('https://x.test/api/nearby?lat=999&lng=1'))).status, 400);
    assert.equal((await nearbyGet(new Request('https://x.test/api/nearby'))).status, 400);
  } finally {
    if (prev.key !== undefined) process.env.DATA_GO_KR_KEY = prev.key;
    if (prev.mock !== undefined) process.env.BUS_MOCK = prev.mock;
  }
});

test('upstream calls stop after the per-client limit', async () => {
  const { nearby } = await import('../lib/api.js');
  const { createLimiter } = await import('../lib/limit.js');
  let calls = 0;
  const provider = {
    name: 'x',
    nearbyStops: async () => {
      calls += 1;
      return [];
    },
  };
  const limit = createLimiter({ nearbyMax: 2, globalMax: 10 });
  const req = () => new Request('https://x.test/api/nearby?lat=37.6032&lng=127.0254');
  assert.equal((await nearby(req(), provider, limit)).status, 200);
  assert.equal((await nearby(req(), provider, limit)).status, 200);
  const blocked = await nearby(req(), provider, limit);
  assert.equal(blocked.status, 429);
  assert.equal(calls, 2);
  assert.doesNotMatch(JSON.stringify(await blocked.json()), /key/i);
});

test('api failures return a generic 502 without leaking details', async () => {
  const { arrivals } = await import('../lib/api.js');
  const broken = { name: 'x', arrivals: async () => { throw new Error('boom serviceKey=SECRET'); } };
  const origError = console.error;
  console.error = () => {};
  try {
    const res = await arrivals(new Request('https://x.test/api/arrivals?stop=seoul:06119'), broken);
    assert.equal(res.status, 502);
    assert.doesNotMatch(JSON.stringify(await res.json()), /SECRET|boom/);
  } finally {
    console.error = origError;
  }
});

test('withCache reuses results within the TTL and refreshes after', async () => {
  const { withCache } = await import('../lib/provider.js');
  let calls = 0;
  let t = 0;
  const base = { name: 'x', nearbyStops: async () => [], arrivals: async () => [{ n: ++calls }] };
  const p = withCache(base, { arrivalsTtl: 10_000, now: () => t });
  await p.arrivals('seoul:1');
  await p.arrivals('seoul:1');
  assert.equal(calls, 1);
  t = 10_001;
  await p.arrivals('seoul:1');
  assert.equal(calls, 2);
  await p.arrivals('seoul:2');
  assert.equal(calls, 3);
});
