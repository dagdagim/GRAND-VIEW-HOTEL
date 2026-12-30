import React from 'react';
import { Link } from 'react-router-dom';
import { Photo } from '../../lib/motion';
import { FULL } from '../../lib/photos';

export const OffersPage: React.FC = () => {
  const offers = [
    {
      title: 'A week or longer',
      discount: '15% off from 7 nights',
      description: 'For envoys, consultants and anyone staying on. Laundry, a meeting room and a private airport transfer are included.',
      code: 'DIPLOMAT2026',
      perks: [
        'Breakfast in the lounge every day',
        'Laundry and pressing, up to 3 items a day',
        'A meeting room for four, 2 hours a day',
        'Early check-in, and check-out as late as 16:00'
      ],
      image: 'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1200&q=80'
    },
    {
      title: 'A weekend on the roof',
      discount: 'Dinner for two and a massage included',
      description: 'Friday to Sunday in the Deluxe King Suite, with a three-course dinner for two at Abyssinia and an hour’s massage.',
      code: 'WEEKENDRETREAT',
      perks: [
        'Three-course dinner at Abyssinia',
        'ETB 2,500 to spend at the spa',
        'A bottle of Rift Valley wine when you arrive',
        'A cabana by the rooftop pool'
      ],
      image: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80'
    },
    {
      title: 'One night between flights',
      discount: 'Check in and out at any hour',
      description: 'For passengers changing planes at Bole. Quick check-in, a place for your bags and the shuttle whenever you need it.',
      code: 'TRANSITBOLE',
      perks: [
        'Check-in and check-out at any hour',
        'Shuttle to the terminal every 30 minutes',
        'Early breakfast from 04:00',
        'Fast Wi-Fi for work'
      ],
      image: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80'
    }
  ];

  return (
    <main className="mx-auto max-w-[1360px] px-5 pb-24 pt-12 sm:px-10 sm:pt-16">
      <h1 className="text-[2.6rem] leading-[1.06] sm:text-6xl">Offers</h1>
      <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-moss">
        Choose an offer and book as usual. Reception checks the code and confirms your price and extras with you.
      </p>

      <ul className="mt-12 border-t border-line sm:mt-16">
        {offers.map((offer, i) => (
          <li key={offer.code} className="grid gap-6 border-b border-line py-10 sm:py-12 lg:grid-cols-[minmax(0,20rem)_1fr_1fr] lg:gap-12">
            <Photo src={offer.image} first={!i} sizes={`(max-width: 1023px) ${FULL}, 20rem`} className="aspect-[4/3] w-full" />
            <div>
              <h2 className="text-[1.75rem] leading-tight">{offer.title}</h2>
              <p className="mt-2 text-pine">{offer.discount}</p>
              <p className="mt-3 leading-relaxed text-moss">{offer.description}</p>
            </div>
            <div className="flex flex-col">
              <ul className="space-y-2">
                {offer.perks.map((perk) => (
                  <li key={perk} className="flex gap-3">
                    <span aria-hidden className="mt-[9px] h-[7px] w-[7px] shrink-0 rotate-45 bg-lamp" />
                    {perk}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 lg:mt-auto lg:pt-6">
                <Link to={`/booking?promo=${offer.code}`} className="btn">
                  Book this offer
                </Link>
                <p className="text-[15px] text-moss">
                  Code <strong className="font-semibold text-ink">{offer.code}</strong>
                </p>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
};
