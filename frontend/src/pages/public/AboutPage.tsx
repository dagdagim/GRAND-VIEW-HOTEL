import React from 'react';
import { Link } from 'react-router-dom';
import { Photo } from '../../lib/motion';
import { FULL } from '../../lib/photos';

export const AboutPage: React.FC = () => (
  <main>
    <div className="mx-auto max-w-[1360px] px-5 pt-12 sm:px-10 sm:pt-16">
      <h1 className="max-w-3xl text-[2.6rem] leading-[1.06] sm:text-6xl">A small hotel on Cameroon Street</h1>
    </div>
    <figure className="mt-10 sm:mt-14">
      <Photo src="/hotel-model.webp" first sizes={FULL} alt="Computer picture of the hotel in the evening, with lit windows and the Entoto hills behind it" style={{ objectPosition: '72% 60%' }} className="h-[52vh] min-h-[320px] w-full" />
      <figcaption className="mx-auto max-w-[1360px] px-5 pt-2 text-[15px] text-moss sm:px-10">A computer picture of the hotel. The real building may look different.</figcaption>
    </figure>

    <div className="mx-auto grid max-w-[1360px] gap-12 px-5 py-20 sm:px-10 sm:py-24 lg:grid-cols-[1.2fr_1fr] lg:gap-24">
      <div className="max-w-2xl space-y-5 text-lg leading-relaxed">
        <p className="font-display text-[1.7rem] leading-snug">
          Thirty-two rooms on four floors, in the Bole district of Addis Ababa.
        </p>
        <p className="text-moss">
          The house is finished in local acacia wood and hand-carved stone. The windows are double-glazed, so the street stays outside
          and the view of the hills comes in.
        </p>
        <p className="text-moss">
          Delegations stay here during summits, business travellers between flights, and families on their way to the National Museum
          and Entoto Park.
        </p>
      </div>
      <dl className="h-fit border-t border-line">
        {[
          ['Your welcome', 'Coffee when you arrive, and help with whatever you need after that.'],
          ['Your room', 'Inspected before every arrival. Check-in is quick and the bill is clear.'],
          ['Your privacy', 'The lift opens your floor only with your key card. We keep your details to ourselves.']
        ].map(([title, text]) => (
          <div key={title} className="border-b border-line py-5">
            <dt className="font-display text-[1.35rem]">{title}</dt>
            <dd className="mt-1 leading-relaxed text-moss">{text}</dd>
          </div>
        ))}
      </dl>
    </div>
    <div className="mx-auto max-w-[1360px] px-5 pb-24 sm:px-10">
      <Link to="/rooms" className="btn">
        See the rooms
      </Link>
    </div>
  </main>
);
