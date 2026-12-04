# ViệtTruyện

Ứng dụng web (PWA) đọc truyện tranh không quảng cáo, tối ưu cho điện thoại, hỗ trợ tải chương để đọc offline.

## Tính năng

- **Khám phá:** truyện mới, hot theo ngày/tuần/tháng, truyện full, lọc theo thể loại, tình trạng, quốc gia.
- **Tìm kiếm:** gợi ý khi gõ, lưu lịch sử tìm kiếm.
- **Đọc truyện:**
  - Cuộn dọc, có thanh kéo để nhảy trang.
  - **Đọc liền mạch:** tự nối chương sau vào cuối chương đang đọc.
  - Tự thu gọn trang quảng cáo của nhóm dịch.
  - Nhớ vị trí đọc.
- **Đọc offline:**
  - Tải từng chương, tải N chương, hoặc tải tất cả; tải tuần tự và hủy được.
  - Dữ liệu lưu trong IndexedDB, mở được app khi mất mạng nhờ service worker.
- **Quản lý chương:**
  - Lọc chương: chưa đọc / đã đọc / đã tải.
  - Chọn nhiều để đánh dấu đã đọc hoặc chưa đọc, xóa bản offline, hoặc tải về.
  - Nhảy tới chương đang đọc.
- **Tủ truyện:**
  - Ba tab: Theo dõi, Lịch sử, Đã tải; tìm kiếm trong cả ba tab.
  - Sắp xếp truyện theo dõi.
- **Khác:** giao diện sáng/tối, sao lưu và khôi phục dữ liệu, cài đặt như ứng dụng (PWA).

## Công nghệ

- **Frontend:** React 18, TypeScript, Vite 6, `motion` (animation).
- **Backend:** Express (`server/index.mjs`) làm API và proxy ảnh; `server/scraper.mjs` lấy dữ liệu từ nguồn truyện bằng `cheerio` + `impit`.
- **Lưu trữ:** `localStorage` (cài đặt, theo dõi, lịch sử) và IndexedDB (chương offline).

## Tải ảnh

Ảnh bìa và trang truyện tải thẳng từ CDN của nguồn (Cloudflare, có CORS, không chặn hotlink; trang đặt `referrer = no-referrer`). Chỉ khi CDN lỗi mới thử URL dự phòng rồi tới `/api/image` của server. Service worker lưu kết quả API: chương dùng stale-while-revalidate, danh sách/chi tiết ưu tiên mạng, quá 4s hoặc mất mạng thì dùng bản đã lưu.

## Tải chương offline

- App đang mở: tải trong trang, 4 ảnh song song, có timeout và thử lại; hàng đợi lưu trong `localStorage`, app bị đóng thì lần mở sau tải tiếp.
- App xuống nền khi đang tải hàng loạt (Chrome Android): các chương còn lại được giao cho **Background Fetch**, trình duyệt tải tiếp kể cả khi app đóng, có thông báo tiến độ. Service worker ghép ảnh theo chương rồi lưu vào IndexedDB; chương thiếu ảnh được tải lại bằng cách thường khi mở app. Trình duyệt không hỗ trợ (iOS, Firefox) thì dùng hàng đợi đã lưu như trên.

## Chạy trên máy

Cần Node.js 18 trở lên.

```bash
npm install
npm run dev
```

`npm run dev` chạy cùng lúc:

- API server tại `http://localhost:3001`
- Vite dev server tại `http://localhost:5173` (chuyển tiếp `/api` sang cổng 3001)

Mở `http://localhost:5173`.

## Build và chạy bản production

```bash
npm run build   # tsc -b && vite build → dist/
npm start       # Express phục vụ dist/ và /api tại cổng 3001
```

`npm run preview` chỉ phục vụ phần frontend, không có API.

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `3001` | Cổng của server Express |
| `UPSTREAM_BASE_URL` | URL nguồn mặc định trong `server/scraper.mjs` | Địa chỉ trang nguồn truyện |
| `UPSTREAM_PROXY_URL` | (trống) | Proxy dùng khi gọi tới nguồn |

## API

| Endpoint | Mô tả |
|---|---|
| `GET /api/health` | Kiểm tra server |
| `GET /api/genres` | Danh sách thể loại |
| `GET /api/list?tab=&genre=&categories=&status=&sort=&country=&page=` | Danh sách truyện |
| `GET /api/search?q=&page=` | Tìm truyện |
| `GET /api/suggest?q=` | Gợi ý tìm kiếm |
| `GET /api/comic/:slug` | Chi tiết truyện và danh sách chương |
| `GET /api/chapter/:chapterSlug` | Ảnh của một chương |
| `GET /api/image?url=` | Proxy ảnh (stream, cache lâu) — chỉ dùng dự phòng |

## Cấu trúc thư mục

```
api/index.mjs          Entry cho Vercel Serverless (dùng lại server/index.mjs)
server/index.mjs       Express: API, proxy ảnh, phục vụ dist/
server/scraper.mjs     Lấy và phân tích dữ liệu từ nguồn
src/App.tsx            Điều hướng (hash route), state chung, hàng đợi tải offline
src/components/        Các màn hình: Explore, Search, Library, Settings, ComicDetail, Reader
src/lib/api.ts         Gọi API
src/lib/storage.ts     localStorage + IndexedDB
src/lib/anim.tsx       Preset animation dùng chung
src/styles.css         Toàn bộ CSS, theme sáng/tối
public/                Service worker, manifest, icon, ảnh nền
```

## Deploy (Vercel)

`vercel.json` đã cấu hình sẵn:

- Build bằng `npm run build`, xuất ra `dist/`.
- Chuyển `/api/*` tới hàm serverless `api/index.mjs`.
- Đặt cache 1 năm cho `/assets/*`.

Chỉ cần import repo vào Vercel; khi đẩy lên `main`, Vercel tự deploy.

## Lưu ý

- Dữ liệu người dùng chỉ lưu trên trình duyệt. Xóa dữ liệu trang web là mất theo dõi, lịch sử và chương offline; hãy dùng tính năng sao lưu trong Cài đặt.
- Phông chữ Itim tải từ Google Fonts, nên khi offline lần đầu chữ có thể hiển thị khác.
