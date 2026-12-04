import { useCallback, useEffect, useState } from 'react';

// Tải ảnh theo danh sách nguồn: lỗi thì chuyển sang nguồn kế tiếp.
// Trả về src hiện tại (rỗng khi hết nguồn) và handler onError.
export function useImageChain(sources: string[]): [string, () => void] {
  const key = sources.join('\n');
  const [idx, setIdx] = useState(0);
  useEffect(() => setIdx(0), [key]);
  const onError = useCallback(() => setIdx((i) => i + 1), []);
  return [sources[idx] ?? '', onError];
}
