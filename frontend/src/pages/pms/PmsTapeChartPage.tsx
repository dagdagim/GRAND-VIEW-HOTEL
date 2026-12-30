import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { addDays, formatShortDay, hotelToday, nightsBetween, toDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import api from '../../api/client';

const DAY_WIDTH = 64;
const BAR: Record<string, string> = {
  CHECKED_IN: 'bg-blue-600 text-white',
  CONFIRMED: 'bg-amber-200 text-amber-950',
  PENDING: 'bg-slate-200 text-slate-800'
};
const LEGEND = [
  { status: 'CHECKED_IN', label: 'In house' },
  { status: 'CONFIRMED', label: 'Confirmed' },
  { status: 'PENDING', label: 'Not paid yet' }
];

export const PmsTapeChartPage: React.FC = () => {
  const navigate = useNavigate();
  const [start, setStart] = useState(() => addDays(hotelToday(), -1));
  const [days, setDays] = useState(14);
  const [chart, setChart] = useState<any>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setChart((await api.get('/pms/calendar/tape-chart', { params: { startDate: start, days } })).data);
    } catch (err) {
      setError(errorMessage(err, 'The calendar could not be loaded.'));
    }
  }, [start, days]);

  useEffect(() => {
    load();
  }, [load]);

  const openBooking = (booking: any) => navigate(`/pms/reservations?booking=${booking._id}`);

  /** Position of a booking on its row, in days. It runs from noon on arrival to noon on departure. */
  const place = (booking: any) => {
    const from = (Date.parse(toDay(booking.checkInDate)) - Date.parse(chart.startDate)) / 86_400_000 + 0.5;
    const to = from + nightsBetween(toDay(booking.checkInDate), toDay(booking.checkOutDate));
    const left = Math.max(0, from);
    return { left: left * DAY_WIDTH + 2, width: (Math.min(chart.days, to) - left) * DAY_WIDTH - 4 };
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Room calendar" text="Which room is taken on which night">
        <Button variant="secondary" icon={ChevronLeft} onClick={() => setStart(addDays(start, -7))} aria-label="One week earlier" />
        <Button variant="secondary" onClick={() => setStart(addDays(hotelToday(), -1))}>
          Today
        </Button>
        <Button variant="secondary" icon={ChevronRight} onClick={() => setStart(addDays(start, 7))} aria-label="One week later" />
        <input
          type="date"
          aria-label="First day shown"
          value={start}
          onChange={(event) => event.target.value && setStart(event.target.value)}
          className={`${inputClass} !w-auto`}
        />
        <select
          aria-label="Days shown"
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
          className={`${inputClass} !w-auto`}
        >
          <option value={14}>2 weeks</option>
          <option value={21}>3 weeks</option>
          <option value={30}>30 days</option>
        </select>
      </PageHeader>

      {chart?.unassignedReservations.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-sm font-bold text-amber-950">These bookings have no room yet</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {chart.unassignedReservations.map((booking: any) => (
              <li key={booking._id}>
                <button
                  type="button"
                  onClick={() => openBooking(booking)}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-left text-xs text-amber-950 hover:border-amber-500"
                >
                  <span className="font-semibold">{guestName(booking.guest)}</span>, {booking.roomType?.name},{' '}
                  {formatShortDay(booking.checkInDate)} to {formatShortDay(booking.checkOutDate)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !chart ? (
          <LoadingRows rows={8} label="Loading the calendar" />
        ) : chart.rooms.length === 0 ? (
          <EmptyState title="There are no rooms yet" text="Add rooms on the Rooms page." />
        ) : (
          <>
            <div className="max-h-[70vh] overflow-auto">
              <div style={{ minWidth: `calc(7rem + ${chart.days * DAY_WIDTH}px)` }}>
                <div className="sticky top-0 z-20 flex border-b border-slate-200 bg-slate-50">
                  <div className="sticky left-0 z-10 w-28 shrink-0 border-r border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-500">
                    Room
                  </div>
                  {chart.dateHeaders.map((day: any) => (
                    <div
                      key={day.dateStr}
                      style={{ width: DAY_WIDTH }}
                      className={`shrink-0 py-1.5 text-center ${
                        day.isToday ? 'bg-slate-900 text-white' : day.isWeekend ? 'bg-slate-100 text-slate-700' : 'text-slate-700'
                      }`}
                    >
                      <span className="block text-[11px] opacity-70">{day.dayName}</span>
                      <span className="block text-sm font-bold tabular-nums">{day.dayNum}</span>
                      <span className="block text-[11px] opacity-70">{day.monthName}</span>
                    </div>
                  ))}
                </div>

                {chart.rooms.map((room: any) => (
                  <div key={room._id} className="flex border-b border-slate-100 last:border-b-0">
                    <div className="sticky left-0 z-10 w-28 shrink-0 border-r border-slate-200 bg-white px-3 py-1.5">
                      <span className="block text-sm font-bold text-slate-900">{room.roomNumber}</span>
                      <span className="block truncate text-[11px] text-slate-500" title={room.roomType?.name}>
                        {['MAINTENANCE', 'OUT_OF_SERVICE'].includes(room.status) ? readable(room.status) : room.roomType?.name}
                      </span>
                    </div>
                    <div className="relative flex" style={{ width: chart.days * DAY_WIDTH }}>
                      {chart.dateHeaders.map((day: any) => (
                        <div
                          key={day.dateStr}
                          style={{ width: DAY_WIDTH }}
                          className={`shrink-0 border-r border-slate-100 ${
                            day.isToday ? 'bg-gold-50' : day.isWeekend ? 'bg-slate-50' : ''
                          }`}
                        />
                      ))}
                      {room.bookings.map((booking: any) => (
                        <button
                          key={booking._id}
                          type="button"
                          onClick={() => openBooking(booking)}
                          style={place(booking)}
                          title={`${guestName(booking.guest)}, ${formatShortDay(booking.checkInDate)} to ${formatShortDay(booking.checkOutDate)}, ${readable(booking.status)}`}
                          className={`absolute inset-y-1.5 truncate rounded-md px-2 text-left text-xs font-semibold hover:brightness-95 ${
                            BAR[booking.status] || BAR.PENDING
                          }`}
                        >
                          {guestName(booking.guest)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <ul className="flex flex-wrap gap-4 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
              {LEGEND.map((item) => (
                <li key={item.status} className="flex items-center gap-1.5">
                  <span className={`h-3 w-5 rounded ${BAR[item.status]}`} />
                  {item.label}
                </li>
              ))}
              <li>A stay starts and ends in the middle of the day, so one guest can leave and another arrive on the same date.</li>
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
