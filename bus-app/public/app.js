const REFRESH_MS = 15000;
const FALLBACK_LOCATION = { lat: 37.6032, lng: 127.0254, label: '길음동(길음역)' };
const FAV_KEY = 'bus-app:favorites';

const els = {
  status: document.getElementById('status'),
  nearby: document.getElementById('nearby'),
  favorites: document.getElementById('favorites'),
  favSection: document.getElementById('fav-section'),
  refresh: document.getElementById('refresh'),
  locate: document.getElementById('locate'),
  updated: document.getElementById('updated'),
  badge: document.getElementById('mode-badge'),
};

const state = {
  nearbyStops: [],
  open: new Set(),
  arrivals: new Map(),
  favorites: loadFavorites(),
};

function loadFavorites() {
  try {
    return JSON.parse(localStorage.getItem(FAV_KEY)) || [];
  } catch {
    return [];
  }
}

function saveFavorites() {
  localStorage.setItem(FAV_KEY, JSON.stringify(state.favorites));
}

function setStatus(text, isError = false) {
  els.status.textContent = text;
  els.status.classList.toggle('error', isError);
}

async function api(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `요청 실패 (${res.status})`);
  return body;
}

function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ ...FALLBACK_LOCATION, fallback: true });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve({ ...FALLBACK_LOCATION, fallback: true }),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  });
}

export function formatEta(seconds) {
  if (seconds < 60) return { text: '곧 도착', soon: true };
  const min = Math.floor(seconds / 60);
  return { text: `${min}분`, soon: min <= 3 };
}

function remaining(arrival, fetchedAt) {
  return Math.max(0, arrival.seconds - Math.floor((Date.now() - fetchedAt) / 1000));
}

function renderArrivals(container, stopId) {
  container.replaceChildren();
  const data = state.arrivals.get(stopId);
  if (!data) {
    container.append(div('empty', '불러오는 중...'));
    return;
  }
  if (data.error) {
    container.append(div('empty', data.error));
    return;
  }
  if (data.arrivals.length === 0) {
    container.append(div('empty', '도착 예정인 버스가 없습니다.'));
    return;
  }
  for (const a of data.arrivals) {
    const row = div('arrival');
    const route = div('route', a.route);
    if (a.type) {
      const t = document.createElement('span');
      t.className = 'route-type';
      t.textContent = a.type;
      route.append(t);
    }
    const eta = div('eta');
    const main = div('eta-main');
    main.dataset.seconds = a.seconds;
    main.dataset.fetchedAt = data.fetchedAt;
    const sub = div('eta-sub');
    sub.dataset.stopsAway = a.stopsAway ?? '';
    sub.dataset.next = a.nextSeconds ?? '';
    sub.dataset.fetchedAt = data.fetchedAt;
    eta.append(main, sub);
    if (a.seconds === null) {
      main.textContent = a.message || '정보 없음';
      main.classList.add('muted');
      delete main.dataset.seconds;
      sub.remove();
    }
    row.append(route, eta);
    container.append(row);
  }
}

function div(cls, text) {
  const d = document.createElement('div');
  d.className = cls;
  if (text !== undefined) d.textContent = text;
  return d;
}

function renderStop(stop, { forceOpen = false } = {}) {
  const card = div('stop');
  const isFav = state.favorites.some((f) => f.id === stop.id);
  const isOpen = forceOpen || state.open.has(stop.id);

  const head = document.createElement('div');
  head.className = 'stop-head';
  head.setAttribute('role', 'button');
  head.tabIndex = 0;

  const title = div('stop-title');
  title.append(div('stop-name', stop.name));
  const subParts = [];
  if (stop.number) subParts.push(`정류장 ${stop.number}`);
  if (stop.distance !== undefined) subParts.push(`${stop.distance}m`);
  title.append(div('stop-sub', subParts.join(' · ')));

  const star = document.createElement('button');
  star.className = `star${isFav ? ' on' : ''}`;
  star.textContent = isFav ? '\u2605' : '\u2606';
  star.setAttribute('aria-label', isFav ? '즐겨찾기 해제' : '즐겨찾기 추가');
  star.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFavorite(stop);
  });

  head.append(title, star);

  const list = div('arrivals');
  list.hidden = !isOpen;
  if (isOpen) renderArrivals(list, stop.id);

  const toggle = () => {
    if (state.open.has(stop.id)) state.open.delete(stop.id);
    else state.open.add(stop.id);
    renderAll();
    if (state.open.has(stop.id)) loadArrivals([stop.id]).then(renderAll);
  };
  head.addEventListener('click', toggle);
  head.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });

  card.append(head, list);
  return card;
}

