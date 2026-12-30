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
        const [{ createHotelScene }] = await Promise.all([import('../../three/hotelScene'), document.fonts?.load('40px Marcellus').catch(() => null)]);
        if (!active || !holder.current) return;
        let wanted = 0;
        progress.current = (value) => (wanted = value);
        scene.current = createHotelScene(holder.current, {
          sky: latest.current.sky,
          still: lessMotion(),
          onReady: () => active && setState('ready'),
          onPick: (place) => latest.current.onPick(place)
        });
        progress.current = scene.current.setProgress;
        scene.current.setProgress(wanted);
        scene.current.setChosen(latest.current.chosen);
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
    </div>
  );
};
