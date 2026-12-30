import React from 'react';
import list from './photos.json';

/**
 * The website's own photos, made small by "npm run photos" (see scripts/photos.mjs). Rooms in the database still name the
 * Unsplash address of the same photo, so a photo is found by the last part of its address.
 */
interface Entry {
  version: string;
  widths: number[];
  ratio: number;
  preview: string;
}
const PHOTOS = list as Record<string, Entry>;

const find = (src: string) => {
  const name = src.split(/[?#]/)[0].split('/').pop()!.replace(/^photo-/, '').replace(/\.\w+$/, '');
  const entry = PHOTOS[name];
  return entry && { ...entry, name };
};

/** The sizes of a photo that is offered in several widths. Very sharp phone screens get two pixels per dot, not three. */
export const FULL = '(max-width: 640px) and (min-resolution: 2.5dppx) 66vw, 100vw';
export const HALF = '(max-width: 640px) and (min-resolution: 2.5dppx) 66vw, (max-width: 1023px) 100vw, 60vw';

const files = (src: string) => {
  const own = find(src);
  if (own) {
    const file = `/photos/${own.name}.${own.version}`;
    return { avif: own.widths.map((width) => `${file}-${width}.avif ${width}w`).join(', '), src: `${file}.webp`, preview: `url(data:image/webp;base64,${own.preview})` };
  }
  if (/^https:\/\/images\.unsplash\.com\/.*[?&]w=\d+/.test(src)) {
    return { src, srcSet: [480, 800, 1200, 1600].map((width) => `${src.replace(/([?&]w=)\d+/, `$1${width}`)} ${width}w`).join(', ') };
  }
  return { src };
};

/** The blurred version of a photo, as a background. It is part of the page, so it is there at once. */
export const previewOf = (src: string): React.CSSProperties => {
  const { preview } = files(src);
  return preview ? { backgroundImage: preview, backgroundSize: 'cover', backgroundPosition: 'center' } : {};
};

type PictureProps = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string;
  sizes: string;
  /** Seen first: load it before everything else. Other photos load shortly before they come into view. */
  first?: boolean;
};

/** A photo in the size this screen needs, in the smallest format the browser knows. */
export const Picture = React.forwardRef<HTMLImageElement, PictureProps>(({ src, sizes, first, alt = '', style, ...image }, ref) => {
  const { avif, srcSet, src: file } = files(src);
  // React 18 only knows this attribute in lower case
  const order = { fetchpriority: first ? 'high' : undefined } as object;
  return (
    <picture className="contents">
      {/* Not drawn, but in a grid or flex row it would take a place of its own */}
      {avif && <source className="hidden" type="image/avif" srcSet={avif} sizes={sizes} />}
      <img ref={ref} {...order} alt={alt} loading={first ? 'eager' : 'lazy'} decoding="async" sizes={srcSet && sizes} srcSet={srcSet} src={file} {...image} style={{ ...previewOf(src), ...style }} />
    </picture>
  );
});

/** Fetches photos the visitor is likely to see next, once the page itself has nothing left to do. */
export const fetchAhead = (photos: string[], sizes: string) => {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || /2g/.test(connection?.effectiveType || '')) return;
  // Not at once: the photos on the screen come first
  const start = () =>
    photos.forEach((photo) => {
      const { avif, srcSet, src } = files(photo);
      const image = new Image();
      (image as HTMLImageElement & { fetchPriority?: string }).fetchPriority = 'low';
      image.sizes = sizes;
      if (avif || srcSet) image.srcset = (avif || srcSet)!;
      else image.src = src;
    });
  // Safari has no idle callback
  const soon = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(start, { timeout: 3000 }) : start());
  const later = () => setTimeout(soon, 1200);
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
};
