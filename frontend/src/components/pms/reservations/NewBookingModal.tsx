import React, { useEffect, useState } from 'react';
import { Modal } from '../../common/Modal';
import { Field, FormActions, inputClass } from '../../common/Form';
import { toast } from '../../common/Feedback';
import { errorMessage } from '../../../lib/errors';
import { addDays, formatDay, hotelToday, nightsBetween } from '../../../lib/dates';
import { birr, DESK_PAYMENT_METHODS } from '../../../lib/money';
import api from '../../../api/client';

const SOURCES = [
  { value: 'PHONE', label: 'Phone call' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'TRAVEL_AGENT', label: 'Travel agent' },
  { value: 'CORPORATE', label: 'Company' },
  { value: 'OTHER', label: 'Other' }
];

const empty = () => ({
  source: 'PHONE',
  checkInDate: addDays(hotelToday(), 1),
  checkOutDate: addDays(hotelToday(), 2),
  adults: '1',
  children: '0',
  roomTypeId: '',
  roomId: '',
  firstName: '',
  lastName: '',
  phone: '',
  email: '',
  specialRequests: '',
  paidAmount: '',
  paymentMethod: 'CASH'
});

/** Records a booking that came by phone, email, an agent or a company, for today or later. */
export const NewBookingModal: React.FC<{ isOpen: boolean; onClose: () => void; onDone: (id: string) => void }> = ({
  isOpen,
  onClose,
  onDone
}) => {
  const [form, setForm] = useState(empty);
  const [types, setTypes] = useState<any[] | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const { checkInDate, checkOutDate } = form;
  const nights = nightsBetween(checkInDate, checkOutDate);

  useEffect(() => {
    if (isOpen) setForm(empty());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setTypes(null);
    setProblem('');
    if (nights < 1) return setProblem('The departure day must be after the arrival day.');
    let current = true;
    api
      .get('/pms/reservations/availability', { params: { checkInDate, checkOutDate } })
      .then((res) => current && setTypes(res.data.types))
      .catch((err) => current && setProblem(errorMessage(err, 'The free rooms could not be loaded.')));
    return () => {
      current = false;
    };
  }, [isOpen, checkInDate, checkOutDate, nights]);

  const field = (key: keyof ReturnType<typeof empty>) => ({
    value: form[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      const { value } = event.target;
      setForm((now) => ({
        ...now,
        [key]: value,
        // A later arrival pushes the departure along, and other dates may need another room
        ...(key === 'checkInDate' && value >= now.checkOutDate ? { checkOutDate: addDays(value, 1) } : {}),
        ...(key === 'checkInDate' || key === 'checkOutDate' ? { roomId: '' } : {})
      }));
    },
    className: inputClass
  });

  const type = types?.find((option) => option._id === form.roomTypeId && option.free > 0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!type) return toast.error('Please choose a room type that is free.');
    setBusy(true);
    try {
      const { firstName, lastName, phone, email, ...booking } = form;
      const res = await api.post('/pms/reservations', {
        ...booking,
        adults: Number(form.adults),
        children: Number(form.children) || 0,
        paidAmount: Number(form.paidAmount) || 0,
        guest: { firstName, lastName, phone, email }
      });
      toast.success(res.data.message);
      onClose();
      onDone(res.data.reservation._id);
    } catch (err) {
      toast.error(errorMessage(err, 'The booking could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="New booking" subtitle="Taken by phone, email, an agent or a company" maxWidth="2xl">
      <form onSubmit={submit} className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <Field label="Booked by" className="col-span-2">
            <select {...field('source')}>
              {SOURCES.map((source) => (
                <option key={source.value} value={source.value}>
                  {source.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Arrives" required className="sm:col-span-2">
            <input type="date" required min={hotelToday()} {...field('checkInDate')} />
          </Field>
          <Field label="Leaves" required className="sm:col-span-2" hint={nights > 0 ? `${nights} night${nights === 1 ? '' : 's'}` : undefined}>
            <input type="date" required min={addDays(checkInDate || hotelToday(), 1)} {...field('checkOutDate')} />
          </Field>
        </div>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-slate-700">
            Room type <span className="text-rose-600">*</span>
          </legend>
          {problem ? (
            <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
              {problem}
            </p>
          ) : !types ? (
            <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">Looking for free rooms…</p>
          ) : (
            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-300">
              {types.map((option) => (
                <label
                  key={option._id}
                  className={`relative flex items-center gap-3 px-3 py-2.5 text-sm ${
                    option.free === 0 ? 'text-slate-400' : 'cursor-pointer hover:bg-slate-50 has-[:checked]:bg-gold-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="roomTypeId"
                    required
                    disabled={option.free === 0}
                    checked={form.roomTypeId === option._id}
                    onChange={() => setForm({ ...form, roomTypeId: option._id, roomId: '' })}
                    className="h-4 w-4 shrink-0 accent-slate-900"
                  />
                  <span className="min-w-0 flex-1">
                    <span className={`block font-semibold ${option.free ? 'text-slate-900' : ''}`}>{option.name}</span>
                    <span className={`text-xs ${option.free ? 'text-slate-500' : ''}`}>
                      {option.free === 0 ? 'Fully booked' : `${option.free} free`}, up to {option.maxAdults} adult
                      {option.maxAdults === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className={`block font-semibold tabular-nums ${option.free ? 'text-slate-900' : ''}`}>{birr(option.total)}</span>
                    <span className="text-xs">{birr(option.basePrice)} a night before tax</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Room" className="col-span-2">
            <select {...field('roomId')} disabled={!type}>
              <option value="">Any free room</option>
              {type?.rooms.map((room: any) => (
                <option key={room._id} value={room._id}>
                  Room {room.roomNumber}, floor {room.floor}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Adults" required>
            <input type="number" min={1} max={type?.maxAdults || 10} required {...field('adults')} />
          </Field>
          <Field label="Children">
            <input type="number" min={0} max={10} {...field('children')} />
          </Field>
        </div>

        <fieldset className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <legend className="sr-only">Guest</legend>
          <Field label="First name" required>
            <input required {...field('firstName')} />
          </Field>
          <Field label="Last name" required>
            <input required {...field('lastName')} />
          </Field>
          <Field label="Phone" required>
            <input type="tel" required placeholder="+251 9..." {...field('phone')} />
          </Field>
          <Field label="Email" hint="The confirmation is sent here">
            <input type="email" {...field('email')} />
          </Field>
          <Field label="Guest's requests" className="sm:col-span-2">
            <input placeholder="Late arrival, quiet room..." {...field('specialRequests')} />
          </Field>
        </fieldset>

        <div className="space-y-3 rounded-xl bg-slate-50 p-4">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-slate-600">Total with VAT and service charge</span>
            <span className="shrink-0 text-lg font-bold tabular-nums text-slate-900">{type ? birr(type.total) : '—'}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Deposit received (ETB)" hint="Leave empty if nothing was paid yet">
              <input type="number" min={0} max={type?.total} step="0.01" placeholder="0" {...field('paidAmount')} />
            </Field>
            <Field label="Paid with">
              <select {...field('paymentMethod')} disabled={!(Number(form.paidAmount) > 0)}>
                {DESK_PAYMENT_METHODS.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {type && (
            <p className="text-xs text-slate-500">
              {formatDay(checkInDate)} to {formatDay(checkOutDate)}. The room is held as soon as you save.
            </p>
          )}
        </div>

        <FormActions onCancel={onClose} submitLabel="Save booking" busy={busy} disabled={!type} />
      </form>
    </Modal>
  );
};
