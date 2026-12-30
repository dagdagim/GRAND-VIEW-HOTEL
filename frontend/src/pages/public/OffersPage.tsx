import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';

export const OffersPage: React.FC = () => {
  const offers = [
    {
      title: 'Diplomatic Long-Stay Privilege',
      discount: '15% OFF Extended Stays (7+ Nights)',
      description: 'Designed for international envoys, consultants, and embassy officials. Includes executive laundry, club lounge meeting room access, and private airport limousine transfer.',
      code: 'DIPLOMAT2026',
      perks: [
        'Complimentary Daily Executive Club Breakfast',
        'Daily Laundry & Pressing Service (Up to 3 items)',
        'Private 4-Person Meeting Room (2 hrs daily)',
        'Guaranteed Early Check-in & Late 16:00 Checkout'
      ],
      image: 'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1200&q=80'
    },
    {
      title: 'Weekend Skyline Retreat',
      discount: 'Complimentary Dinner & Spa Credit',
      description: 'Escape the city rush. Enjoy Friday to Sunday luxury in our Deluxe King Suite with complimentary 3-course dinner for two at Abyssinia and 60-minute botanical massage.',
      code: 'WEEKENDRETREAT',
      perks: [
        '3-Course Chef Tasting Dinner at Abyssinia',
        'ETB 2,500 Botanical Spa Treatment Voucher',
        'Chilled Ethiopian Rift Valley Wine on Arrival',
        'Complimentary Rooftop Infinity Pool Cabana'
      ],
      image: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80'
    },
    {
      title: 'Corporate Transit Special',
      discount: 'Seamless Overnight Transit Experience',
      description: 'Ideal for passengers connecting through Ethiopian Airlines Bole hub. Express check-in, 24/7 baggage care, and instant airport shuttle connectivity.',
      code: 'TRANSITBOLE',
      perks: [
        '24-Hour Flexible Check-in / Check-out',
        'Direct Terminal Shuttle every 30 minutes',
        'Express Continental Breakfast from 04:00 AM',
        'High-Speed Wi-Fi 6 for remote productivity'
      ],
      image: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80'
    }
  ];

  return (
    <div className="min-h-screen bg-stone-50 py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-8">
        <header className="mb-10 max-w-2xl">
          <h1 className="font-serif text-4xl font-bold text-stone-900">Offers</h1>
          <p className="mt-3 text-base leading-relaxed text-stone-600">
            Choose an offer and book as usual. Reception checks the offer code and confirms your price and extras with you.
          </p>
        </header>

        <ul className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {offers.map((offer) => (
            <li key={offer.code} className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
              <img src={offer.image} alt="" loading="lazy" className="h-52 w-full bg-stone-100 object-cover" />
              <div className="flex flex-1 flex-col p-5 sm:p-6">
                <h2 className="font-serif text-xl font-bold text-stone-900">{offer.title}</h2>
                <p className="mt-1 text-sm font-semibold text-gold-dark">{offer.discount}</p>
                <p className="mt-3 text-sm leading-relaxed text-stone-600">{offer.description}</p>
                <ul className="mt-4 space-y-2 border-t border-stone-100 pt-4">
                  {offer.perks.map((perk) => (
                    <li key={perk} className="flex items-start gap-2 text-sm text-stone-700">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      {perk}
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-6">
                  <p className="mb-3 text-xs text-stone-500">
                    Offer code: <strong className="text-stone-800">{offer.code}</strong>
                  </p>
                  <Link
                    to={`/booking?promo=${offer.code}`}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-stone-800"
                  >
                    Book with this offer
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
