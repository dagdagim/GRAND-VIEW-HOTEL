import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { StatusBadge } from '../../common/StatusBadge';
import { Modal } from '../../common/Modal';
import { Button, Field, inputClass } from '../../common/Form';
import { ErrorState, LoadingRows } from '../../common/PageStates';
import { toast } from '../../common/Feedback';
import { ChangeStayModal } from './ChangeStayModal';
import { useAuth } from '../../../context/AuthContext';
import { formatDateTime, formatDay, hotelToday, toDay } from '../../../lib/dates';
import { errorMessage } from '../../../lib/errors';
import { guestName, readable } from '../../../lib/labels';
import { birr } from '../../../lib/money';
import api from '../../../api/client';

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="text-sm font-semibold text-slate-900">{children}</dd>
  </div>
);

/** Booking details, with choosing a room, changing, checking in, cancelling and marking a no-show. */
export const BookingDetails: React.FC<{ id: string | null; onClose: () => void; onChanged: () => void }> = ({
  id,
  onClose,
  onChanged
}) => {
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const [booking, setBooking] = useState<any>(null);
  const [error, setError] = useState('');
  const [bill, setBill] = useState<any>(null);
  const [terms, setTerms] = useState<any>(null);
  const [changing, setChanging] = useState(false);
  const [rooms, setRooms] = useState<any[] | null>(null);
  const [roomId, setRoomId] = useState('');
  const [ending, setEnding] = useState<'cancel' | 'no-show' | null>(null);
  const endingForm = useRef<HTMLFormElement>(null);
  const [waiveFee, setWaiveFee] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError('');
    try {
      const { reservation, folio, terms: rules } = (await api.get(`/pms/reservations/${id}`)).data;
      setBooking(reservation);
      setBill(folio);
      setTerms(rules);
    } catch (err) {
      setError(errorMessage(err, 'The booking could not be opened.'));
    }
  };

  useEffect(() => {
    setBooking(null);
    setRooms(null);
    setEnding(null);
    setChanging(false);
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
      setEnding(null);
      onChanged();
      await load();
    } catch (err) {
      toast.error(errorMessage(err, failure));
    } finally {
      setBusy(false);
    }
  };

  // The questions open below the details, so bring them into view
  useEffect(() => {
    if (ending) endingForm.current?.scrollIntoView({ block: 'end' });
  }, [ending]);

  const startEnding = (how: 'cancel' | 'no-show') => {
    setReason('');
    setWaiveFee(false);
    setEnding(how);
  };
  const fee = ending && terms ? (ending === 'cancel' ? terms.cancel : terms.noShow) : null;
  const charged = fee && !waiveFee ? fee.total : 0;
  const paid = booking?.pricing?.paidAmount || 0;

  const isOpen = booking && ['PENDING', 'CONFIRMED'].includes(booking.status);
  const mayEdit = hasRole('HOTEL_MANAGER', 'RECEPTIONIST');
  const dueNow = isOpen && toDay(booking.checkInDate) <= hotelToday() && toDay(booking.checkOutDate) > hotelToday();

  return (
    <>
      <Modal
        isOpen={!!id && !changing}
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
              {!['CANCELLED', 'NO_SHOW'].includes(booking.status) && (
                <span className="self-center text-xs text-slate-500">Payment: {readable(booking.paymentStatus)}</span>
              )}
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
            {['CANCELLED', 'NO_SHOW'].includes(booking.status) && (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                {booking.status === 'NO_SHOW' ? 'Marked as a no-show' : 'Cancelled'} {formatDateTime(booking.cancelledAt)}. Reason: {booking.cancellationReason || 'not given'}
              </p>
            )}

            <dl className="space-y-1.5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
              {[
                ['Total', booking.pricing?.total],
                ['Paid', booking.pricing?.paidAmount],
                [booking.pricing?.balance < 0 ? 'To give back to the guest' : 'Left to pay', Math.abs(booking.pricing?.balance || 0)]
              ].map(([label, amount]) => (
                <div key={label} className="flex justify-between last:border-t last:border-slate-200 last:pt-2 last:font-bold last:text-slate-900">
                  <dt>{label}</dt>
                  <dd className="tabular-nums">{birr(amount as number)}</dd>
                </div>
              ))}
            </dl>
            {bill && (
              <Button
                small
                variant={booking.pricing?.balance < 0 ? 'primary' : 'secondary'}
                onClick={() => navigate(`/pms/billing?bill=${bill._id}`)}
              >
                {booking.pricing?.balance < 0 ? 'Open the bill to refund' : 'Open the bill'}
              </Button>
            )}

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

            {ending && fee && (
              <form
                ref={endingForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  send(ending, { reason, waiveFee }, 'The booking could not be closed.');
                }}
                className="space-y-3 rounded-xl border border-rose-200 p-4"
              >
                <h4 className="font-semibold text-slate-900">
                  {ending === 'cancel' ? 'Cancel this booking?' : 'Mark this guest as a no-show?'}
                </h4>
                <p className="text-sm text-slate-600">
                  {ending === 'cancel' && terms.cancel.total === 0
                    ? `Cancelling is free${terms.noShow.total > 0 ? ` until ${formatDateTime(terms.freeUntil)}` : ''}.`
                    : fee.total > 0
                      ? `The hotel's rules charge ${fee.nights} night${fee.nights === 1 ? '' : 's'}: ${birr(fee.total)}${
                          ending === 'cancel' ? `, because free cancellation ended ${formatDateTime(terms.freeUntil)}` : ''
                        }.`
                      : 'No fee is charged for this booking.'}{' '}
                  The room becomes free for other guests. This cannot be undone.
                </p>
                {fee.total > 0 && hasRole('HOTEL_MANAGER') && (
                  <label className="relative flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={waiveFee}
                      onChange={(event) => setWaiveFee(event.target.checked)}
                      className="h-4 w-4 accent-slate-900"
                    />
                    Do not charge the fee this time
                  </label>
                )}
                {(charged > 0 || paid > 0) && (
                  <p className="rounded-lg bg-slate-50 p-3 text-sm font-semibold text-slate-900">
                    {paid > charged
                      ? `${birr(paid - charged)} of the ${birr(paid)} paid goes back to the guest. You refund it from the bill.`
                      : paid === charged
                        ? 'What the guest paid covers the fee.'
                        : `The guest still owes ${birr(charged - paid)}.`}
                  </p>
                )}
                <Field label={ending === 'cancel' ? 'Why is it cancelled?' : 'Note'} required={ending === 'cancel'}>
                  <input
                    required={ending === 'cancel'}
                    autoFocus
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={ending === 'cancel' ? '' : 'Called twice, no answer'}
                    className={inputClass}
                  />
                </Field>
                <div className="flex justify-end gap-2">
                  <Button variant="quiet" onClick={() => setEnding(null)}>
                    Keep the booking
                  </Button>
                  <Button type="submit" variant="danger" busy={busy}>
                    {ending === 'cancel' ? 'Cancel booking' : 'Mark as no-show'}
                  </Button>
                </div>
              </form>
            )}

            {mayEdit && !isOpen && booking.status === 'CHECKED_IN' && (
              <div className="flex justify-end border-t border-slate-100 pt-4">
                <Button variant="secondary" onClick={() => setChanging(true)}>
                  Extend or shorten
                </Button>
              </div>
            )}
            {isOpen && mayEdit && !rooms && !ending && (
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap gap-2">
                  {dueNow && (
                    <Button variant="success" onClick={() => navigate(`/pms/front-desk?checkin=${booking._id}`)}>
                      Check in
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => setChanging(true)}>
                    Change booking
                  </Button>
                  <Button variant="secondary" busy={busy} onClick={showRooms}>
                    {booking.assignedRoom ? 'Change room' : 'Choose room'}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {terms?.canMarkNoShow && (
                    <Button variant="danger" onClick={() => startEnding('no-show')}>
                      No-show
                    </Button>
                  )}
                  <Button variant="danger" onClick={() => startEnding('cancel')}>
                    Cancel booking
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
      <ChangeStayModal
        reservationId={changing ? id : null}
        onClose={() => setChanging(false)}
        onDone={() => {
          onChanged();
          load();
        }}
      />
    </>
  );
};
