import React, { useState } from 'react';
import { formatDay, formatShortDay } from '../../lib/dates';
import { birr } from '../../lib/money';

interface Day {
  date: string;
  totalRevenue: number;
  roomsOccupied: number;
}

/** 1, 2 or 5 followed by zeros, so the scale has round numbers. */
const roundStep = (most: number) => {
  const raw = Math.max(most, 1) / 3;
  const size = 10 ** Math.floor(Math.log10(raw));
  return size * ([1, 2, 5, 10].find((times) => times * size >= raw) || 10);
};

/** Sales of each day as columns. The table under it on the page has the same numbers. */
export const SalesChart: React.FC<{ days: Day[]; totalRooms: number }> = ({ days, totalRooms }) => {
  const [open, setOpen] = useState<number | null>(null);
  const most = Math.max(...days.map((day) => day.totalRevenue));
  if (days.length < 2 || most <= 0) return null;

  const step = roundStep(most);
  const top = Math.ceil(most / step) * step;
  const lines = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const compact = (value: number) => (top >= 10_000 ? value.toLocaleString('en-US', { notation: 'compact' }) : value.toLocaleString('en-US'));
  const every = Math.ceil(days.length / 6);
  const day = open === null ? null : days[open];
  const middle = open === null ? 0 : ((open + 0.5) / days.length) * 100;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="text-sm font-bold text-slate-900">Sales each day</h2>
      <p className="mt-0.5 text-xs text-slate-500">In birr, before VAT and service charge</p>

      <div className="relative ml-11 mt-6 h-52" onMouseLeave={() => setOpen(null)}>
        {lines.map((value) => (
          <div key={value} aria-hidden className={`absolute inset-x-0 border-t ${value ? 'border-slate-100' : 'border-slate-300'}`} style={{ bottom: `${(value / top) * 100}%` }}>
            <span className="absolute -left-11 w-9 -translate-y-1/2 text-right text-[11px] tabular-nums text-slate-500">{compact(value)}</span>
          </div>
        ))}
        <ul className="absolute inset-0 flex">
          {days.map((item, i) => (
            <li key={item.date} className="h-full min-w-0 flex-1">
              <button
                type="button"
                aria-label={`${formatDay(item.date)}: ${birr(item.totalRevenue)}`}
                onMouseEnter={() => setOpen(i)}
                onFocus={() => setOpen(i)}
                onBlur={() => setOpen(null)}
                onClick={() => setOpen(i)}
                className="flex h-full w-full items-end justify-center px-px"
              >
                <span
                  className={`grow-y block w-full max-w-[24px] rounded-t transition-colors ${open === i ? 'bg-navy-400' : 'bg-navy-600'}`}
                  style={{ height: `${(item.totalRevenue / top) * 100}%`, animationDelay: `${Math.round((i / days.length) * 350)}ms` }}
                />
              </button>
            </li>
          ))}
        </ul>
        {day && (
          <div
            aria-hidden
            className="pointer-events-none absolute bottom-full z-10 mb-1 w-max rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-300 shadow-lg transition-[left] duration-150"
            style={{ left: `${middle}%`, transform: `translateX(-${middle}%)` }}
          >
            <p className="text-sm font-semibold tabular-nums text-white">{birr(day.totalRevenue)}</p>
            <p>{formatDay(day.date)}</p>
            <p>
              {day.roomsOccupied} of {totalRooms} rooms occupied
            </p>
          </div>
        )}
      </div>
      <div aria-hidden className="ml-11 mt-2 flex text-[11px] text-slate-500">
        {days.map((item, i) => (
          <span key={item.date} className="relative h-4 min-w-0 flex-1">
            {i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{formatShortDay(item.date)}</span>}
          </span>
        ))}
      </div>
    </section>
  );
};
