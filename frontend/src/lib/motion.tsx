import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Picture, previewOf } from './photos';

/** The visitor asked their device for less movement. */
export const lessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** True from the moment the element first comes into view. */
export const useSeen = <T extends Element>(share = 0.2) => {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => lessMotion() || !('IntersectionObserver' in window));
  useEffect(() => {
    const element = ref.current;
    if (seen || !element) return;
    const watch = new IntersectionObserver(
      ([entry]) => {
        // Also when it was jumped over, so nothing above the visitor is still waiting
        if (entry.isIntersecting || entry.boundingClientRect.bottom < 0) setSeen(true);
      },
      { threshold: share }
    );
    watch.observe(element);
    return () => watch.disconnect();
  }, [seen, share]);
  return [ref, seen] as const;
};

/**
 * A photo that opens like a shutter when it comes into view, then drifts a little while scrolling.
 * Behind the shutter is a blurred preview until the photo itself has arrived. The first photo of a page has no shutter.
 */
export const Photo: React.FC<Omit<React.ComponentProps<typeof Picture>, 'className' | 'ref'> & { className: string }> = ({ className, src, first, ...image }) => {
  const [box, seen] = useSeen<HTMLDivElement>(0.12);
  const img = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (img.current?.complete) setLoaded(true);
  }, []);
  return (
    <div ref={box} data-open={first || seen || undefined} data-loaded={loaded || undefined} style={previewOf(src)} className={`photo bg-mist ${className}`}>
      <Picture ref={img} src={src} first={first} {...image} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
    </div>
  );
};

/** Counts to a number inside a short text such as "ETB 12,400" or "45%", from the number shown before. */
export const Count: React.FC<{ value: string | number }> = ({ value }) => {
  const text = String(value);
  const match = /\d[\d,]*(\.\d+)?/.exec(text);
  const goal = match ? Number(match[0].replace(/,/g, '')) : 0;
  const reached = useRef(0);
  const at = (amount: number) =>
    match
      ? text.slice(0, match.index) +
        amount.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: match[1] ? match[1].length - 1 : 0 }) +
        text.slice(match.index + match[0].length)
      : text;
  const [shown, setShown] = useState(() => (lessMotion() ? text : at(0)));

  useLayoutEffect(() => {
    const from = reached.current;
    if (!match || lessMotion() || from === goal) {
      reached.current = goal;
      setShown(text);
      return;
    }
    let frame = 0;
    let start = 0;
    const step = (time: number) => {
      start ||= time;
      const part = Math.min(1, (time - start) / 650);
      reached.current = part === 1 ? goal : from + (goal - from) * (1 - (1 - part) ** 3);
      setShown(part === 1 ? text : at(reached.current));
      if (part < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // The text says everything the count needs
  }, [text]);

  return <>{shown}</>;
};

/** A list or grid whose items arrive one after the other, and slide to their new place when the list changes. */
export const Flow: React.FC<{ as?: 'div' | 'ul'; className?: string; children: React.ReactNode }> = ({ as: Tag = 'div', className = '', children }) => {
  const box = useRef<HTMLElement>(null);
  const places = useRef(new Map<Element, [number, number]>());
  const look = () => new Map([...(box.current?.children || [])].map((item) => [item, [(item as HTMLElement).offsetLeft, (item as HTMLElement).offsetTop] as [number, number]]));

  useLayoutEffect(() => {
    const before = places.current;
    places.current = look();
    if (lessMotion()) return;
    places.current.forEach(([x, y], item) => {
      const old = before.get(item);
      if (!old || (old[0] === x && old[1] === y)) return;
      item.animate([{ transform: `translate(${old[0] - x}px, ${old[1] - y}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
  });
  // A narrower window moves things too, but that is not a change worth showing
  useEffect(() => {
    const watch = new ResizeObserver(() => (places.current = look()));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  return React.createElement(Tag, { ref: box, className: `deal relative ${className}` }, children);
};

/** The mark behind the chosen item. It slides to the item with data-on="true" in the same parent, which must be positioned. */
export const Glide: React.FC<{ on: unknown; className: string }> = ({ on, className }) => {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = mark.current!;
    const box = element.parentElement!;
    const place = () => {
      const item = box.querySelector<HTMLElement>('[data-on="true"]');
      const from = box.getBoundingClientRect();
      const to = item?.getBoundingClientRect();
      element.style.opacity = to?.width ? '1' : '0';
      if (!to?.width) return;
      element.style.width = `${to.width}px`;
      element.style.height = `${to.height}px`;
      element.style.transform = `translate(${to.left - from.left - box.clientLeft + box.scrollLeft}px, ${to.top - from.top - box.clientTop + box.scrollTop}px)`;
    };
    place();
    const ready = requestAnimationFrame(() => (element.dataset.ready = 'true')); // no slide on the first showing
    const watch = new ResizeObserver(place);
    watch.observe(box);
    // A count that arrives later makes the chosen item wider
    const item = box.querySelector('[data-on="true"]');
    if (item) watch.observe(item);
    return () => {
      cancelAnimationFrame(ready);
      watch.disconnect();
    };
  }, [on]);
  return <span ref={mark} aria-hidden className={`glide ${className}`} />;
};

/** A small hotel whose windows light up while something loads. */
export const HotelLoader: React.FC = () => (
  <svg viewBox="0 0 44 56" className="h-14 w-11" aria-hidden>
    <path d="M2 56V6h40v50z" fill="#24423a" />
    <path d="M0 3h44v4H0z" fill="#162c26" />
    {Array.from({ length: 12 }, (_, i) => (
      <rect key={i} x={8 + (i % 3) * 11} y={12 + Math.floor(i / 3) * 11} width="6" height="7" fill="#e8b454" className="lit-loop" style={{ animationDelay: `${((i * 5) % 12) * 130}ms` }} />
    ))}
  </svg>
);
