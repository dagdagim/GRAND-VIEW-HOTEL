import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useCurrency, type CurrencyCode } from '../../context/CurrencyContext';
import { telHref, useHotelInfo } from '../../lib/hotel';
import { useSky } from '../../lib/sky';
import { SKIES } from '../../three/skies';

const LINKS = [
  { name: 'Rooms', path: '/rooms' },
  { name: 'Dining', path: '/amenities#dining' },
  { name: 'Spa and pool', path: '/amenities' },
  { name: 'Offers', path: '/offers' },
  { name: 'About', path: '/about' },
  { name: 'Contact', path: '/contact' }
];

export const Navbar: React.FC = () => {
  const { pathname, hash } = useLocation();
  const { currency, setCurrency } = useCurrency();
  const hotel = useHotelInfo();
  const sky = useSky();
  const [open, setOpen] = useState(false);
  const [pastModel, setPastModel] = useState(false);

  // On the home page the menu lies over the 3D model, in a colour that suits the sky
  const home = pathname === '/';
  useEffect(() => {
    if (!home) return;
    const check = () => {
      const model = document.getElementById('hotel-model');
      setPastModel(!!model && model.getBoundingClientRect().bottom < 90);
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, [home]);
  useEffect(() => setOpen(false), [pathname, hash]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const clear = home && !pastModel && !open;
  const isCurrent = (path: string) => {
    const [page, section] = path.split('#');
    // Dining is a part of the amenities page; only one of the two is the current one
    return pathname === page && (page !== '/amenities' || (hash === '#dining') === (section === 'dining'));
  };

  const currencyPicker = (
    <select
      aria-label="Show prices in"
      value={currency}
      onChange={(event) => setCurrency(event.target.value as CurrencyCode)}
      className="min-h-[44px] cursor-pointer bg-transparent pr-1 text-[15px] [&>option]:text-ink"
    >
      <option value="ETB">ETB</option>
      <option value="USD">USD</option>
    </select>
  );

  return (
    <header
      className={`${home ? 'fixed inset-x-0' : 'sticky'} top-0 z-40 transition-colors duration-300 ${clear ? '' : 'border-b border-line bg-white text-ink'}`}
      style={clear ? { color: SKIES[sky].ink } : undefined}
    >
      <div className="mx-auto flex h-[72px] max-w-[1360px] items-center justify-between gap-6 px-5 sm:px-10">
        <Link to="/" className="flex min-h-[44px] items-center font-display text-[22px] leading-none sm:text-2xl">
          Grand View
          <span className="sr-only"> Hotel, home page</span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-7 lg:flex">
          {LINKS.map((link) => (
            <Link
              key={link.name}
              to={link.path}
              aria-current={isCurrent(link.path) ? 'page' : undefined}
              className="py-2 text-[15px] decoration-lamp decoration-2 underline-offset-8 hover:underline aria-[current=page]:underline"
            >
              {link.name}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3 sm:gap-5">
          <div className="hidden sm:block">{currencyPicker}</div>
          <Link to="/booking" className={`btn !min-h-[44px] !px-5 !py-2 !text-[15px] ${clear ? 'hidden sm:inline-flex' : ''}`}>
            Book a room
          </Link>
          <button type="button" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)} className="-mr-2 flex h-11 w-11 items-center justify-center lg:hidden">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="h-[calc(100dvh-72px)] overflow-y-auto border-t border-line bg-white px-5 pb-10 pt-4 sm:px-10 lg:hidden">
          <nav aria-label="Main" className="flex flex-col">
            {LINKS.map((link) => (
              <Link key={link.name} to={link.path} onClick={() => setOpen(false)} aria-current={isCurrent(link.path) ? 'page' : undefined} className="border-b border-line py-4 font-display text-2xl aria-[current=page]:text-pine-soft">
                {link.name}
              </Link>
            ))}
          </nav>
          <Link to="/booking" onClick={() => setOpen(false)} className="btn mt-6 w-full">
            Book a room
          </Link>
          <div className="mt-6 flex items-center justify-between text-moss">
            <a href={telHref(hotel.phone)} className="py-2 text-ink">
              {hotel.phone}
            </a>
            <span className="sm:hidden">{currencyPicker}</span>
          </div>
        </div>
      )}
    </header>
  );
};
