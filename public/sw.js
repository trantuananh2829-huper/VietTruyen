const CACHE_NAME = 'viettruyen-shell-v2';
const API_CACHE = 'viettruyen-api-v1';
const API_CACHE_MAX = 150;
const NETWORK_TIMEOUT_MS = 4000;
const APP_SHELL = ['/', '/index.html', '/manifest.json', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== API_CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    // Ảnh proxy đã có HTTP cache 1 năm; suggest đổi theo từng phím gõ.
    if (url.pathname === '/api/image' || url.pathname === '/api/suggest') return;
    // Nội dung chương gần như không đổi: trả bản đã lưu ngay, làm mới ngầm.
    if (url.pathname.startsWith('/api/chapter/')) {
      event.respondWith(staleWhileRevalidate(event, request));
      return;
    }
    // Danh sách / chi tiết truyện: ưu tiên mạng, mạng chậm quá 4s hoặc mất
    // mạng thì dùng bản đã lưu.
    event.respondWith(networkFirst(event, request));
    return;
  }

  // Navigation requests: network first with fallback to cached shell for offline launch
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Static assets: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

async function putApi(request, response) {
  if (!response || !response.ok) return;
  const cache = await caches.open(API_CACHE);
  await cache.put(request, response);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - API_CACHE_MAX; i++) await cache.delete(keys[i]);
}

function staleWhileRevalidate(event, request) {
  return caches.open(API_CACHE).then(async (cache) => {
    const cached = await cache.match(request);
    const network = fetch(request).then((res) => {
      if (res.ok) event.waitUntil(putApi(request, res.clone()).catch(() => {}));
      return res;
    });
    if (cached) {
      event.waitUntil(network.catch(() => {}));
      return cached;
    }
    return network;
  });
}

function networkFirst(event, request) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fallback = async () => {
      const cached = await caches.match(request, { cacheName: API_CACHE });
      if (cached && !settled) {
        settled = true;
        resolve(cached);
      }
      return Boolean(cached);
    };
    const timer = setTimeout(fallback, NETWORK_TIMEOUT_MS);
    const network = fetch(request);
    network
      .then(async (res) => {
        clearTimeout(timer);
        if (res.ok) event.waitUntil(putApi(request, res.clone()).catch(() => {}));
        // Nguồn lỗi (502...) mà có bản đã lưu thì dùng bản đã lưu.
        else if (!settled && (await fallback())) return;
        if (!settled) {
          settled = true;
          resolve(res);
        }
      })
      .catch(async (err) => {
        clearTimeout(timer);
        if (!(await fallback()) && !settled) {
          settled = true;
          reject(err);
        }
      });
    event.waitUntil(network.catch(() => {}));
  });
}
