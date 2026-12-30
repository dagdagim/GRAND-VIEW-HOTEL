import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { addDays, formatShortDay, hotelToday, nightsBetween, toDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import api from '../../api/client';

/** The narrowest a day may get; on wide screens the days share the room there is */
const DAY_WIDTH = 64;
const BAR: Record<string, string> = {
  CHECKED_IN: 'bg-lamp text-ink',
  CONFIRMED: 'bg-sky-200 text-sky-950',
  PENDING: 'border border-dashed border-moss bg-white text-ink'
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
    const percent = (value: number) => (value / chart.days) * 100;
    return { left: `calc(${percent(left)}% + 2px)`, width: `calc(${percent(Math.min(chart.days, to) - left)}% - 4px)` };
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
        <section className="rounded-md border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-[15px] font-semibold text-amber-950">These bookings have no room yet</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {chart.unassignedReservations.map((booking: any) => (
              <li key={booking._id}>
                <button
                  type="button"
                  onClick={() => openBooking(booking)}
                  className="rounded border border-amber-300 bg-white px-3 py-1.5 text-left text-xs text-amber-950 hover:border-amber-500"
                >
                  <span className="font-semibold">{guestName(booking.guest)}</span>, {booking.roomType?.name},{' '}
                  {formatShortDay(booking.checkInDate)} to {formatShortDay(booking.checkOutDate)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="overflow-hidden rounded-md border border-line bg-white">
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
                <div className="sticky top-0 z-20 flex border-b border-line bg-mist">
                  <div className="sticky left-0 z-10 w-28 shrink-0 border-r border-line bg-mist px-3 py-2 text-[13px] font-semibold text-moss">
                    Room
                  </div>
                  {chart.dateHeaders.map((day: any) => (
                    <div
                      key={day.dateStr}
                      className={`min-w-0 flex-1 basis-0 py-1.5 text-center ${
                        day.isToday ? 'bg-pine text-white' : day.isWeekend ? 'bg-mist text-ink-soft' : 'text-ink-soft'
                      }`}
                    >
                      <span className="block text-xs opacity-70">{day.dayName}</span>
                      <span className="block text-sm font-semibold tabular-nums">{day.dayNum}</span>
                      <span className="block text-xs opacity-70">{day.monthName}</span>
                    </div>
                  ))}
                </div>

                {chart.rooms.map((room: any) => (
                  <div key={room._id} className="flex border-b border-line last:border-b-0">
                    <div className="sticky left-0 z-10 w-28 shrink-0 border-r border-line bg-white px-3 py-1.5">
                      <span className="block text-sm font-semibold tabular-nums text-ink">{room.roomNumber}</span>
                      <span className="block truncate text-xs text-moss" title={room.roomType?.name}>
                        {['MAINTENANCE', 'OUT_OF_SERVICE'].includes(room.status) ? readable(room.status) : room.roomType?.name}
                      </span>
                    </div>
                    <div className="relative flex min-w-0 flex-1">
                      {chart.dateHeaders.map((day: any) => (
                        <div
                          key={day.dateStr}
                          className={`min-w-0 flex-1 basis-0 border-r border-line ${
                            day.isToday ? 'bg-mist' : day.isWeekend ? 'bg-mist/50' : ''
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
                          className={`absolute inset-y-1.5 truncate rounded px-2 text-left text-[13px] font-semibold hover:brightness-95 ${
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
            <ul className="flex flex-wrap gap-4 border-t border-line px-4 py-3 text-[13px] text-ink-soft">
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