function toggleFavorite(stop) {
  const i = state.favorites.findIndex((f) => f.id === stop.id);
  if (i >= 0) state.favorites.splice(i, 1);
  else state.favorites.push({ id: stop.id, name: stop.name, number: stop.number });
  saveFavorites();
  renderAll();
  refreshArrivals();
}

function renderAll() {
  els.favSection.hidden = state.favorites.length === 0;
  els.favorites.replaceChildren(
    ...state.favorites.map((f) => {
      const near = state.nearbyStops.find((s) => s.id === f.id);
      return renderStop({ ...f, ...(near ?? {}) }, { forceOpen: true });
    }),
  );
  els.nearby.replaceChildren(
    ...state.nearbyStops
      .filter((s) => !state.favorites.some((f) => f.id === s.id))
      .map((s) => renderStop(s)),
  );
  tick();
}

async function loadArrivals(ids) {
  await Promise.all(
    ids.map(async (id) => {
      try {
        const body = await api(`/api/arrivals?stop=${encodeURIComponent(id)}`);
        state.arrivals.set(id, { arrivals: body.arrivals, fetchedAt: Date.now() });
      } catch (err) {
        state.arrivals.set(id, { error: err.message, arrivals: [], fetchedAt: Date.now() });
      }
    }),
  );
}

async function refreshArrivals() {
  const ids = new Set([...state.favorites.map((f) => f.id), ...state.open]);
  if (ids.size === 0) return;
  els.refresh.classList.add('spin');
  await loadArrivals([...ids]);
  els.refresh.classList.remove('spin');
  els.updated.textContent = `${new Date().toLocaleTimeString('ko-KR')} 업데이트`;
  renderAll();
}

async function loadNearby() {
  setStatus('내 위치를 찾는 중...');
  els.refresh.classList.add('spin');
  const pos = await getPosition();
  try {
    const { stops } = await api(`/api/nearby?lat=${pos.lat}&lng=${pos.lng}`);
    state.nearbyStops = stops;
    if (pos.fallback) {
      setStatus(`위치 권한이 없어 ${pos.label} 주변을 보여줍니다. 위치를 허용하면 내 주변 정류장이 표시됩니다.`);
    } else {
      setStatus(stops.length ? '' : '주변에 정류장이 없습니다.');
    }
    stops.slice(0, 2).forEach((s) => state.open.add(s.id));
    renderAll();
    await refreshArrivals();
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    els.refresh.classList.remove('spin');
  }
}

function tick() {
  document.querySelectorAll('.eta-main[data-seconds]').forEach((el) => {
    const left = remaining(
      { seconds: Number(el.dataset.seconds) },
      Number(el.dataset.fetchedAt),
    );
    const { text, soon } = formatEta(left);
    el.textContent = text;
    el.classList.toggle('soon', soon);
  });
  document.querySelectorAll('.eta-sub[data-fetched-at]').forEach((el) => {
    const parts = [];
    const away = Number(el.dataset.stopsAway);
    if (el.dataset.stopsAway !== '' && away > 0) parts.push(`${away}정거장 전`);
    if (el.dataset.next !== '') {
      const left = remaining({ seconds: Number(el.dataset.next) }, Number(el.dataset.fetchedAt));
      parts.push(`다음 ${formatEta(left).text}`);
    }
    el.textContent = parts.join(' · ');
  });
}

els.refresh.addEventListener('click', () => loadNearby());
els.locate.addEventListener('click', () => loadNearby());

function showIosInstall() {
  const el = document.getElementById('ios-install');
  if (!el) return;
  const key = 'bus-app:ios-install-dismissed';
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  el.hidden = !(ios && !standalone && localStorage.getItem(key) !== '1');
  document.getElementById('ios-install-dismiss')?.addEventListener('click', () => {
    localStorage.setItem(key, '1');
    el.hidden = true;
  });
}

showIosInstall();

api('/api/info')
  .then(({ provider }) => {
    if (provider === 'mock') {
      els.badge.textContent = '샘플 데이터';
      els.badge.hidden = false;
    }
  })
  .catch(() => {});

loadNearby();
setInterval(refreshArrivals, REFRESH_MS);
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshArrivals();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
