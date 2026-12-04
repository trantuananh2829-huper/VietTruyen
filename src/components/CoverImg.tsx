import type { ImgHTMLAttributes } from 'react';
import { imageSources } from '../lib/api';
import { useImageChain } from '../lib/useImageChain';

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'> & {
  url?: string;
  fallbackUrl?: string;
};

// Ảnh bìa: tải thẳng từ CDN, lỗi mới rơi xuống proxy của server.
export function CoverImg({ url, fallbackUrl, ...rest }: Props) {
  const [src, onError] = useImageChain(imageSources(url, fallbackUrl));
  return <img loading="lazy" decoding="async" {...rest} src={src || undefined} onError={onError} />;
}
