import React from 'react';
import { Link } from 'react-router-dom';
import { telHref, useHotelInfo } from '../../lib/hotel';
import { useSeen } from '../../lib/motion';

const PAGES: [string, string][] = [
  ['/rooms', 'Rooms and suites'],
  ['/amenities#dining', 'Dining'],
  ['/amenities', 'Spa, pool and gym'],
  ['/offers', 'Offers'],
  ['/about', 'About the hotel'],
  ['/contact', 'Contact and directions']
];

export const Footer: React.FC = () => {
  const hotel = useHotelInfo();
  const [border, seen] = useSeen<HTMLDivElement>(0);
  const link = 'inline-flex min-h-[44px] items-center text-white/80 underline-offset-4 hover:text-white hover:underline';
  return (
    <footer className="bg-pine-dark text-white">
      <div ref={border} data-open={seen || undefined} className="tilet" aria-hidden />
      <div className="mx-auto max-w-[1360px] px-5 pb-10 pt-14 sm:px-10 sm:pt-20">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_1fr_1fr]">
          <div>
            <p lang="am" className="font-display text-4xl leading-tight sm:text-5xl">
              እንኳን ደህና መጡ
            </p>
            <p className="mt-3 max-w-sm text-white/75">“Enkuan dehna metu”: welcome. You will hear it at our door, at any hour.</p>
            <Link to="/booking" className="btn mt-7 !bg-white !text-pine hover:!bg-mist">
              Book a room
            </Link>
          </div>
          <nav aria-label="Pages">
            <ul>
              {PAGES.map(([path, name]) => (
                <li key={name}>
                  <Link to={path} className={link}>
                    {name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <address className="space-y-1 not-italic text-white/80">
            <p className="max-w-[16rem] pb-2">{hotel.address}</p>
            <p>
              <a href={telHref(hotel.phone)} className={link}>
                {hotel.phone}
              </a>
            </p>
            <p>
              <a href={`mailto:${hotel.email}`} className={`${link} break-all`}>
                {hotel.email}
              </a>
            </p>
            <p className="pt-2">
              Check-in from {hotel.checkInTime}, check-out by {hotel.checkOutTime}. Reception is open all night.
            </p>
          </address>
        </div>
        <div className="mt-14 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-white/15 pt-6 text-sm text-white/65">
          <p>© {new Date().getFullYear()} Grand View Hospitality PLC</p>
          <Link to="/pms/dashboard" className="inline-flex min-h-[44px] items-center underline-offset-4 hover:text-white hover:underline">
            Staff sign-in
          </Link>
        </div>
      </div>
    </footer>
  );
};
