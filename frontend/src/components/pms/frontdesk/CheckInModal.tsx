import React, { useEffect, useState } from 'react';
import { Modal } from '../../common/Modal';
import { ErrorState, LoadingRows } from '../../common/PageStates';
import { Field, FormActions, inputClass } from '../../common/Form';
import { toast } from '../../common/Feedback';
import { errorMessage } from '../../../lib/errors';
import { formatDay } from '../../../lib/dates';
import { guestName, readable } from '../../../lib/labels';
import { birr } from '../../../lib/money';
import api from '../../../api/client';

interface Props {
  reservationId: string | null;
  onClose: () => void;
  onDone: () => void;
}

const isReady = (room: any) => ['AVAILABLE', 'RESERVED'].includes(room.status) && room.cleanStatus !== 'DIRTY';

export const CheckInModal: React.FC<Props> = ({ reservationId, onClose, onDone }) => {
  const [reservation, setReservation] = useState<any>(null);
  const [rooms, setRooms] = useState<any[]>([]);
  const [roomId, setRoomId] = useState('');
  const [keyCards, setKeyCards] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setReservation(null);
    setError('');
    setKeyCards(1);
    try {
      const [bookingRes, roomsRes] = await Promise.all([
        api.get(`/pms/reservations/${reservationId}`),
        api.get(`/pms/reservations/${reservationId}/available-rooms`)
      ]);
      const booking = bookingRes.data.reservation;
      const free: any[] = roomsRes.data.rooms;
      const sameType = (room: any) => room.roomType?._id === booking.roomType?._id;
      free.sort((a, b) => Number(sameType(b)) - Number(sameType(a)));
      const ready = free.filter(isReady);
      setRooms(free);
      setRoomId((ready.find((room) => room._id === booking.assignedRoom?._id) || ready.find(sameType))?._id || '');
      setReservation(booking);
    } catch (err) {
      setError(errorMessage(err, 'The booking could not be opened.'));
    }
  };

  useEffect(() => {
    if (reservationId) load();
  }, [reservationId]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api.post('/pms/frontdesk/check-in', { reservationId, roomId, keyCardsIssued: keyCards });
      toast.success(res.data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'Check-in failed.'));
    } finally {
      setBusy(false);
    }
  };

  const assigned = rooms.find((room) => room._id === reservation?.assignedRoom?._id);
  const chosen = rooms.find((room) => room._id === roomId);
  const typeChanged = chosen && reservation?.roomType && chosen.roomType?._id !== reservation.roomType._id;

  return (
    <Modal
      isOpen={!!reservationId}
      onClose={onClose}
      title={reservation ? `Check in ${guestName(reservation.guest)}` : 'Check in'}
      subtitle={reservation && `Booking #${reservation.bookingNumber}`}
    >
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !reservation ? (
        <LoadingRows rows={3} />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 p-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Booked room type</dt>
              <dd className="font-semibold text-slate-900">{reservation.roomType?.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Guests</dt>
              <dd className="font-semibold text-slate-900">
                {reservation.adults} adult{reservation.adults === 1 ? '' : 's'}
                {reservation.children > 0 && `, ${reservation.children} child${reservation.children === 1 ? '' : 'ren'}`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Leaves</dt>
              <dd className="font-semibold text-slate-900">{formatDay(reservation.checkOutDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Still to pay</dt>
              <dd className="font-semibold text-slate-900">{birr(reservation.pricing?.balance)}</dd>
            </div>
            {reservation.specialRequests && (
              <div className="col-span-2">
                <dt className="text-xs text-slate-500">Guest's request</dt>
                <dd className="text-slate-900">{reservation.specialRequests}</dd>
              </div>
            )}
          </dl>

          {assigned && !isReady(assigned) && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Room {assigned.roomNumber} was planned for this guest but is not ready ({readable(assigned.status)}). Choose
              another room, or wait until it is ready.
            </p>
          )}

          <Field
            label="Room"
            required
            hint={
              typeChanged
                ? `This is a ${chosen.roomType?.name}, not the booked type. The price of the booking stays the same.`
                : 'Rooms that are not clean or ready yet cannot be chosen.'
            }
          >
            <select required value={roomId} onChange={(e) => setRoomId(e.target.value)} className={inputClass}>
              <option value="">Choose a room</option>
              {rooms.map((room) => (
                <option key={room._id} value={room._id} disabled={!isReady(room)}>
                  Room {room.roomNumber}, {room.roomType?.name}, floor {room.floor}
                  {isReady(room) ? '' : ` (${readable(room.status)})`}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Key cards given">
            <input
              type="number"
              min={1}
              max={6}
              required
              value={keyCards || ''}
              onChange={(e) => setKeyCards(Number(e.target.value))}
              className={inputClass}
            />
          </Field>

          <FormActions onCancel={onClose} submitLabel="Check in" busy={busy} disabled={!roomId} variant="success" />
        </form>
      )}
    </Modal>
  );
};
