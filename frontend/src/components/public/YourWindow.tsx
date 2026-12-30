import React from 'react';
import { useSeen } from '../../lib/motion';
import { usePublicRooms, whereRoomsAre } from '../../lib/rooms';

/** The front of the hotel, with the windows of the booked room type coming on. Left out when we do not know where they are. */
export const YourWindow: React.FC<{ roomName?: string }> = ({ roomName }) => {
  const { rooms } = usePublicRooms();
  const room = rooms.find((item) => item.name === roomName);
  return room?.places?.length ? <Front name={room.name} places={room.places} /> : null;
};

const Front: React.FC<{ name: string; places: { floor: number; spot: number }[] }> = ({ name, places }) => {
  const [front, seen] = useSeen<HTMLElement>(0.4);
  return (
    <figure ref={front} className="no-print overflow-hidden rounded-[3px] bg-pine-dark text-white sm:flex sm:items-center">
      <svg viewBox="0 0 232 124" aria-hidden className="w-full sm:w-3/5">
        <path d="M0 124v-22l26-16 30 12 34-26 40 22 36-18 30 14 36-20v54z" fill="#1d372f" />
        <path d="M30 124V16h172v108z" fill="#24423a" />
        <path d="M24 11h184v6H24z" fill="#3d6156" />
        <path d="M106 124v-14h20v14z" fill="#e8b454" />
        {[4, 3, 2, 1].flatMap((floor) =>
          Array.from({ length: 8 }, (_, i) => {
            const yours = places.findIndex((place) => place.floor === floor && place.spot === i + 1);
            const box = { x: 40 + i * 19.7, y: 25 + (4 - floor) * 21, width: 14, height: 13 };
            return (
              <React.Fragment key={`${floor}-${i}`}>
                <rect {...box} fill="#162c26" />
                {yours >= 0 && seen && <rect {...box} fill="#e8b454" className="lit" style={{ animationDelay: `${700 + yours * 160}ms` }} />}
              </React.Fragment>
            );
          })
        )}
      </svg>
      <figcaption className="p-5 sm:p-6">
        <p className="font-display text-xl leading-snug">{places.length === 1 ? 'This window will be yours' : 'One of these windows will be yours'}</p>
        <p className="mt-1.5 text-sm text-white/75">
          {name}, {whereRoomsAre(places)}
        </p>
      </figcaption>
    </figure>
  );
};
