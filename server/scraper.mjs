import * as cheerio from 'cheerio';
import { Impit } from 'impit';

export const BASE_URL = (process.env.UPSTREAM_BASE_URL || 'https://truyenqqko.com').replace(/\/+$/, '');
const UPSTREAM_PROXY_URL = process.env.UPSTREAM_PROXY_URL || undefined;
const BROWSER_PROFILES = ['chrome', 'firefox'];

function createClient(browser) {
  return new Impit({
    browser,
    timeout: 15000,
    ...(UPSTREAM_PROXY_URL ? { proxyUrl: UPSTREAM_PROXY_URL } : {}),
  });
}

let activeProfile = 0;
let client = createClient(BROWSER_PROFILES[activeProfile]);

const DEFAULT_HEADERS = {
  'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  Referer: `${BASE_URL}/`,
};

function getReaderProxyUrl(url) {
  const parsed = new URL(url);
  return `https://r.jina.ai/http://${parsed.host}${parsed.pathname}${parsed.search}`;
}

async function upstreamFetch(url, options = {}) {
  let res = await client.fetch(url, options);
  if (res.status === 403 && BROWSER_PROFILES.length > 1) {
    activeProfile = (activeProfile + 1) % BROWSER_PROFILES.length;
    client = createClient(BROWSER_PROFILES[activeProfile]);
    res = await client.fetch(url, options);
  }

  // Vercel's shared IPs can be blocked by the upstream Cloudflare layer.
  if (res.status === 403 && (!options.method || options.method === 'GET')) {
    return fetch(getReaderProxyUrl(url), {
      headers: { Accept: 'text/html', 'X-Respond-With': 'html' },
      signal: AbortSignal.timeout(20000),
    });
  }

  return res;
}

const cache = new Map();
let sessionCookie = '';
let sessionCookieFetchedAt = 0;

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value, ttlMs) {
  if (cache.size > 300) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function readSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') {
    const list = headers.getSetCookie();
    if (list.length > 0) return list;
  }
  const raw = headers.get('set-cookie');
  return raw ? raw.split(/,(?=\s*[^;=,\s]+=)/) : [];
}

async function ensureSessionCookie(force = false) {
  if (!force && sessionCookie && Date.now() - sessionCookieFetchedAt < 20 * 60 * 1000) {
    return sessionCookie;
  }
  const res = await upstreamFetch(`${BASE_URL}/doc-truyen`, {
    headers: DEFAULT_HEADERS,
  });
  const setCookies = readSetCookies(res.headers);
  if (setCookies.length > 0) {
    sessionCookie = setCookies.map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
    sessionCookieFetchedAt = Date.now();
  }
  return sessionCookie;
}

