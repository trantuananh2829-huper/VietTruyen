import express from 'express';
import compression from 'compression';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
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
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    res.json({ genres });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load genres' });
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
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=600');
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load list' });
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
    res.status(502).json({ error: err instanceof Error ? err.message : 'Search failed' });
  }
});

app.get('/api/suggest', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const items = await suggestComics(q);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120');
    res.json({ items });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Suggest failed' });
  }
});

app.get('/api/comic/:slug', async (req, res) => {
  try {
    const data = await getComicDetail(req.params.slug);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Comic load failed';
    res.status(msg.includes('not found') ? 404 : 502).json({ error: msg });
  }
});

app.get('/api/chapter/:chapterSlug', async (req, res) => {
  try {
    const data = await getChapterDetail(req.params.chapterSlug);
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=86400');
    res.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Chapter load failed';
    res.status(msg.includes('not found') ? 404 : 502).json({ error: msg });
  }
});

app.get('/api/image', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const safeUrl = isSafeExternalImageUrl(rawUrl);
  if (!safeUrl) {
    return res.status(400).json({ error: 'Invalid image URL' });
  }

  try {
    const upstream = await fetch(safeUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: `${BASE_URL}/`,
      },
      signal: AbortSignal.timeout(20000),
    });

    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      return res.status(415).end();
    }

    const arrayBuf = await upstream.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    return res.send(buffer);
  } catch {
    return res.status(502).end();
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
