import React from 'react';
import { useSeen } from '../../lib/motion';

const STOPS = [
  ['Bole International Airport', 'Free shuttle, every 30 minutes, day and night', '5 minutes'],
  ['Grand View Hotel', 'Cameroon Street, Bole', '10 minutes'],
  ['African Union headquarters', 'Ask reception for a car', '']
];
const DRIVE = 2200;

/** The way from the airport. The shuttle drives it once, and the hotel lights up when it arrives. */
export const ShuttleRoute: React.FC = () => {
  const [route, seen] = useSeen<HTMLOListElement>(0.5);
  return (
    <ol ref={route} className="mt-12 grid sm:mt-16 sm:grid-cols-[1fr_2fr_auto]">
      {STOPS.map(([name, text, next], i) => (
        <li key={name} className="relative pb-10 pl-8 last:pb-0 sm:pb-0 sm:pl-0 sm:pt-9">
          {next && (
            <span aria-hidden className="absolute left-[7px] top-3 h-full w-px bg-pine/25 sm:left-0 sm:top-[7px] sm:h-px sm:w-full">
              <span
                className={`absolute inset-0 origin-top bg-pine transition-transform ease-in-out sm:origin-left ${seen ? '' : 'max-sm:scale-y-0 sm:scale-x-0'}`}
                style={{ transitionDuration: `${i ? 900 : DRIVE}ms`, transitionDelay: `${i ? DRIVE : 0}ms` }}
              />
            </span>
          )}
          <span
            aria-hidden
            className={`absolute left-0 top-1.5 h-[15px] w-[15px] rotate-45 border border-pine transition-colors duration-500 sm:top-0 ${i === 1 && seen ? 'bg-lamp' : 'bg-mist'}`}
            style={{ transitionDelay: `${DRIVE}ms` }}
          />
          {i === 0 && (
            // As long as this part of the road, so moving it by its own size takes the shuttle to the hotel
            <span
              aria-hidden
              className={`pointer-events-none absolute left-[7px] top-3 z-[1] h-full w-px transition ease-in-out sm:left-0 sm:top-[7px] sm:h-px sm:w-full ${seen ? 'opacity-0 max-sm:translate-y-full sm:translate-x-full' : ''}`}
              style={{ transitionDuration: `${DRIVE}ms, 300ms`, transitionProperty: 'transform, opacity', transitionDelay: `0ms, ${DRIVE}ms` }}
            >
              <svg viewBox="0 0 38 22" className="absolute left-0 top-0 h-[22px] w-[38px] -translate-x-1/2 -translate-y-1/2">
                <path d="M1 17V5q0-3 3-3h21q3 0 5 3l4 6 2 1q1 1 1 3v2z" fill="#24423a" />
                <path d="M5 5h6v5H5zM13 5h6v5h-6zM21 5h4q1.5 0 2.5 1.5L30 10h-9z" fill="#e8b454" />
                <circle cx="9" cy="17.5" r="3.5" fill="#14211d" stroke="#eef2f0" strokeWidth="1.5" />
                <circle cx="29" cy="17.5" r="3.5" fill="#14211d" stroke="#eef2f0" strokeWidth="1.5" />
              </svg>
            </span>
          )}
          {next && <span className="mb-2 block text-pine max-sm:absolute max-sm:bottom-2 max-sm:mb-0 sm:absolute sm:left-1/2 sm:-top-6">{next}</span>}
          <h3 className="text-[1.35rem] leading-snug">{name}</h3>
          <p className="mt-1 max-w-[16rem] text-moss max-sm:pb-6">{text}</p>
        </li>
      ))}
    </ol>
  );
};
