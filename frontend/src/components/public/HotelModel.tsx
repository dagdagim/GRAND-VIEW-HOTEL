import React, { useEffect, useRef, useState } from 'react';
import type { HotelScene, Place } from '../../three/hotelScene';
import { SKIES } from '../../three/skies';
import { lessMotion } from '../../lib/motion';
import { setSky, useSky } from '../../lib/sky';

/**
 * The 3D hotel behind the top of the home page. The sky is painted at once with CSS;
 * three.js is fetched after the page itself has loaded, and a picture takes its place if 3D is not possible.
 */
export const HotelModel: React.FC<{
  progress: React.MutableRefObject<(value: number) => void>;
  chosen: Place[];
  onPick: (place: Place) => void;
  /** 3D is not possible here: an evening picture is shown instead */
  onPicture: () => void;
}> = ({ progress, chosen, onPick, onPicture }) => {
  const sky = useSky();
  const holder = useRef<HTMLDivElement>(null);
  const scene = useRef<HotelScene | null>(null);
  const latest = useRef({ sky, chosen, onPick, onPicture });
  latest.current = { sky, chosen, onPick, onPicture };
  const [state, setState] = useState<'waiting' | 'ready' | 'picture'>('waiting');

  useEffect(() => {
    let active = true;
    const showPicture = () => {
      setSky('evening');
      setState('picture');
      latest.current.onPicture();
    };
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData) {
      showPicture();
      return;
    }
    const start = async () => {
      try {
        const { createHotelScene } = await import('../../three/hotelScene');
        if (!active || !holder.current) return;
        let wanted = 0;
        progress.current = (value) => (wanted = value);
        const made = await createHotelScene(holder.current, {
          sky: latest.current.sky,
          still: lessMotion(),
          onReady: () => active && setState('ready'),
          onPick: (place) => latest.current.onPick(place)
        });
        if (!active) return made.dispose();
        scene.current = made;
        progress.current = made.setProgress;
        made.setProgress(wanted);
        made.setSky(latest.current.sky);
        made.setChosen(latest.current.chosen);
        window.dispatchEvent(new Event('scroll'));
      } catch {
        if (active) showPicture();
      }
    };
    const begin = () => window.setTimeout(start, 60);
    if (document.readyState === 'complete') begin();
    else window.addEventListener('load', begin, { once: true });
    return () => {
      active = false;
      window.removeEventListener('load', begin);
      progress.current = () => {};
      scene.current?.dispose();
      scene.current = null;
    };
  }, [progress]);

  useEffect(() => scene.current?.setSky(sky), [sky]);
  useEffect(() => scene.current?.setChosen(chosen), [chosen]);

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: `linear-gradient(${SKIES[sky].top}, ${SKIES[sky].horizon} 62%)` }}>
      {state === 'picture' && <img src="/hotel-model.webp" alt="" className="h-full w-full object-cover object-[70%_50%]" />}
      <div ref={holder} className={`h-full w-full transition-opacity duration-700 ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`} />
      {/* Evening and night: a shade at the top, so the white menu and headline stay readable over pink clouds and lit windows */}
      <div aria-hidden className={`sky-shade pointer-events-none absolute inset-0 transition-opacity duration-700 ${SKIES[sky].dark ? 'opacity-100' : 'opacity-0'}`} />
    </div>
  );
};
