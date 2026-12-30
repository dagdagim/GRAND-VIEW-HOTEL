import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarX, Plus, Search } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button, FilterTabs, inputClass, PageHeader, Pager } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { BookingDetails } from '../../components/pms/reservations/BookingDetails';
import { NewBookingModal } from '../../components/pms/reservations/NewBookingModal';
import { useAuth } from '../../context/AuthContext';
import { formatShortDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import api from '../../api/client';

const SOURCES = [
  { value: 'ALL', label: 'All bookings' },
  { value: 'WEBSITE', label: 'Website' },
  { value: 'WALK_IN', label: 'Walk-in' },
  { value: 'PHONE', label: 'Phone' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'TRAVEL_AGENT', label: 'Travel agent' },
  { value: 'CORPORATE', label: 'Company' }
];
const STATUSES = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'];

export const PmsReservationsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [source, setSource] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [typed, setTyped] = useState(searchParams.get('search') || '');
  const [search, setSearch] = useState(typed);
  const [page, setPage] = useState(1);
  const openId = searchParams.get('booking');
  const { hasRole } = useAuth();
  const isNew = searchParams.get('new') === '1';

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api.get('/pms/reservations', { params: { source, status, search: search || undefined, page } });
      setResult(res.data);
    } catch (err) {
      setError(errorMessage(err, 'The bookings could not be loaded.'));
    }
  }, [source, status, search, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Search a moment after typing stops
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const open = (id: string | null) => setSearchParams(id ? { booking: id } : {}, { replace: true });
  const bookings: any[] = result?.reservations || [];

  return (
    <div className="space-y-5">
      <PageHeader title="Reservations" text="Bookings from the website, the front desk and the phone">
        {hasRole('HOTEL_MANAGER', 'RECEPTIONIST') && (
          <Button icon={Plus} onClick={() => setSearchParams({ new: '1' }, { replace: true })}>
            New booking
          </Button>
        )}
      </PageHeader>

      <div className="space-y-3">
        <FilterTabs
          label="Where the booking came from"
          value={source}
          onChange={(value) => {
            setSource(value);
            setPage(1);
          }}
          options={SOURCES}
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search bookings"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Guest name, phone, booking or room number"
              className={`${inputClass} pl-9`}
            />
          </div>
          <select
            aria-label="Booking status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={`${inputClass} sm:w-48`}
          >
            <option value="ALL">Any status</option>
            {STATUSES.map((name) => (
              <option key={name} value={name}>
                {readable(name)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !result ? (
          <LoadingRows label="Loading bookings" />
        ) : bookings.length === 0 ? (
          <EmptyState icon={CalendarX} title="No bookings found" text="Try another search, status or source." />
        ) : (
          <>
            {/* Cards on phones, a table on wider screens */}
            <ul className="divide-y divide-slate-100 lg:hidden">
              {bookings.map((booking) => (
                <li key={booking._id}>
                  <button type="button" onClick={() => open(booking._id)} className="block w-full px-4 py-3 text-left hover:bg-slate-50">
                    <span className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900">{guestName(booking.guest)}</span>
                      <StatusBadge status={booking.status} />
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      {formatShortDay(booking.checkInDate)} to {formatShortDay(booking.checkOutDate)},{' '}
                      {booking.assignedRoom ? `Room ${booking.assignedRoom.roomNumber}` : booking.roomType?.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      #{booking.bookingNumber}, {birr(booking.pricing?.total)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <table className="hidden w-full text-left text-sm lg:table">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                <tr>
                  {['Guest', 'Booking', 'Stay', 'Room', 'Total', 'Payment', 'Status'].map((heading) => (
                    <th key={heading} className="px-4 py-3 font-semibold">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((booking) => (
                  <tr key={booking._id} onClick={() => open(booking._id)} className="cursor-pointer hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <button type="button" className="text-left font-semibold text-slate-900 hover:underline">
                        {guestName(booking.guest)}
                      </button>
                      <span className="block text-xs text-slate-500">{booking.guest?.phone}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="block whitespace-nowrap text-slate-900">#{booking.bookingNumber}</span>
                      <span className="text-xs text-slate-500">{readable(booking.source)}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="block text-slate-900">
                        {formatShortDay(booking.checkInDate)} to {formatShortDay(booking.checkOutDate)}
                      </span>
                      <span className="text-xs text-slate-500">
                        {booking.nights} night{booking.nights === 1 ? '' : 's'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="block whitespace-nowrap text-slate-900">
                        {booking.assignedRoom ? `Room ${booking.assignedRoom.roomNumber}` : 'Not chosen'}
                      </span>
                      <span className="text-xs text-slate-500">{booking.roomType?.name}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums text-slate-900">
                      {birr(booking.pricing?.total)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={booking.paymentStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={booking.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={result.page} pages={result.pages} total={result.total} onPage={setPage} />
          </>
        )}
      </div>

      <BookingDetails id={openId} onClose={() => open(null)} onChanged={load} />
      <NewBookingModal
        isOpen={isNew}
        onClose={() => open(null)}
        onDone={(id) => {
          load();
          open(id);
        }}
      />
    </div>
  );
};
