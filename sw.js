// 오프라인용: 첫 방문 때 사이트 파일을 저장해 두고, 이후에는 저장본을 먼저 보여준 뒤 뒤에서 새 버전을 받아 둡니다.
const CACHE = 'spain2027-v77';
const SYNC_API = 'https://spain2027-sync.spain2027trip.workers.dev';
const FILES = ['./', './index.html', './payload.bin', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // CDN 등 외부 요청은 그대로
  // 앱의 새로고침 버튼: ?fresh 가 붙은 요청은 서버에서 새로 받아 저장본을 바꿔 둠
  if (url.searchParams.has('fresh')) {
    const clean = new Request(url.origin + url.pathname);
    e.respondWith(fetch(clean, { cache: 'no-store' }).then(async r => {
      if (r.ok) await (await caches.open(CACHE)).put(clean, r.clone());
      return r;
    }));
    return;
  }
  const key = req.mode === 'navigate' ? './index.html' : req;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(key, { ignoreSearch: true });
    const net = fetch(req).then(r => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const r = await net;
    return r || new Response('오프라인입니다', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }));
});

// 푸시 알림: 서버는 내용 없는 신호만 보내고, 여기서 암호문을 받아 기기 안에서 복호화해 띄웁니다.
function syncCreds() {
  return new Promise(res => {
    const r = indexedDB.open('spain2027-sync', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => { try { const q = r.result.transaction('k').objectStore('k').get('creds'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } };
    r.onerror = () => res(null);
  });
}
async function decryptAlert(key, t) {
  const u = Uint8Array.from(atob(t), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12))));
}
async function onPush() {
  const shown = [];
  try {
    const c = await syncCreds();
    if (c && c.room && c.key) {
      const r = await fetch(`${SYNC_API}/a/${c.room}/recent`, { cache: 'no-store' });
      const { alerts = [] } = await r.json();
      const now = Date.now();
      let list = alerts.filter(a => a.t >= now - 6 * 60000 && a.t <= now + 2 * 60000);
      if (!list.length && alerts.length) list = [alerts[alerts.length - 1]];
      for (const a of list) {
        try {
          const v = await decryptAlert(c.key, a.data);
          shown.push(self.registration.showNotification(v.title, { body: v.body, tag: v.tag, data: { url: v.url }, icon: 'icon-192.png', badge: 'icon-192.png' }));
        } catch (e) {}
      }
    }
  } catch (e) {}
  if (!shown.length) shown.push(self.registration.showNotification('스페인 2027', { body: '곧 시작하는 중요 일정이 있습니다', tag: 'spain2027', icon: 'icon-192.png' }));
  await Promise.all(shown);
}
self.addEventListener('push', e => e.waitUntil(onPush()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) { if ('focus' in w) { w.navigate && w.navigate(url).catch(() => {}); return w.focus(); } }
    return self.clients.openWindow(url);
  }));
});
