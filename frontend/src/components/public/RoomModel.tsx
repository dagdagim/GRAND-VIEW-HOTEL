import React, { useEffect, useRef, useState } from 'react';
import type { PublicRoom } from '../../lib/rooms';
import { lessMotion } from '../../lib/motion';
import type { RoomScene } from '../../three/roomScene';
import type { SkyName } from '../../three/skies';

/** A turnable 3D picture of one room. */
export const RoomModel: React.FC<{ room: PublicRoom; sky: SkyName }> = ({ room, sky }) => {
  const holder = useRef<HTMLDivElement>(null);
  const scene = useRef<RoomScene | null>(null);
  const firstSky = useRef(sky);
  firstSky.current = sky;
  const [state, setState] = useState<'waiting' | 'ready' | 'failed'>('waiting');

  useEffect(() => {
    let active = true;
    import('../../three/roomScene')
      .then(async ({ createRoomScene }) => {
        if (!active || !holder.current) return;
        const made = await createRoomScene(holder.current, room, { sky: firstSky.current, still: lessMotion(), onReady: () => active && setState('ready') });
        if (!active) return made.dispose();
        scene.current = made;
        made.setSky(firstSky.current);
      })
      .catch(() => active && setState('failed'));
    return () => {
      active = false;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [room]);

  useEffect(() => scene.current?.setSky(sky), [sky]);

  return (
    <div className="absolute inset-0 bg-mist">
      <div ref={holder} className="h-full w-full" />
      {state !== 'ready' && (
        <p role="status" className="absolute inset-0 flex items-center justify-center px-6 text-center text-moss">
          {state === 'failed' ? 'This device cannot show the 3D room. The photo and the list tell you the same.' : 'Setting up the room…'}
        </p>
      )}
    </div>
  );
};
