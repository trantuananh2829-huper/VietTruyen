import express from 'express';
import compression from 'compression';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  BASE_URL,
  getGenres,
  getComicList,
  searchComics,
  suggestComics,
  getComicDetail,
  getChapterDetail,
} from './scraper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = Number.parseInt(process.env.PORT || '3001', 10);

const app = express();
app.disable('x-powered-by');
app.use(compression());

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Không bao giờ lộ lỗi kỹ thuật của nguồn (mã HTTP, đường dẫn nội bộ,
// lỗi thư viện HTTP như reqwest::Error) ra cho người dùng.
function userErrorMessage(err) {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/429/.test(msg)) return 'Nguồn truyện đang quá tải, vui lòng thử lại sau giây lát.';
  if (/403|blocked|Cloudflare|challenge/i.test(msg)) {
    return 'Nguồn truyện đang chặn truy cập, vui lòng thử lại sau.';
  }
  if (/not found/i.test(msg)) return 'Không tìm thấy truyện này.';
  if (/fetch failed|reqwest|network|timeout|ECONN|EAI_AGAIN|socket hang up|Upstream request failed/i.test(msg)) {
    return 'Không kết nối được nguồn truyện, kiểm tra mạng rồi thử lại.';
  }
  return 'Không tải được dữ liệu, vui lòng thử lại.';
}

function sendUpstreamError(res, err) {
  const raw = err instanceof Error ? err.message : String(err || '');
  const status = /not found/i.test(raw) ? 404 : 502;
  res.status(status).json({ error: userErrorMessage(err) });
}

function isSafeExternalImageUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^169\.254\./.test(host)
  ) {
    return null;
  }
  return parsed.toString();
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, source: BASE_URL });
});

app.get('/api/genres', async (_req, res) => {
  try {
    const genres = await getGenres();
    // The loai gan nhu khong doi: CDN giu 24h de lan mo sau khong phai
    // scrape lai (~3,6s) nua.
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');
    res.json({ genres });
  } catch (err) {
    sendUpstreamError(res, err);
  }
});

app.get('/api/list', async (req, res) => {
  try {
    const data = await getComicList({
      tab: typeof req.query.tab === 'string' ? req.query.tab : 'latest',
      genre: typeof req.query.genre === 'string' ? req.query.genre : '',
      categories: typeof req.query.categories === 'string' ? req.query.categories : '',
      status: typeof req.query.status === 'string' ? req.query.status : '',
      sort: typeof req.query.sort === 'string' ? req.query.sort : '',
      country: typeof req.query.country === 'string' ? req.query.country : '',
      page: typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1,
    });
    // CDN giu 30 phut + SWR 1h: da so lan mo app se trung CDN (~0,5s)
    // thay vi scrape len nguon (~4,5s). Du lieu 10-30 phut tuoi voi
    // danh sach "moi ra lo" la khong nhan ra duoc.
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
    res.json(data);
  } catch (err) {
    sendUpstreamError(res, err);
  }
});

app.get('/api/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
    const data = await searchComics(q, page);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=300');
    res.json(data);
  } catch (err) {
    sendUpstreamError(res, err);
  }
});

app.get('/api/suggest', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const items = await suggestComics(q);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120');
    res.json({ items });
  } catch (err) {
    sendUpstreamError(res, err);
  }
});

app.get('/api/comic/:slug', async (req, res) => {
  try {
    const data = await getComicDetail(req.params.slug);
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=86400');
    res.json(data);
  } catch (err) {
    sendUpstreamError(res, err);
  }
});

app.get('/api/chapter/:chapterSlug', async (req, res) => {
  try {
    const data = await getChapterDetail(req.params.chapterSlug);
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
    res.json(data);
  } catch (err) {
    sendUpstreamError(res, err);
  }
});

app.get('/api/image', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const safeUrl = isSafeExternalImageUrl(rawUrl);
  if (!safeUrl) {
    return res.status(400).json({ error: 'Invalid image URL' });
  }

  try {
    // Ảnh nguồn hay chập chờn: thử lại 1 lần khi gặp 429/5xx/lỗi mạng
    // (không thử lại với 404 — ảnh đã chết thật).
    let upstream = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const candidate = await fetch(safeUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            Referer: `${BASE_URL}/`,
          },
          signal: AbortSignal.timeout(20000),
        });
        upstream = candidate;
        if (candidate.ok || candidate.status === 404) break;
      } catch {
        upstream = null;
      }
      if (attempt === 0) await sleep(300);
    }

    if (!upstream) {
      return res.status(502).end();
    }
    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      return res.status(415).end();
    }

    res.setHeader('Content-Type', contentType);
    const len = upstream.headers.get('content-length');
    // fetch() tự giải nén nếu có Content-Encoding: khi đó độ dài gốc sai.
    if (len && !upstream.headers.get('content-encoding')) res.setHeader('Content-Length', len);
    // Ảnh không bao giờ đổi với cùng 1 URL: cache dài + immutable để
    // lần đọc sau lấy thẳng từ CDN/trình duyệt, không qua proxy nữa.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable, s-maxage=31536000, stale-while-revalidate=86400');
    // Stream thẳng về client thay vì đợi tải xong cả ảnh rồi mới gửi.
    if (!upstream.body) return res.end();
    await pipeline(Readable.fromWeb(upstream.body), res);
    return undefined;
  } catch {
    if (!res.headersSent) return res.status(502).end();
    return res.destroy();
  }
});

// Serve production build locally; Vercel serves dist/ via CDN
if (!process.env.VERCEL && fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Not found' });
    }
    return res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const addrs = [];
  for (const entries of Object.values(nets)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) {
        addrs.push(info.address);
      }
    }
  }
  return addrs;
}

if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VietTruyen server running on http://localhost:${PORT}`);
    const lans = getLanAddresses();
    if (lans.length > 0) {
      console.log(`Android LAN access: http://${lans[0]}:${PORT}`);
    }
  });
}

export default app;
