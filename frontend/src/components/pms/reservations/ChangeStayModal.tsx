import React, { useEffect, useState } from 'react';
import { Modal } from '../../common/Modal';
import { Button, Field, FormActions, inputClass } from '../../common/Form';
import { ErrorState, LoadingRows } from '../../common/PageStates';
import { toast } from '../../common/Feedback';
import { errorMessage } from '../../../lib/errors';
import { addDays, formatDay, formatShortDay, hotelToday, toDay } from '../../../lib/dates';
import { guestName } from '../../../lib/labels';
import { birr } from '../../../lib/money';
import api from '../../../api/client';

interface Props {
  reservationId: string | null;
  onClose: () => void;
  onDone: () => void;
}

/** Changes dates, guests or room of a booking, or the departure day of a guest in house, showing the new price first. */
export const ChangeStayModal: React.FC<Props> = ({ reservationId, onClose, onDone }) => {
  const [booking, setBooking] = useState<any>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ checkInDate: '', checkOutDate: '', adults: '1', children: '0', roomTypeId: '', roomId: '' });
  const [types, setTypes] = useState<any[]>([]);
  const [plan, setPlan] = useState<any>(null);
  const [problem, setProblem] = useState('');
  const [moveOthers, setMoveOthers] = useState(false);
  const [busy, setBusy] = useState(false);

  const inHouse = booking?.status === 'CHECKED_IN';

  const load = async () => {
    setBooking(null);
    setError('');
    try {
      const { reservation } = (await api.get(`/pms/reservations/${reservationId}`)).data;
      const today = hotelToday();
      const leaves = toDay(reservation.checkOutDate);
      setForm({
        checkInDate: toDay(reservation.checkInDate),
        // A guest who should have left already needs a new departure day anyway
        checkOutDate: leaves < today ? addDays(today, 1) : leaves,
        adults: String(reservation.adults),
        children: String(reservation.children),
        roomTypeId: reservation.roomType?._id || '',
        roomId: ''
      });
      setBooking(reservation);
    } catch (err) {
      setError(errorMessage(err, 'The booking could not be opened.'));
    }
  };

  useEffect(() => {
    if (reservationId) load();
  }, [reservationId]);

  /** Only what staff really changed, so an old arrival day is not sent back as a new one. */
  const changes = () => ({
    ...(form.checkInDate !== toDay(booking.checkInDate) && { checkInDate: form.checkInDate }),
    ...(form.checkOutDate !== toDay(booking.checkOutDate) && { checkOutDate: form.checkOutDate }),
    ...(Number(form.adults) !== booking.adults && { adults: Number(form.adults) }),
    ...(Number(form.children) !== booking.children && { children: Number(form.children) }),
    ...(form.roomTypeId !== booking.roomType?._id && { roomTypeId: form.roomTypeId }),
    ...(form.roomId && { roomId: form.roomId })
  });
  const changed = booking && Object.keys(changes()).length > 0;

  // Ask the server what the change would mean, a moment after the last edit
  useEffect(() => {
    if (!booking || !reservationId) return;
    setPlan(null);
    setProblem('');
    setMoveOthers(false);
    if (!changed) return;
    let current = true;
    const timer = setTimeout(() => {
      api
        .patch(`/pms/reservations/${reservationId}`, { ...changes(), preview: true })
        .then((res) => current && setPlan(res.data))
        .catch((err) => current && setProblem(errorMessage(err, 'The new price could not be worked out.')));
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [booking, form]);

  // Room types and rooms that are free for the new dates
  useEffect(() => {
    if (!booking || inHouse || !(form.checkOutDate > form.checkInDate)) return;
    let current = true;
    api
      .get('/pms/reservations/availability', {
        params: { checkInDate: form.checkInDate, checkOutDate: form.checkOutDate, reservationId }
      })
      .then((res) => current && setTypes(res.data.types))
      .catch(() => current && setTypes([]));
    return () => {
      current = false;
    };
  }, [booking, form.checkInDate, form.checkOutDate]);

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((now) => ({ ...now, [key]: event.target.value, ...(key !== 'roomId' && key !== 'adults' && key !== 'children' && { roomId: '' }) })),
    className: inputClass
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api.patch(`/pms/reservations/${reservationId}`, { ...changes(), moveOthers });
      toast.success(res.data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'The booking could not be changed.'));
    } finally {
      setBusy(false);
    }
  };

  const freeRooms = types.find((type) => type._id === form.roomTypeId)?.rooms || [];
  const needsMove = plan?.moves?.length > 0;

  return (
    <Modal
      isOpen={!!reservationId}
      onClose={onClose}
      title={inHouse ? 'Extend or shorten the stay' : 'Change booking'}
      subtitle={
        booking
          ? `${guestName(booking.guest)}, #${booking.bookingNumber}${booking.assignedRoom ? `, Room ${booking.assignedRoom.roomNumber}` : ''}`
          : undefined
      }
      maxWidth="xl"
    >
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !booking ? (
        <LoadingRows rows={3} label="Loading the booking" />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Arrives" hint={inHouse ? 'Already checked in' : undefined}>
              <input
                type="date"
                required
                disabled={inHouse}
                min={form.checkInDate < hotelToday() ? form.checkInDate : hotelToday()}
                {...field('checkInDate')}
              />
            </Field>
            <Field label="Leaves" required hint={form.checkOutDate ? formatDay(form.checkOutDate) : undefined}>
              <input
                type="date"
                required
                min={inHouse && hotelToday() > form.checkInDate ? hotelToday() : addDays(form.checkInDate || hotelToday(), 1)}
                {...field('checkOutDate')}
              />
            </Field>
            <Field label="Adults" required>
              <input type="number" min={1} max={10} required {...field('adults')} />
            </Field>
            <Field label="Children">
              <input type="number" min={0} max={10} {...field('children')} />
            </Field>
          </div>

          {inHouse ? (
            <div className="flex flex-wrap gap-2">
              {[1, 2, 7].map((count) => (
                <Button
                  key={count}
                  small
                  variant="secondary"
                  onClick={() => setForm({ ...form, checkOutDate: addDays(form.checkOutDate, count) })}
                >
                  Add {count === 7 ? 'a week' : `${count} night${count === 1 ? '' : 's'}`}
                </Button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Room type">
                <select {...field('roomTypeId')}>
                  {!types.some((type) => type._id === booking.roomType?._id) && (
                    <option value={booking.roomType?._id}>{booking.roomType?.name}</option>
                  )}
                  {types.map((type) => (
                    <option key={type._id} value={type._id} disabled={type.free === 0 && type._id !== booking.roomType?._id}>
                      {type.name}
                      {type.free === 0 ? ' (fully booked)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Room">
                <select {...field('roomId')}>
                  <option value="">Keep the room if it is free</option>
                  {freeRooms.map((room: any) => (
                    <option key={room._id} value={room._id}>
                      Room {room.roomNumber}, floor {room.floor}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}

          <div aria-live="polite" className="space-y-3">
            {problem ? (
              <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                {problem}
              </p>
            ) : plan ? (
              <>
                <dl className="space-y-1.5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
                  <div className="flex justify-between gap-3">
                    <dt>
                      {plan.nights} night{plan.nights === 1 ? '' : 's'} in Room {plan.roomNumber}, {birr(plan.rate)} a night
                    </dt>
                    <dd className="shrink-0 tabular-nums">
                      {plan.difference === 0 ? 'Same price' : `${plan.difference > 0 ? '+ ' : '− '}${birr(Math.abs(plan.difference))}`}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>New total</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{birr(plan.newTotal)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
                    <dt>{plan.balance < 0 ? 'To give back to the guest' : 'Left to pay'}</dt>
                    <dd className="tabular-nums">{birr(Math.abs(plan.balance))}</dd>
                  </div>
                </dl>
                {plan.roomChanges && !inHouse && booking.assignedRoom && !form.roomId && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    Room {booking.assignedRoom.roomNumber} does not fit this change, so the booking moves to Room {plan.roomNumber}.
                  </p>
                )}
                {needsMove && (
                  <label className="relative flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    <input
                      type="checkbox"
                      checked={moveOthers}
                      onChange={(event) => setMoveOthers(event.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-slate-900"
                    />
                    <span>
                      <span className="block font-semibold">The room is booked for someone else during these nights.</span>
                      {plan.moves.map((move: any) => (
                        <span key={move.bookingNumber} className="block">
                          Move {move.guestName} (arrives {formatShortDay(move.checkInDate)}) to Room {move.newRoomNumber}, same room type.
                        </span>
                      ))}
                    </span>
                  </label>
                )}
              </>
            ) : (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">
                {changed ? 'Working out the new price…' : 'Change something to see the new price.'}
              </p>
            )}
          </div>

          <FormActions onCancel={onClose} submitLabel="Save changes" busy={busy} disabled={!plan || (needsMove && !moveOthers)} />
        </form>
      )}
    </Modal>
  );
};
