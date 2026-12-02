import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';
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
    const nearby = await (await fetch(`${base}/api/stops/nearby?lat=37.5&lng=127.0`)).json();
    assert.ok(nearby.stops.length > 0);
    assert.ok(nearby.stops[0].id.startsWith('mock:'));

    const arr = await (await fetch(`${base}/api/stops/${encodeURIComponent(nearby.stops[0].id)}/arrivals`)).json();
    assert.ok(arr.arrivals.length > 0);
    assert.equal(typeof arr.arrivals[0].seconds, 'number');

    const bad = await fetch(`${base}/api/stops/nearby?lat=abc&lng=1`);
    assert.equal(bad.status, 400);

    const html = await fetch(`${base}/`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /동네버스/);

    assert.equal((await fetch(`${base}/nope.txt`)).status, 404);
    assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status, 404);
  });
});
