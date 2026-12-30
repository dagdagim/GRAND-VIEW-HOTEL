import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarX, Search } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/common/Modal';
import { Button, Field, FilterTabs, inputClass, PageHeader, Pager } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { confirmDialog, toast } from '../../components/common/Feedback';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime, formatDay, formatShortDay, hotelToday, toDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import api from '../../api/client';

const SOURCES = [
  { value: 'ALL', label: 'All bookings' },
  { value: 'WEBSITE', label: 'Website' },
  { value: 'WALK_IN', label: 'Walk-in' },
  { value: 'PHONE', label: 'Phone' },
  { value: 'CORPORATE', label: 'Corporate' }
];
const STATUSES = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'];

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="text-sm font-semibold text-slate-900">{children}</dd>
  </div>
);

/** Booking details, with choosing a room, checking in and cancelling. */
const BookingDetails: React.FC<{ id: string | null; onClose: () => void; onChanged: () => void }> = ({
  id,
  onClose,
  onChanged
}) => {
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const [booking, setBooking] = useState<any>(null);
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<any[] | null>(null);
  const [roomId, setRoomId] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError('');
    try {
      setBooking((await api.get(`/pms/reservations/${id}`)).data.reservation);
    } catch (err) {
      setError(errorMessage(err, 'The booking could not be opened.'));
    }
  };

  useEffect(() => {
    setBooking(null);
    setRooms(null);
    setCancelling(false);
    setReason('');
    if (id) load();
  }, [id]);

  const showRooms = async () => {
    setBusy(true);
    try {
      setRooms((await api.get(`/pms/reservations/${id}/available-rooms`)).data.rooms);
      setRoomId(booking.assignedRoom?._id || '');
    } catch (err) {
      toast.error(errorMessage(err, 'The free rooms could not be loaded.'));
    } finally {
      setBusy(false);
    }
  };

  const send = async (path: string, body: object, failure: string) => {
    setBusy(true);
    try {
      const res = await api.post(`/pms/reservations/${id}/${path}`, body);
      toast.success(res.data.message);
      setRooms(null);
      setCancelling(false);
      onChanged();
      await load();
    } catch (err) {
      toast.error(errorMessage(err, failure));
    } finally {
      setBusy(false);
    }
  };

  const cancelBooking = async (event: React.FormEvent) => {
    event.preventDefault();
    const agreed = await confirmDialog({
      title: `Cancel booking #${booking.bookingNumber}?`,
      message: 'The room becomes free for other guests. This cannot be undone.',
      confirmLabel: 'Cancel the booking',
      cancelLabel: 'Keep the booking',
      danger: true
    });
    if (agreed) await send('cancel', { reason }, 'The booking could not be cancelled.');
  };

  const isOpen = booking && ['PENDING', 'CONFIRMED'].includes(booking.status);
  const mayEdit = hasRole('HOTEL_MANAGER', 'RECEPTIONIST');
  const dueNow = isOpen && toDay(booking.checkInDate) <= hotelToday() && toDay(booking.checkOutDate) > hotelToday();

  return (
    <Modal
      isOpen={!!id}
      onClose={onClose}
      title={booking ? guestName(booking.guest) : 'Booking'}
      subtitle={booking ? `Booking #${booking.bookingNumber}, made ${formatDateTime(booking.createdAt)}` : undefined}
      maxWidth="xl"
    >
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !booking ? (
        <LoadingRows rows={4} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge status={booking.status} />
            <StatusBadge status={booking.source} />
            <span className="self-center text-xs text-slate-500">Payment: {readable(booking.paymentStatus)}</span>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
            <Fact label="Arrives">{formatDay(booking.checkInDate)}</Fact>
            <Fact label="Leaves">{formatDay(booking.checkOutDate)}</Fact>
            <Fact label="Room type">{booking.roomType?.name}</Fact>
            <Fact label="Room">{booking.assignedRoom ? `Room ${booking.assignedRoom.roomNumber}` : 'Not chosen yet'}</Fact>
            <Fact label="Guests">
              {booking.adults} adult{booking.adults === 1 ? '' : 's'}
              {booking.children > 0 && `, ${booking.children} child${booking.children === 1 ? '' : 'ren'}`}
            </Fact>
            <Fact label="Pays with">{readable(booking.paymentMethod)}</Fact>
            <Fact label="Phone">
              <a href={`tel:${booking.guest?.phone}`} className="hover:underline">
                {booking.guest?.phone || '—'}
              </a>
            </Fact>
            <Fact label="Email">
              <span className="break-all">{booking.guest?.email?.endsWith('@hotel.guest') ? '—' : booking.guest?.email}</span>
            </Fact>
            {booking.promoCode && <Fact label="Offer asked for">{booking.promoCode}</Fact>}
          </dl>

          {booking.specialRequests && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <span className="font-semibold">Guest's request: </span>
              {booking.specialRequests}
            </p>
          )}
          {booking.status === 'CANCELLED' && (
            <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
              Cancelled {formatDateTime(booking.cancelledAt)}. Reason: {booking.cancellationReason || 'not given'}
            </p>
          )}

          <dl className="space-y-1.5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
            {[
              ['Total', booking.pricing?.total],
              ['Paid', booking.pricing?.paidAmount],
              ['Left to pay', booking.pricing?.balance]
            ].map(([label, amount]) => (
              <div key={label} className="flex justify-between last:border-t last:border-slate-200 last:pt-2 last:font-bold last:text-slate-900">
                <dt>{label}</dt>
                <dd className="tabular-nums">{birr(amount as number)}</dd>
              </div>
            ))}
          </dl>

          {rooms && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                send('assign-room', { roomId }, 'The room could not be changed.');
              }}
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              <Field label="Free rooms for these dates" className="flex-1">
                <select required value={roomId} onChange={(e) => setRoomId(e.target.value)} className={inputClass}>
                  <option value="">Choose a room</option>
                  {rooms.map((room) => (
                    <option key={room._id} value={room._id}>
                      Room {room.roomNumber}, {room.roomType?.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Button type="submit" busy={busy}>
                Save room
              </Button>
            </form>
          )}

          {cancelling && (
            <form onSubmit={cancelBooking} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field label="Why is it cancelled?" required className="flex-1">
                <input required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
              </Field>
              <Button type="submit" variant="danger" busy={busy}>
                Cancel booking
              </Button>
            </form>
          )}

          {isOpen && mayEdit && !rooms && !cancelling && (
            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              <Button variant="danger" onClick={() => setCancelling(true)}>
                Cancel booking
              </Button>
              <Button variant="secondary" busy={busy} onClick={showRooms} className="ml-auto">
                {booking.assignedRoom ? 'Change room' : 'Choose room'}
              </Button>
              {dueNow && (
                <Button variant="success" onClick={() => navigate(`/pms/front-desk?checkin=${booking._id}`)}>
                  Check in
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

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
      <PageHeader title="Reservations" text="Bookings from the website, the front desk and the phone" />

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
    </div>
  );
};