async function fetchHtml(path, { useCookie = false } = {}) {
  const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
  const headers = { ...DEFAULT_HEADERS };
  if (useCookie) {
    const cookie = await ensureSessionCookie();
    if (cookie) headers.Cookie = cookie;
  }
  const res = await upstreamFetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Upstream error ${res.status} for ${path}`);
  }
  const text = await res.text();
  // Retry once with refreshed cookie if search returns empty body
  if (useCookie && text.length === 0) {
    const freshCookie = await ensureSessionCookie(true);
    const retry = await upstreamFetch(url, {
      headers: { ...DEFAULT_HEADERS, Cookie: freshCookie },
    });
    return retry.text();
  }
  return text;
}

function normalizeHref(href) {
  if (!href) return '';
  return href.replace(/^https?:\/\/[^/]+/i, '');
}

function extractComicSlug(href) {
  const clean = normalizeHref(href);
  const match = clean.match(/\/truyen-tranh\/([^/?#]+)/);
  return match ? match[1] : '';
}

function extractGenreSlug(href) {
  const clean = normalizeHref(href);
  const match = clean.match(/\/the-loai\/([^/?#]+)/);
  return match ? match[1] : '';
}

function pickImgUrl($img) {
  const raw =
    $img.attr('data-original') ||
    $img.attr('src') ||
    $img.attr('data-src') ||
    $img.attr('data-fb') ||
    '';
  if (!raw || raw.startsWith('data:')) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  if (raw.startsWith('/')) return `${BASE_URL}${raw}`;
  return raw;
}

function parseComicCards($) {
  const seen = new Set();
  const items = [];

  $('.list_grid > li, ul.list_grid li').each((_, el) => {
    const $li = $(el);
    const linkEl = $li.find('.book_name a, .book_avatar a').first();
    const href = linkEl.attr('href');
    const slug = extractComicSlug(href);
    if (!slug || seen.has(slug)) return;
    seen.add(slug);

    const $img = $li.find('.book_avatar img').first();
    const title =
      $li.find('.book_name h3 a').first().text().trim() ||
      $img.attr('alt')?.trim() ||
      slug;
    const cover = pickImgUrl($img);
    const fallbackCover = $img.attr('data-fb') || '';
    const timeAgo = $li.find('.time-ago').first().text().trim();
    const isHot = $li.find('.type-label.hot').length > 0;
    const $lastChap = $li.find('.last_chapter a').first();
    const latestChapter = $lastChap.text().trim();
    const latestChapterSlug = extractComicSlug($lastChap.attr('href'));

    items.push({
      slug,
      title,
      cover,
      fallbackCover,
      timeAgo,
      isHot,
      latestChapter,
      latestChapterSlug,
    });
  });

  return items;
}

function parsePagination($, currentPage) {
  let maxPage = currentPage;
  let hasNext = false;

  $('.page_redirect a, .pagination a, a[href*="trang-"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const text = $(el).text().trim();
    const m = href.match(/trang-(\d+)/);
    if (m) {
      const p = Number.parseInt(m[1], 10);
      if (!Number.isNaN(p) && p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
    if (text === '›' || text === '»' || text.toLowerCase().includes('sau')) {
      if (m && Number.parseInt(m[1], 10) > currentPage) hasNext = true;
    }
  });

  return { page: currentPage, totalPages: maxPage, hasNext: hasNext || maxPage > currentPage };
}

export async function getGenres() {
  const cacheKey = 'genres';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const html = await fetchHtml('/tim-kiem-nang-cao');
  const $ = cheerio.load(html);
  const genres = [];
  const seen = new Set();

  // From advanced search checkboxes (has numeric IDs)
  const idByName = new Map();
  $('.genre-item').each((_, el) => {
    const $el = $(el);
    const id = $el.find('[data-id]').attr('data-id');
    const name = $el.text().trim();
    if (id && name) idByName.set(name.toLowerCase(), id);
  });

  // From menu genre links (has slugs + names)
  $('a[href*="/the-loai/"]').each((_, el) => {
    const slug = extractGenreSlug($(el).attr('href'));
    const name = $(el).text().trim();
    if (!slug || !name || seen.has(slug)) return;
    seen.add(slug);
    const idMatch = slug.match(/-(\d+)$/);
    const id = idMatch ? idMatch[1] : idByName.get(name.toLowerCase()) || '';
    genres.push({ id, slug, name });
  });

  genres.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  setCached(cacheKey, genres, 6 * 60 * 60 * 1000);
  return genres;
}

const TAB_ROUTES = {
  latest: '/truyen-moi-cap-nhat',
  'top-day': '/top-ngay',
  'top-week': '/top-tuan',
  'top-month': '/top-thang',
  completed: '/truyen-hoan-thanh',
  favorite: '/truyen-yeu-thich',
  new: '/truyen-tranh-moi',
};

export async function getComicList({
  tab = 'latest',
  genre = '',
  categories = '',
  status = '',
  sort = '',
  country = '',
  page = 1,
}) {
  const safePage = Math.max(1, Number.parseInt(String(page), 10) || 1);
  let targetPath;

  const hasAdvancedFilter = Boolean(categories || status !== '' || sort !== '' || country !== '');

  if (hasAdvancedFilter) {
    const params = new URLSearchParams();
    if (categories) params.set('category', categories);
    if (status !== '') params.set('status', String(status));
    if (sort !== '') params.set('sort', String(sort));
    if (country !== '') params.set('country', String(country));
    const pageSegment = safePage > 1 ? `/trang-${safePage}` : '';
    targetPath = `/tim-kiem-nang-cao${pageSegment}?${params.toString()}`;
  } else if (genre) {
    const cleanGenre = genre.replace(/[^a-z0-9-]/gi, '');
    const pageSegment = safePage > 1 ? `/trang-${safePage}` : '';
    targetPath = `/the-loai/${cleanGenre}${pageSegment}`;
  } else {
    const baseRoute = TAB_ROUTES[tab] || TAB_ROUTES.latest;
    const pageSegment = safePage > 1 ? `/trang-${safePage}` : '';
    targetPath = `${baseRoute}${pageSegment}`;
  }

  const cacheKey = `list:${targetPath}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const html = await fetchHtml(targetPath);
  const $ = cheerio.load(html);
  const items = parseComicCards($);
  const pagination = parsePagination($, safePage);

  const result = { items, ...pagination };
  setCached(cacheKey, result, 2 * 60 * 1000);
  return result;
}

