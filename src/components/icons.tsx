import type { ReactNode, SVGProps } from 'react';

/**
 * Bộ icon vẽ tay (paper hand-drawn) tự vẽ bằng SVG — không dùng emoji,
 * không dùng lucide. Nét lượn nhẹ, bo tròn, hợp vibe giấy + doodle.
 */
export type DoodleIconProps = SVGProps<SVGSVGElement> & { size?: number };

function base(children: ReactNode, filled = false) {
  return function DoodleIcon({ size = 20, ...rest }: DoodleIconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'}
        strokeWidth={2.1}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...rest}
      >
        {children}
      </svg>
    );
  };
}

export const Compass = base(
  <>
    <path d="M12 3.2c4.8-.3 8.8 3.7 8.6 8.6-.2 4.8-3.8 8.9-8.7 8.7C7.2 20.3 3.2 16.6 3.4 11.8 3.6 7 7.2 3.4 12 3.2z" />
    <path d="M15.8 8.2 L13 13 L8.2 15.8" />
    <circle cx="12" cy="12" r="0.7" fill="currentColor" stroke="none" />
  </>
);

export const Search = base(
  <>
    <path d="M10.6 4.2c3.6-.3 6.9 2.4 6.7 6-.2 3.5-2.9 6.4-6.5 6.2-3.5-.2-6.3-3-6.1-6.5.2-3.4 2.5-5.5 5.9-5.7z" />
    <path d="M15.4 15.2 Q 18 17.8 20.6 20.4" />
  </>
);

export const BookMarked = base(
  <>
    <rect x="3.6" y="4" width="16.8" height="4.6" rx="2" transform="rotate(-1 12 6)" />
    <rect x="3.6" y="9.8" width="16.8" height="4.6" rx="2" transform="rotate(1 12 12)" />
    <rect x="3.6" y="15.6" width="16.8" height="4.6" rx="2" transform="rotate(-.6 12 18)" />
    <path d="M8 6.3h.01M8 12.1h.01M8 17.9h.01" />
  </>
);

export const Bookmark = base(
  <path d="M6.8 3.6c3.6-.3 7.2-.3 10.6.2.6.6.4 15.8-.2 16.4L12 15.7l-5.2 4.5c-.5-.6-.4-15.6 0-16.6z" />
);

export const BookmarkCheck = base(
  <>
    <path d="M6.8 3.6c3.6-.3 7.2-.3 10.6.2.6.6.4 15.8-.2 16.4L12 15.7l-5.2 4.5c-.5-.6-.4-15.6 0-16.6z" />
    <path d="M9 11.5l2.2 2.2L15.5 9.5" />
  </>
);

export const BookOpen = base(
  <>
    <path d="M12 6.5C10.5 4.8 8 4 5 4.2 3.8 4.3 3 5.2 3 6.4v13c0 1 .8 1.8 1.8 1.7 3-.3 5.5.4 7.2 2.1 1.7-1.7 4.2-2.4 7.2-2.1 1 .1 1.8-.7 1.8-1.7v-13c0-1.2-.8-2.1-2-2.2-3-.2-5.5.6-7 2.3z" />
    <path d="M12 6.5v16.7" />
  </>
);

export const Check = base(<path d="M4.5 12.8l5 5L19.5 6.8" />);

export const CheckCircle2 = base(
  <>
    <path d="M12 3.5c4.7-.3 8.6 3.5 8.4 8.4-.2 4.7-3.7 8.6-8.5 8.4-4.7-.2-8.4-3.7-8.4-8.4-.1-4.7 3.8-8.2 8.5-8.4z" />
    <path d="M8.2 12.3l2.6 2.6 5-5.4" />
  </>
);

export const ChevronLeft = base(<path d="M14.5 5.5L8 12l6.5 6.5" />);
export const ChevronRight = base(<path d="M9.5 5.5L16 12l-6.5 6.5" />);

export const Clock = base(
  <>
    <path d="M12 3.5c4.7-.3 8.6 3.5 8.4 8.4-.2 4.7-3.7 8.6-8.5 8.4-4.7-.2-8.4-3.7-8.4-8.4-.1-4.7 3.8-8.2 8.5-8.4z" />
    <path d="M12 7.2v5l3.4 2" />
  </>
);

export const Download = base(
  <>
    <path d="M12 4.2v10.3M7.6 11L12 15.4 16.4 11" />
    <path d="M4.8 18.4c4.8.4 9.6.4 14.4-.2" />
  </>
);

export const Upload = base(
  <>
    <path d="M12 15.2V4.8M7.6 8.8L12 4.4l4.4 4.4" />
    <path d="M4.8 18.4c4.8.4 9.6.4 14.4-.2" />
  </>
);

export const Eye = base(
  <>
    <path d="M2.5 12c2.8-4.6 6.2-6.8 9.5-6.8s6.7 2.2 9.5 6.8c-2.8 4.6-6.2 6.8-9.5 6.8S5.3 16.6 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </>
);

export const Flame = base(
  <path d="M12 2C12 2 5 8.5 5 14a7 7 0 0 0 14 0c0-2.5-1.5-4-2.5-5.5-.5 1.5-1.5 2.5-2.5 3C14.5 8 13.5 4.5 12 2z" />,
  true
);

