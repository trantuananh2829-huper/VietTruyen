const CACHE_NAME = 'viettruyen-shell-v3';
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
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== API_CACHE && k !== BG_CACHE).map((k) => caches.delete(k)))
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

// --- Background Fetch: tải chương nền (Chrome Android) ---
// Trang (src/lib/bgfetch.ts) ghi manifest vào cache rồi đăng ký lượt tải;
// ở đây ghép ảnh theo từng chương và lưu vào IndexedDB giống tải thường.

const BG_CACHE = 'viettruyen-bgfetch';
const OFFLINE_DB = 'viettruyen-offline-db';

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB);
    // DB chưa có (trang chưa mở lần nào): không tự tạo schema ở đây.
    req.onupgradeneeded = () => req.transaction.abort();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function putChapter(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chapters', 'readwrite');
    tx.objectStore('chapters').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function readBlob(registration, url) {
  try {
    const record = await registration.match(url);
    if (!record) return null;
    const res = await record.responseReady;
    if (!res || !res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

async function notifyClients(message) {
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of list) c.postMessage(message);
}

async function finishBackgroundFetch(event) {
  const registration = event.registration;
  const id = registration.id;
  const cache = await caches.open(BG_CACHE);
  const manifestRes = await cache.match('/__bgfetch/' + id);
  const result = { id, comic: null, done: [], failed: [] };

  if (manifestRes) {
    const manifest = await manifestRes.json();
    result.comic = manifest.comic;
    let db = null;
    try {
      db = await openOfflineDb();
    } catch {
      db = null;
    }
    for (const ch of manifest.chapters) {
      // Từng chương một để không giữ ảnh của cả lượt tải trong bộ nhớ.
      const blobs = [];
      let ok = Boolean(db) && db.objectStoreNames.contains('chapters');
      for (const url of ch.urls) {
        if (!ok) break;
        const blob = await readBlob(registration, url);
        if (!blob) ok = false;
        else blobs.push(blob);
      }
      if (ok) {
        try {
          await putChapter(db, {
            chapterSlug: ch.chapterSlug,
            comicSlug: ch.comicSlug,
            comicTitle: ch.comicTitle,
            comicCoverUrl: ch.comicCoverUrl,
            chapterTitle: ch.chapterTitle,
            prevChapter: ch.prevChapter,
            nextChapter: ch.nextChapter,
            pageCount: blobs.length,
            totalBytes: blobs.reduce((s, b) => s + b.size, 0),
            downloadedAt: Date.now(),
            images: blobs,
          });
        } catch {
          ok = false;
        }
      }
      (ok ? result.done : result.failed).push(ch.chapterSlug);
    }
    if (db) db.close();
  }

  await cache.put('/__bgfetch-result/' + id, new Response(JSON.stringify(result)));
  await cache.delete('/__bgfetch/' + id);

  const title =
    result.failed.length === 0
      ? `Đã tải xong ${result.done.length} chương`
      : `Đã tải ${result.done.length} chương, ${result.failed.length} chương sẽ tải lại khi mở app`;
  if (typeof event.updateUI === 'function') {
    await event.updateUI({ title }).catch(() => {});
  }
  await notifyClients({ type: 'bgfetch-complete', id });
}

self.addEventListener('backgroundfetchsuccess', (event) => {
  event.waitUntil(finishBackgroundFetch(event));
});

// Một vài ảnh lỗi: vẫn lưu các chương đủ ảnh, chương thiếu để app tải lại.
self.addEventListener('backgroundfetchfail', (event) => {
  event.waitUntil(finishBackgroundFetch(event));
});

self.addEventListener('backgroundfetchabort', (event) => {
  const id = event.registration.id;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(BG_CACHE);
      await cache.put(
        '/__bgfetch-result/' + id,
        new Response(JSON.stringify({ id, done: [], failed: [], aborted: true }))
      );
      await cache.delete('/__bgfetch/' + id);
      await notifyClients({ type: 'bgfetch-complete', id });
    })()
  );
});

self.addEventListener('backgroundfetchclick', (event) => {
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (list.length > 0) return list[0].focus();
      return self.clients.openWindow('/#/library');
    })()
  );
});
