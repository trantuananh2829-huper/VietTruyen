import type {
  ChapterContent,
  ComicDetail,
  ComicListResponse,
  Genre,
  SuggestItem,
} from '../types';

function isLocalUrl(url: string): boolean {
  return url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('/');
}

// Đi vòng qua server (Vercel function): chậm hơn nhiều, chỉ dùng làm dự phòng
// khi CDN ảnh không tới được trực tiếp (bị nhà mạng chặn, lỗi tạm thời...).
export function proxyImageUrl(url?: string): string {
  if (!url) return '';
  if (isLocalUrl(url)) return url;
  return `/api/image?url=${encodeURIComponent(url)}`;
}

// Thứ tự thử ảnh: CDN gốc trực tiếp (Cloudflare, cache sẵn ở biên gần
// người đọc) → URL dự phòng của nguồn → proxy qua server. Ảnh nguồn không
// chặn hotlink và trang đặt referrer = no-referrer, nên tải thẳng được.
export function imageSources(url?: string, fallbackUrl?: string): string[] {
  if (!url) return fallbackUrl ? imageSources(fallbackUrl) : [];
  if (isLocalUrl(url)) return [url];
  const list = [url];
  if (fallbackUrl && fallbackUrl !== url && !isLocalUrl(fallbackUrl)) list.push(fallbackUrl);
  list.push(proxyImageUrl(url));
  return list;
}

const RETRY_DELAYS_MS = [700, 1800];

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

// Nguồn hay chập chờn (502/503, rớt mạng di động): thử lại tối đa 2 lần
// trước khi báo lỗi. Không thử lại khi 4xx hoặc khi người dùng đã rời trang.
async function fetchWithRetry(url: string, signal?: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal });
      if (res.status < 500 || attempt >= RETRY_DELAYS_MS.length) return res;
    } catch (err) {
      if (signal?.aborted || attempt >= RETRY_DELAYS_MS.length) throw err;
    }
    await wait(RETRY_DELAYS_MS[attempt], signal);
  }
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetchWithRetry(url, signal);
  if (!res.ok) {
    // Server đã map lỗi sang tiếng Việt; chỉ dùng câu dự phòng khi
    // body lỗi không đọc được (tránh lộ mã lỗi kỹ thuật ra UI).
    let msg =
      res.status === 404
        ? 'Không tìm thấy.'
        : res.status >= 500
          ? 'Nguồn truyện đang quá tải, thử lại sau giây lát.'
          : `Lỗi máy chủ (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function fetchGenres(signal?: AbortSignal): Promise<Genre[]> {
  const data = await fetchJson<{ genres: Genre[] }>('/api/genres', signal);
  return data.genres;
}

export async function fetchComicList(
  params: {
    tab?: string;
    genre?: string;
    categories?: string[];
    status?: string;
    sort?: string;
    country?: string;
    page?: number;
  },
  signal?: AbortSignal
): Promise<ComicListResponse> {
  const qs = new URLSearchParams();
  if (params.tab) qs.set('tab', params.tab);
  if (params.genre) qs.set('genre', params.genre);
  if (params.categories && params.categories.length > 0) {
    qs.set('categories', params.categories.join(','));
  }
  if (params.status) qs.set('status', params.status);
  if (params.sort) qs.set('sort', params.sort);
  if (params.country) qs.set('country', params.country);
  qs.set('page', String(params.page || 1));
  return fetchJson<ComicListResponse>(`/api/list?${qs.toString()}`, signal);
}

export async function fetchSearchComics(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<ComicListResponse> {
  const qs = new URLSearchParams({ q: query, page: String(page) });
  return fetchJson<ComicListResponse>(`/api/search?${qs.toString()}`, signal);
}

export async function fetchSuggestions(
  query: string,
  signal?: AbortSignal
): Promise<SuggestItem[]> {
  const qs = new URLSearchParams({ q: query });
  const data = await fetchJson<{ items: SuggestItem[] }>(`/api/suggest?${qs.toString()}`, signal);
  return data.items;
}

export async function fetchComicDetail(slug: string, signal?: AbortSignal): Promise<ComicDetail> {
  return fetchJson<ComicDetail>(`/api/comic/${encodeURIComponent(slug)}`, signal);
}

export async function fetchChapterContent(
  chapterSlug: string,
  signal?: AbortSignal
): Promise<ChapterContent> {
  return fetchJson<ChapterContent>(`/api/chapter/${encodeURIComponent(chapterSlug)}`, signal);
}
