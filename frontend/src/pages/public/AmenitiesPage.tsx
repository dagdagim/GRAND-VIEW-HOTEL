import React from 'react';
import { Link } from 'react-router-dom';
import { Photo } from '../../lib/motion';
import { HALF } from '../../lib/photos';

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1400&q=75`;

const PLACES = [
  {
    id: 'dining',
    title: 'Abyssinia restaurant and terrace',
    text: 'Regional Ethiopian dishes simmered in clay pots, steak aged for 28 days and grilled over charcoal, and fresh perch from Lake Tana.',
    hours: ['06:30 to 23:00, every day', 'Room service day and night'],
    image: photo('1517248135467-4c7edcad34c4')
  },
  {
    id: 'pool',
    title: 'Rooftop pool',
    text: 'A heated pool on the roof, looking over Bole to the Entoto hills. The bar beside it serves drinks and small plates at sunset.',
    hours: ['06:00 to 22:00, every day'],
    image: photo('1576013551627-0cc20b96c2a7')
  },
  {
    id: 'spa',
    title: 'Zoma spa',
    text: 'Body treatments with frankincense, myrrh and beeswax, then a Finnish wood sauna or a eucalyptus steam bath.',
    hours: ['08:00 to 21:00, every day'],
    image: photo('1540555700478-4be289fbecef')
  },
  {
    id: 'lounge',
    title: 'Executive lounge',
    text: 'For guests in the suites: meeting rooms, high tea, afternoon snacks and someone to help with documents and calls.',
    hours: ['Open day and night, with your key card'],
    image: photo('1551632436-cbf8dd35adfa')
  },
  {
    id: 'fitness',
    title: 'Gym',
    text: 'Technogym cardio machines, free weights and lifting racks. Personal trainers are on staff for private sessions.',
    hours: ['Open day and night for hotel guests'],
    image: photo('1534438327276-14e5300c3a48')
  },
  {
    id: 'transit',
    title: 'Airport shuttle',
    text: 'A free ride between Bole International Airport and the hotel, with help for your bags.',
    hours: ['Every 30 minutes, day and night'],
    image: photo('1449965408869-eaa3f722e40d')
  }
];

export const AmenitiesPage: React.FC = () => (
  <main className="mx-auto max-w-[1360px] px-5 pb-24 pt-12 sm:px-10 sm:pt-16">
    <h1 className="text-[2.6rem] leading-[1.06] sm:text-6xl">Dining, spa and pool</h1>
    <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-moss">Everything you can use during your stay, and when it is open.</p>

    <ul className="mt-12 grid gap-x-10 gap-y-16 sm:mt-16 lg:grid-cols-12 lg:gap-y-24">
      {PLACES.map((place, i) => (
        // Wide, then narrow and hanging lower: 7 + 5, 5 + 7, 7 + 5
        <li key={place.id} id={place.id} className={`scroll-mt-28 ${[0, 3, 4].includes(i) ? 'lg:col-span-7' : 'lg:col-span-5'} ${i % 2 ? 'lg:pt-24' : ''}`}>
          <Photo src={place.image} first={!i} sizes={HALF} className={`w-full ${[0, 3, 4].includes(i) ? 'aspect-[3/2]' : 'aspect-[4/3] lg:aspect-[4/5]'}`} />
          <h2 className="mt-5 text-[1.75rem] leading-tight">{place.title}</h2>
          {place.hours.map((line) => (
            <p key={line} className="mt-1 text-pine">
              {line}
            </p>
          ))}
          <p className="mt-3 max-w-lg leading-relaxed text-moss">{place.text}</p>
        </li>
      ))}
    </ul>

    <div className="mt-20 flex flex-wrap items-center gap-4 border-t border-line pt-10 sm:mt-28">
      <p className="mr-auto font-display text-2xl sm:text-3xl">Come and see for yourself</p>
      <Link to="/booking" className="btn">
        Book a room
      </Link>
      <Link to="/contact" className="btn-line">
        Ask a question
      </Link>
    </div>
  </main>
);
