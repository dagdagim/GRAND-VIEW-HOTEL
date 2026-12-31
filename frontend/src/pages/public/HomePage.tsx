import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DayClock } from '../../components/public/DayClock';
import { HotelModel } from '../../components/public/HotelModel';
import { ShuttleRoute } from '../../components/public/ShuttleRoute';
import { ErrorState } from '../../components/common/PageStates';
import { useCurrency } from '../../context/CurrencyContext';
import { addDays, hotelToday } from '../../lib/dates';
import { Glide } from '../../lib/motion';
import { HALF, Picture, fetchAhead } from '../../lib/photos';
import { ROOM_PHOTO, usePublicRooms, whereRoomsAre } from '../../lib/rooms';
import { setSky, useSky } from '../../lib/sky';
import { SKIES, SKY_NAMES, addisTime, clock, ethiopianClock } from '../../three/skies';

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1400&q=75`;

/** A day at the hotel. The hours are those of the amenities page and the hotel's settings. */
const DAY = [
  { hour: 6, minute: 0, title: 'The rooftop pool opens', text: 'It is heated, and at this hour the light is just reaching the Entoto hills.', image: photo('1576013551627-0cc20b96c2a7') },
  { hour: 6, minute: 30, title: 'Breakfast at Abyssinia', text: 'Ethiopian and continental dishes, inside or on the terrace.', image: photo('1504754524776-8f4f37790ca0') },
  { hour: 8, minute: 0, title: 'Zoma spa begins', text: 'Frankincense and beeswax treatments, a wood sauna and a eucalyptus steam bath.', image: photo('1540555700478-4be289fbecef') },
  { hour: 14, minute: 0, title: 'Your room is ready', text: 'Coffee is part of the welcome, roasted and poured the Ethiopian way.', image: photo('1447933601403-0c6688de566e') },
  { hour: 19, minute: 0, title: 'Dinner at Abyssinia', text: 'Regional dishes from the clay pot, charcoal-grilled steak and fresh perch from Lake Tana.', image: photo('1414235077428-338989a2e8c0') },
  { hour: 23, minute: 0, title: 'The kitchen stays up', text: 'The restaurant closes. Room service carries on until morning, ordered from your phone.', image: photo('1578474846511-04ba529f0b88') }
];

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const { formatPrice } = useCurrency();
  const sky = useSky();
  const { rooms, loading, error, reload } = usePublicRooms();

  // ---- Dates ----
  const today = hotelToday();
  const [stay, setStay] = useState({ checkIn: today, checkOut: addDays(today, 2), guests: 2 });
  const changeCheckIn = (day: string) => {
    if (!day || day < today) return;
    setStay((old) => ({ ...old, checkIn: day, checkOut: old.checkOut <= day ? addDays(day, 1) : old.checkOut }));
  };
  const search = `checkIn=${stay.checkIn}&checkOut=${stay.checkOut}&guests=${stay.guests}`;

  // ---- The model and the room list ----
  const [roomId, setRoomId] = useState('');
  const room = rooms.find((item) => item._id === roomId) || rooms[0];
  // Have the photos ready before the visitor asks for them: the small ones of this page, and the first two of the rooms page
  useEffect(() => {
    const photos = rooms.map((item) => item.images?.[0] || ROOM_PHOTO);
    if (!photos.length) return;
    fetchAhead(photos, '8rem');
    fetchAhead(photos.slice(0, 2), HALF);
  }, [rooms]);
  const places = useMemo(() => room?.places || [], [room]);
  const [picture, setPicture] = useState(false);
  const modelProgress = useRef<(value: number) => void>(() => {});
  const picker = useRef<HTMLElement>(null);
  useEffect(() => {
    const update = () => {
      const top = picker.current?.getBoundingClientRect().top ?? window.innerHeight;
      modelProgress.current(1 - top / window.innerHeight);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  const pickPlace = ({ floor, spot }: { floor: number; spot: number }) => {
    const found = rooms.find((item) => item.places?.some((place) => place.floor === floor && place.spot === spot));
    if (!found) return;
    setRoomId(found._id);
    picker.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ---- The clock ----
  const [now, setNow] = useState(addisTime);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(addisTime()), 20_000);
    return () => window.clearInterval(timer);
  }, []);
  const [moment, setMoment] = useState(() => Math.max(0, DAY.reduce((last, item, i) => (item.hour * 60 + item.minute <= now.hour * 60 + now.minute ? i : last), 0)));
  // "Play the day" goes through the hours from the start, until the end or until the visitor picks one
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (moment === DAY.length - 1) return setPlaying(false);
    const timer = window.setTimeout(() => setMoment(moment + 1), 2600);
    return () => window.clearTimeout(timer);
  }, [playing, moment]);
  const pickMoment = (i: number) => {
    setPlaying(false);
    setMoment(i);
  };

  const label = 'mb-1.5 block text-sm font-medium text-ink';

  return (
    <main>
      <div id="hotel-model" className="relative">
        <div className="sticky top-0 h-[100svh]">
          <HotelModel progress={modelProgress} chosen={places} onPick={pickPlace} onPicture={() => setPicture(true)} />
        </div>

        <div className="pointer-events-none relative z-10 -mt-[100svh]">
          {/* First screen: what this is, and the dates */}
          <section className="mx-auto flex min-h-[100svh] max-w-[1360px] flex-col justify-between px-5 pb-5 pt-24 sm:px-10 sm:pb-10 lg:pt-32">
            <div className="max-w-[34rem] transition-colors duration-700" style={{ color: SKIES[sky].ink, textShadow: SKIES[sky].dark ? '0 1px 14px rgba(8,15,34,.55)' : undefined }}>
              <h1 className="text-[2.6rem] leading-[1.06] sm:text-6xl">
                {'Thirty-two rooms with a view of Entoto'.split(' ').map((word, i) => (
                  <React.Fragment key={word}>
                    <span className="lamp-word" style={{ animationDelay: `${150 + i * 110}ms` }}>
                      {word}
                    </span>{' '}
                  </React.Fragment>
                ))}
              </h1>
              <p className="mt-4 max-w-[26rem] text-[17px] leading-relaxed sm:mt-5 sm:text-lg">
                A hotel in Bole, five minutes from Addis Ababa airport by free shuttle.
              </p>
            </div>

            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  navigate(`/booking?${search}`);
                }}
                className="pointer-events-auto grid grid-cols-2 gap-3 rounded-[3px] bg-white p-4 text-ink shadow-[0_18px_50px_-20px_rgba(8,15,34,.55)] sm:p-5 lg:grid-cols-[10.5rem_10.5rem_6rem_auto]"
              >
                <label>
                  <span className={label}>Check-in</span>
                  <input type="date" required min={today} value={stay.checkIn} onChange={(e) => changeCheckIn(e.target.value)} className="site-input" />
                </label>
                <label>
                  <span className={label}>Check-out</span>
                  <input
                    type="date"
                    required
                    min={addDays(stay.checkIn, 1)}
                    value={stay.checkOut}
                    onChange={(e) => e.target.value > stay.checkIn && setStay({ ...stay, checkOut: e.target.value })}
                    className="site-input"
                  />
                </label>
                <label className="max-lg:flex max-lg:items-center max-lg:gap-3">
                  <span className={`${label} max-lg:mb-0`}>Adults</span>
                  <select value={stay.guests} onChange={(e) => setStay({ ...stay, guests: Number(e.target.value) })} className="site-input">
                    {[1, 2, 3, 4].map((count) => (
                      <option key={count}>{count}</option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="btn self-end whitespace-nowrap !px-5">
                  See free rooms
                </button>
              </form>

              <div className="pointer-events-auto rounded-[3px] bg-white p-1 text-ink sm:w-fit max-sm:empty:hidden">
                <p className="hidden px-3 pb-2 pt-2.5 text-[15px] sm:block">
                  It is {clock(now.hour, now.minute)} in Addis Ababa, {ethiopianClock(now.hour, now.minute)} on an Ethiopian clock
                </p>
                <div role="radiogroup" aria-label="Time of day in the picture" className={picture ? 'hidden' : 'relative flex'}>
                  <Glide on={sky} className="rounded-[2px] bg-pine" />
                  {SKY_NAMES.map((name) => (
                    <label key={name} data-on={sky === name} className="relative z-[1] flex-1 cursor-pointer">
                      <input type="radio" name="sky" value={name} checked={sky === name} onChange={() => setSky(name)} className="peer sr-only" />
                      <span className="flex min-h-[40px] items-center justify-center rounded-[2px] px-3 text-[15px] transition-colors duration-200 hover:bg-mist peer-checked:bg-transparent peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pine sm:px-4">
                        {SKIES[name].label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Second screen: choose a room, and see where it is */}
          <section ref={picker} aria-labelledby="pick-room" className="mx-auto flex min-h-[100svh] max-w-[1360px] items-end px-5 pb-5 pt-[46svh] sm:px-10 sm:pb-10 lg:items-center lg:pb-10 lg:pt-24">
            <div className="pointer-events-auto w-full rounded-[3px] bg-white p-5 shadow-[0_18px_50px_-20px_rgba(8,15,34,.55)] sm:p-7 lg:w-[27rem]">
              <h2 id="pick-room" className="text-[1.75rem] leading-tight sm:text-3xl">
                Find your window
              </h2>
              <p className="mt-1.5 text-moss max-sm:hidden">{picture ? 'Choose a room and check your dates.' : 'Choose a room, or tap a window in the picture.'}</p>

              {error ? (
                <ErrorState message={error} onRetry={reload} />
              ) : loading || !room ? (
                <div role="status" className="mt-5 space-y-3">
                  <span className="sr-only">Loading rooms</span>
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-10 animate-pulse bg-mist" />
                  ))}
                </div>
              ) : (
                <>
                  <div role="radiogroup" aria-label="Room type" className="relative mt-4 max-lg:-mx-5 max-lg:flex max-lg:gap-2 max-lg:overflow-x-auto max-lg:px-5 max-lg:pb-1 max-lg:scrollbar-none sm:max-lg:-mx-7 sm:max-lg:px-7">
                    <Glide on={room._id} className="rounded-[3px] bg-pine" />
                    {rooms.map((item) => (
                      <label key={item._id} data-on={item._id === room._id} className="relative z-[1] block cursor-pointer max-lg:shrink-0">
                        <input type="radio" name="room" checked={item._id === room._id} onChange={() => setRoomId(item._id)} className="peer sr-only" />
                        <span className="flex min-h-[46px] items-center justify-between gap-4 border-line transition-colors duration-200 peer-checked:border-transparent peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pine max-lg:rounded-[3px] max-lg:border max-lg:px-4 lg:border-b lg:px-3 lg:hover:bg-mist lg:peer-checked:hover:bg-transparent">
                          <span className="whitespace-nowrap">{item.name}</span>
                          <span className="whitespace-nowrap text-[15px] tabular-nums opacity-85 max-lg:hidden">{formatPrice(item.basePrice)}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  <div aria-live="polite" className="mt-5 flex gap-4">
                    <div className="h-24 w-24 shrink-0 bg-mist sm:h-28 sm:w-32">
                      <Picture key={room._id} src={room.images?.[0] || ROOM_PHOTO} sizes="8rem" alt="" className="h-full w-full animate-unroll object-cover" />
                    </div>
                    <div key={room._id} className="min-w-0 animate-from-right">
                      <p className="font-display text-xl leading-snug">{room.sizeSquareMeters} m², {room.bedType.toLowerCase()}</p>
                      <p className="mt-1 text-[15px] leading-snug text-moss">{whereRoomsAre(room.places)}</p>
                      <p className="mt-2 leading-snug">
                        {formatPrice(room.basePrice)} <span className="text-[15px] text-moss">a night, before tax and service</span>
                      </p>
                    </div>
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <Link to={`/booking?roomType=${room._id}&${search}`} className="btn !px-3">
                      Check dates
                    </Link>
                    <Link to={`/rooms?inside=${room._id}`} className="btn-line !px-3">
                      Look inside
                    </Link>
                  </div>
                </>
              )}
              <p className="mt-4 text-sm leading-snug text-moss">The hotel in the background is a computer picture. The real building may look different.</p>
            </div>
          </section>
        </div>
      </div>

      {/* A day at the hotel */}
      <section aria-labelledby="day" className="mx-auto max-w-[1360px] px-5 py-20 sm:px-10 sm:py-28">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-20">
          <div>
            <h2 id="day" className="scroll-mt-28 max-w-md text-4xl leading-[1.1] sm:text-[2.75rem]">
              A day here starts at twelve
            </h2>
            <p className="mt-4 max-w-md text-[17px] leading-relaxed text-moss">
              Ethiopian clocks count from sunrise, so six in the morning is twelve o’clock. Here is one day, told in both.
            </p>
            <div className="mt-6 flex items-center gap-5">
              <DayClock hour={DAY[moment].hour} minute={DAY[moment].minute} className="h-32 w-32 shrink-0 rounded-full border border-line lg:hidden" />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <button
                  type="button"
                  onClick={() => {
                    if (!playing) setMoment(0);
                    setPlaying(!playing);
                  }}
                  className="btn-line"
                >
                  {playing ? 'Stop the clock' : 'Play the day'}
                </button>
                <p className="max-w-[15rem] text-[15px] leading-snug text-moss">On the clock, the inner numbers are the Ethiopian hours.</p>
              </div>
            </div>
            <ol className="mt-8 border-t border-line">
              {DAY.map((item, i) => {
                const open = i === moment;
                return (
                  <li key={item.title} className="border-b border-line">
                    <button type="button" aria-expanded={open} onClick={() => pickMoment(i)} className="grid min-h-[56px] w-full grid-cols-[4.2rem_1fr_auto] items-baseline gap-3 py-3.5 text-left transition-colors hover:text-pine-soft">
                      <span className="tabular-nums">{clock(item.hour, item.minute)}</span>
                      <span className="font-display text-[1.35rem] leading-snug">{item.title}</span>
                      <span className="text-[15px] tabular-nums text-moss">{ethiopianClock(item.hour, item.minute)}</span>
                    </button>
                    <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                      <div className={`overflow-hidden ${open ? '' : 'invisible'}`}>
                        <p className="max-w-md pb-5 leading-relaxed text-moss lg:pl-[4.95rem]">{item.text}</p>
                        <Picture src={item.image} sizes={HALF} alt="" className="mb-6 aspect-[4/3] w-full bg-mist object-cover lg:hidden" />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <Link to="/amenities" className="link mt-8 inline-block py-2">
              Dining, spa and pool hours
            </Link>
          </div>
          <div className="relative hidden min-h-[640px] overflow-hidden bg-mist lg:block" aria-hidden>
            {DAY.map((item, i) => (
              <Picture
                key={item.title}
                src={item.image}
                alt=""
                sizes="50vw"
                className="absolute inset-0 h-full w-full object-cover transition-[clip-path] duration-700 ease-[cubic-bezier(.7,0,.2,1)]"
                style={{ clipPath: i <= moment ? 'inset(0)' : 'inset(100% 0 0 0)' }}
              />
            ))}
            <DayClock hour={DAY[moment].hour} minute={DAY[moment].minute} className="absolute bottom-7 left-7 h-52 w-52 drop-shadow-[0_10px_24px_rgba(8,15,34,.35)]" />
          </div>
        </div>
      </section>

      {/* Getting here */}
      <section aria-labelledby="way" className="bg-mist">
        <div className="mx-auto max-w-[1360px] px-5 py-20 sm:px-10 sm:py-24">
          <h2 id="way" className="scroll-mt-28 max-w-lg text-4xl leading-[1.1] sm:text-[2.75rem]">
            Off the plane, in your room
          </h2>
          <ShuttleRoute />
          <Link to="/contact" className="btn-line mt-12">
            Arrange a pickup
          </Link>
        </div>
      </section>
    </main>
  );
};