export async function searchComics(query, page = 1) {
  const q = String(query || '').trim();
  if (!q) return { items: [], page: 1, totalPages: 1, hasNext: false };

  const safePage = Math.max(1, Number.parseInt(String(page), 10) || 1);
  const cacheKey = `search:${q.toLowerCase()}:${safePage}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const pageSegment = safePage > 1 ? `/trang-${safePage}` : '';
  const targetPath = `/tim-kiem${pageSegment}?q=${encodeURIComponent(q)}`;
  const html = await fetchHtml(targetPath, { useCookie: true });
  const $ = cheerio.load(html);
  let items = parseComicCards($);
  const pagination = parsePagination($, safePage);

  // Fallback to live search endpoint if full search returned empty on page 1
  if (items.length === 0 && safePage === 1) {
    const suggestions = await suggestComics(q);
    items = suggestions.map((s) => ({
      slug: s.slug,
      title: s.title,
      cover: s.cover,
      fallbackCover: s.fallbackCover || '',
      timeAgo: '',
      isHot: false,
      latestChapter: s.latestChapter,
      latestChapterSlug: '',
    }));
  }

  const result = { items, ...pagination };
  setCached(cacheKey, result, 2 * 60 * 1000);
  return result;
}

export async function suggestComics(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];

  const cacheKey = `suggest:${q.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const body = new URLSearchParams({ search: q, type: '0' }).toString();
  const res = await upstreamFetch(`${BASE_URL}/frontend/search/search`, {
    method: 'POST',
    headers: {
      ...DEFAULT_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body,
  });

  if (!res.ok) return [];
  const html = await res.text();
  const $ = cheerio.load(html);
  const results = [];
  const seen = new Set();

  $('li').each((_, el) => {
    const $li = $(el);
    const href = $li.find('a').first().attr('href');
    const slug = extractComicSlug(href);
    if (!slug || seen.has(slug)) return;
    seen.add(slug);

    const $img = $li.find('img').first();
    const title = $li.find('.name').first().text().trim();
    const altTitle = $li.find('.name_other').first().text().trim();
    const latestChapter = $li.find('.search_info p').last().text().trim();

    results.push({
      slug,
      title: title || slug,
      altTitle,
      cover: pickImgUrl($img),
      fallbackCover: $img.attr('data-fb') || '',
      latestChapter: latestChapter === title || latestChapter === altTitle ? '' : latestChapter,
    });
  });

  setCached(cacheKey, results, 90 * 1000);
  return results;
}

export async function getComicDetail(rawSlug) {
  const slug = String(rawSlug || '').replace(/[^a-z0-9-]/gi, '');
  if (!slug) throw new Error('Invalid comic slug');

  const cacheKey = `comic:${slug}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const html = await fetchHtml(`/truyen-tranh/${slug}`);
  const $ = cheerio.load(html);

  const title = $('.book_other h1, h1[itemprop="name"]').first().text().trim();
  if (!title) throw new Error('Comic not found');

  const $avatar = $('.book_info .book_avatar img').first();
  const cover = pickImgUrl($avatar);
  const fallbackCover = $avatar.attr('data-fb') || '';

  const infoMap = {};
  $('.book_other .list-info li').each((_, el) => {
    const label = $(el).find('.name').first().text().trim().toLowerCase();
    const value = $(el).find('p').eq(1).text().replace(/\s+/g, ' ').trim();
    if (label && value) infoMap[label] = value;
  });

  const altNames =
    $('.book_other .other-name').first().text().trim() || infoMap['tên khác'] || '';
  const author =
    $('.book_other li.author p').eq(1).text().replace(/\s+/g, ' ').trim() ||
    infoMap['tác giả'] ||
    'Đang cập nhật';
  const status =
    $('.book_other li.status p').eq(1).text().trim() || infoMap['tình trạng'] || 'Đang cập nhật';
  const likes = $('.number-like').first().text().trim() || infoMap['lượt thích'] || '';
  const follows = infoMap['lượt theo dõi'] || '';
  const views = infoMap['lượt xem'] || '';

  const genres = [];
  $('.book_other .list01 a, ul.list01 a').each((_, el) => {
    const gSlug = extractGenreSlug($(el).attr('href'));
    const gName = $(el).text().trim();
    if (gSlug && gName) genres.push({ slug: gSlug, name: gName });
  });

  // Clean description without scripts or external link spam
  const $desc = $('.story-detail-info, .detail-content').first().clone();
  $desc.find('script, style, iframe, ins').remove();
  const description = $desc
    .text()
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n\n');

  const chapters = [];
  const seenChaps = new Set();
  $('.works-chapter-list .works-chapter-item').each((_, el) => {
    const $item = $(el);
    const $a = $item.find('.name-chap a').first();
    const chapSlug = extractComicSlug($a.attr('href'));
    if (!chapSlug || seenChaps.has(chapSlug)) return;
    seenChaps.add(chapSlug);
    chapters.push({
      slug: chapSlug,
      name: $a.text().trim() || chapSlug,
      updatedAt: $item.find('.time-chap').first().text().trim(),
    });
  });

  const result = {
    slug,
    title,
    altNames,
    cover,
    fallbackCover,
    author,
    status,
    likes,
    follows,
    views,
    genres,
    description,
    chapters,
  };

  setCached(cacheKey, result, 3 * 60 * 1000);
  return result;
}

export async function getChapterDetail(rawChapterSlug) {
  const chapterSlug = String(rawChapterSlug || '').replace(/[^a-z0-9.-]/gi, '');
  if (!chapterSlug) throw new Error('Invalid chapter slug');

  const cacheKey = `chapter:${chapterSlug}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const html = await fetchHtml(`/truyen-tranh/${chapterSlug}`);
  const $ = cheerio.load(html);

  const $titleLink = $('h1.detail-title a').first();
  const comicSlug =
    extractComicSlug($titleLink.attr('href')) || chapterSlug.replace(/-chap-[^-]+$/, '');
  const comicTitle = $titleLink.text().trim();
  const fullHeading = $('h1.detail-title').first().text().replace(/\s+/g, ' ').trim();
  const chapterTitle =
    $('ol.breadcrumb li').last().text().trim() ||
    fullHeading.replace(comicTitle, '').replace(/^\s*-\s*/, '').trim() ||
    chapterSlug;
  const updatedAt = $('.chapter_content time').first().text().replace(/\s+/g, ' ').trim();

  const prevHref = $('a.prev[href*="/truyen-tranh/"], a.link-prev-chap[href*="/truyen-tranh/"]')
    .first()
    .attr('href');
  const nextHref = $('a.next[href*="/truyen-tranh/"], a.link-next-chap[href*="/truyen-tranh/"]')
    .first()
    .attr('href');

  const prevChapter = extractComicSlug(prevHref) || null;
  const nextChapter = extractComicSlug(nextHref) || null;

  const images = [];
  $('.page-chapter img').each((idx, el) => {
    const $img = $(el);
    const primary = pickImgUrl($img);
    const cdn = $img.attr('data-cdn') || '';
    const fallback = cdn && cdn !== primary ? cdn : $img.attr('data-fb') || '';
    if (!primary) return;
    // Skip any ad/tracking banners if present
    const lower = primary.toLowerCase();
    if (lower.includes('banner') || lower.includes('/ads/') || lower.includes('no_image')) return;

    images.push({
      index: idx,
      url: primary,
      fallbackUrl: fallback,
    });
  });

  if (images.length === 0) {
    throw new Error('Chapter images not found');
  }

  const result = {
    chapterSlug,
    comicSlug,
    comicTitle,
    chapterTitle,
    updatedAt,
    prevChapter,
    nextChapter,
    images,
  };

  setCached(cacheKey, result, 5 * 60 * 1000);
  return result;
}