export const HardDrive = base(
  <>
    <rect x="3" y="7" width="18" height="10" rx="3" transform="rotate(-.6 12 12)" />
    <path d="M7 11.6h.01M17 11.6h.01M7.2 14.4h9.6" />
  </>
);

export const Heart = base(
  <path d="M12 20.5C7 16.5 3.5 13.4 3.5 9.6 3.5 6.9 5.6 5 8 5c1.6 0 3.1.9 4 2.3C12.9 5.9 14.4 5 16 5c2.4 0 4.5 1.9 4.5 4.6 0 3.8-3.5 6.9-8.5 10.9z" />,
  true
);

export const List = base(
  <>
    <path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11" />
    <circle cx="4.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="4.5" cy="17.5" r="1" fill="currentColor" stroke="none" />
  </>
);

export const Loader2 = base(
  <>
    <path d="M20 12a8 8 0 1 1-2.5-5.8" />
    <path d="M20 3.5v4h-4" />
  </>
);

export const Megaphone = base(
  <>
    <path d="M4 10.5v3c0 1 .8 1.8 1.8 1.7l2.2-.3 9.5 4.6c.9.4 1.9-.3 1.8-1.3L18.5 6.5c-.1-1-1-1.6-1.9-1.3L7 9.7 5.8 9.4C4.8 9.3 4 9.7 4 10.5z" />
    <path d="M8 15.5V19c0 1 1 1.6 1.9 1.2L12 19" />
  </>
);

export const Moon = base(
  <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />
);

export const Play = base(
  <path d="M8.5 5.8c.4-.3 1-.2 1.3.2l7.4 6c.3.3.3.8 0 1.1l-7.4 5.6c-.4.3-1 .2-1.3-.2V5.8z" />,
  true
);

export const RefreshCw = base(
  <>
    <path d="M20 12a8 8 0 0 1-13.6 5.6M4 12a8 8 0 0 1 13.6-5.6" />
    <path d="M18.5 3.5v4h-4M5.5 20.5v-4h4" />
  </>
);

export const RotateCcw = base(
  <>
    <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
    <path d="M3.5 3.5v5h5" />
  </>
);

/** Cài đặt = bút chì (theo mẫu duyệt). */
export const Settings = base(
  <>
    <path d="M4.5 19.5 L5.5 14.8 L15.2 5.1c.8-.8 2-.8 2.8 0l.9.9c.8.8.8 2 0 2.8L9.2 18.5z" />
    <path d="M13.5 6.8l3.7 3.7" />
  </>
);

const sliders = (
  <>
    <path d="M4 6.5h16M4 12h16M4 17.5h16" />
    <circle cx="9" cy="6.5" r="2" fill="var(--surface, #fffdf4)" />
    <circle cx="15" cy="12" r="2" fill="var(--surface, #fffdf4)" />
    <circle cx="7.5" cy="17.5" r="2" fill="var(--surface, #fffdf4)" />
  </>
);
export const Settings2 = base(sliders);
export const SlidersHorizontal = base(sliders);

export const Smartphone = base(
  <>
    <rect x="7" y="3" width="10" height="18" rx="2.5" transform="rotate(-.8 12 12)" />
    <path d="M10.5 18h3" />
  </>
);

export const Sun = base(
  <>
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5 5l1.9 1.9M17.1 17.1L19 19M19 5l-1.9 1.9M6.9 17.1L5 19" />
  </>
);

export const Trash2 = base(
  <>
    <path d="M4.5 6.5h15M9.5 6V4.5c0-.8.7-1.5 1.5-1.5h2c.8 0 1.5.7 1.5 1.5V6M6.5 6.5l.8 12.2c.1 1 .9 1.8 1.9 1.8h5.6c1 0 1.8-.8 1.9-1.8l.8-12.2" />
    <path d="M10 10.5v6M14 10.5v6" />
  </>
);

export const WifiOff = base(
  <>
    <path d="M4.5 9.5a12 12 0 0 1 4-2.6M12 5.5c2.6 0 5 1 7.5 3.5M7.5 13a8 8 0 0 1 3-1.8M16.5 13a8 8 0 0 0-1.5-1.2M12 17.5h.01" />
    <path d="M3.5 3.5l17 17" />
  </>
);

export const X = base(<path d="M6 6l12 12M18 6L6 18" />);

export const ArrowLeft = base(<path d="M19.5 12h-15M8.5 6.5L3 12l5.5 5.5" />);

export const ArrowDownUp = base(
  <path d="M8 4.5v15M4.5 16L8 19.5 11.5 16M16 19.5v-15M12.5 8L16 4.5 19.5 8" />
);

/** Sao 4 cánh doodle (trang trí). */
export const Star = base(
  <path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" />,
  true
);

/** Mũi tên cong tay — "đọc tiếp đi, hay lắm đó". */
export const ArrowCurve = base(
  <>
    <path d="M3.5 3.5 C 9.5 4.5 14.5 8 16 14.5" />
    <path d="M11.8 11.8 L16 14.8 L19.5 10.8" />
  </>
);
