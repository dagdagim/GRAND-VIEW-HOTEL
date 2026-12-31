import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RoomModel } from '../../components/public/RoomModel';
import { ErrorState, LoadingCards } from '../../components/common/PageStates';
import { useCurrency } from '../../context/CurrencyContext';
import { Photo } from '../../lib/motion';
import { HALF } from '../../lib/photos';
import { ROOM_PHOTO, usePublicRooms, whereRoomsAre, type PublicRoom } from '../../lib/rooms';
import { roomKind } from '../../three/roomKinds';

export const RoomsPage: React.FC = () => {
  const { formatPrice } = useCurrency();
  const { rooms, loading, error, reload } = usePublicRooms();
  const [params] = useSearchParams();
  // Only one 3D room at a time
  const [insideId, setInsideId] = useState(params.get('inside') || '');
  const [dark, setDark] = useState(false);
  const wanted = useRef(params.get('inside'));

  // Coming from "Look inside" on the home page: go straight to that room
  useEffect(() => {
    if (!rooms.length || !wanted.current) return;
    document.getElementById(`room-${wanted.current}`)?.scrollIntoView({ block: 'start' });
    wanted.current = null;
  }, [rooms]);

  const picture = (room: PublicRoom, first: boolean) => {
    const inside = insideId === room._id;
    const choice = 'min-h-[44px] px-4 text-[15px] transition-colors duration-200';
    return (
      <div className="relative aspect-[4/3] overflow-hidden bg-mist lg:aspect-[3/2]">
        {inside ? (
          <RoomModel room={room} sky={dark ? 'night' : 'midday'} />
        ) : (
          <Photo src={room.images?.[0] || ROOM_PHOTO} alt={room.name} first={first} sizes={HALF} className="h-full w-full" />
        )}
        <div className="absolute bottom-3 left-3 flex rounded-[3px] bg-white p-1">
          <button type="button" aria-pressed={!inside} onClick={() => setInsideId('')} className={`${choice} rounded-[2px] ${inside ? 'hover:bg-mist' : 'bg-pine text-white'}`}>
            Photo
          </button>
          <button type="button" aria-pressed={inside} onClick={() => setInsideId(room._id)} className={`${choice} rounded-[2px] ${inside ? 'bg-pine text-white' : 'hover:bg-mist'}`}>
            Look inside in 3D
          </button>
        </div>
        {inside && (
          <button type="button" aria-pressed={dark} onClick={() => setDark(!dark)} className={`${choice} absolute right-3 top-3 rounded-[3px] bg-white hover:bg-mist`}>
            {dark ? 'See it by day' : 'See it at night'}
          </button>
        )}
      </div>
    );
  };

  return (
    <main className="mx-auto max-w-[1360px] px-5 pb-24 pt-12 sm:px-10 sm:pt-16">
      <h1 className="text-[2.6rem] leading-[1.06] sm:text-6xl">Rooms and suites</h1>
      <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-moss">
        Compare beds, size and price, and look inside in 3D to feel the space before you choose.
      </p>

      <div className="mt-12 sm:mt-16">
        {loading ? (
          <LoadingCards cards={3} label="Loading rooms" className="space-y-6" />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : (
          <ul className="space-y-20 sm:space-y-28">
            {rooms.map((room, i) => (
              <li key={room._id} id={`room-${room._id}`} className="grid scroll-mt-24 gap-7 lg:grid-cols-[1.55fr_1fr] lg:gap-14">
                <div>
                  {picture(room, i === 0)}
                  {insideId === room._id && (
                    <p className="mt-2 text-[15px] text-moss">
                      {roomKind(room).exact
                        ? `Drag to turn. The floor has its real size, ${room.sizeSquareMeters} m²; the furniture is an example.`
                        : `Drag to turn. This is a similar room of ${roomKind(room).size} m²; yours has ${room.sizeSquareMeters} m². The furniture is an example.`}
                    </p>
                  )}
                </div>
                <div className="flex flex-col lg:py-2">
                  <h2 className="text-3xl leading-tight sm:text-[2.1rem]">{room.name}</h2>
                  <p className="mt-3 leading-relaxed text-moss">{room.description}</p>
                  <dl className="mt-6 border-t border-line">
                    {[
                      ['Size', `${room.sizeSquareMeters} m²`],
                      ['Bed', room.bedType],
                      ['Sleeps', `Up to ${room.maxOccupancy}`],
                      ['Meals', room.mealPlan],
                      ['Where', whereRoomsAre(room.places)]
                    ]
                      .filter(([, value]) => value)
                      .map(([label, value]) => (
                        <div key={label} className="grid grid-cols-[5.5rem_1fr] gap-3 border-b border-line py-2.5">
                          <dt className="text-moss">{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                  </dl>
                  <p className="mt-4 text-[15px] leading-relaxed text-moss">Also in the room: {room.amenities.join(', ')}.</p>
                  <div className="mt-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 lg:mt-auto lg:pt-7">
                    <p>
                      <span className="block font-display text-[1.7rem] leading-tight">{formatPrice(room.basePrice)}</span>
                      <span className="text-[15px] text-moss">a night, before tax and service</span>
                    </p>
                    <Link to={`/booking?roomType=${room._id}`} className="btn">
                      Check dates
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
};
