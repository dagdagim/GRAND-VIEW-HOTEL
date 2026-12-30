import React, { useEffect, useState } from 'react';
import { Modal } from '../../common/Modal';
import { Field, FormActions, inputClass } from '../../common/Form';
import { toast } from '../../common/Feedback';
import { errorMessage } from '../../../lib/errors';
import { addDays, formatDay, hotelToday } from '../../../lib/dates';
import { birr, DESK_PAYMENT_METHODS } from '../../../lib/money';
import api from '../../../api/client';

interface Props {
  isOpen: boolean;
  rooms: any[];
  initialRoomId: string;
  onClose: () => void;
  onDone: () => void;
}

const EMPTY = {
  roomId: '',
  nights: 1,
  adults: 1,
  children: 0,
  firstName: '',
  lastName: '',
  phone: '',
  email: '',
  idType: 'PASSPORT',
  idNumber: '',
  nationality: 'Ethiopian',
  paymentMethod: 'CASH',
  paidAmount: ''
};

/** Books and checks in a guest who arrives without a booking, in one step. */
export const WalkInModal: React.FC<Props> = ({ isOpen, rooms, initialRoomId, onClose, onDone }) => {
  const [form, setForm] = useState(EMPTY);
  const [rates, setRates] = useState<{ taxRate: number; serviceChargeRate: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm({ ...EMPTY, roomId: initialRoomId });
    api
      .get('/pms/settings')
      .then((res) => setRates(res.data.settings.finance))
      .catch(() => setRates(null));
  }, [isOpen, initialRoomId]);

  const set =
    (key: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const value = event.target.type === 'number' && key !== 'paidAmount' ? Number(event.target.value) : event.target.value;
      setForm((current) => ({ ...current, [key]: value }));
    };

  const today = hotelToday();
  const checkOutDate = addDays(today, form.nights || 1);
  const roomType = rooms.find((room) => room._id === form.roomId)?.roomType;
  const subtotal = (roomType?.basePrice || 0) * (form.nights || 0);
  const cents = (amount: number) => Math.round(amount * 100) / 100;
  const total = rates ? cents(subtotal + cents(subtotal * rates.taxRate) + cents(subtotal * rates.serviceChargeRate)) : 0;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { firstName, lastName, phone, email, idType, idNumber, nationality } = form;
      const res = await api.post('/pms/reservations/walk-in', {
        roomId: form.roomId,
        checkInDate: today,
        checkOutDate,
        adults: form.adults,
        children: form.children,
        guest: { firstName, lastName, phone, email, idType, idNumber, nationality },
        paymentMethod: form.paymentMethod,
        paidAmount: Number(form.paidAmount) || 0,
        checkInNow: true
      });
      toast.success(res.data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'The guest could not be checked in.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Walk-in guest"
      subtitle="Books the room and checks the guest in now"
      maxWidth="xl"
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <Field
            label="Room"
            required
            className="col-span-2 sm:col-span-6"
            hint={rooms.length === 0 ? 'No room is clean and free right now.' : undefined}
          >
            <select required value={form.roomId} onChange={set('roomId')} className={inputClass}>
              <option value="">Choose a free room</option>
              {rooms.map((room) => (
                <option key={room._id} value={room._id}>
                  Room {room.roomNumber}, {room.roomType?.name}, {birr(room.roomType?.basePrice)} a night
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nights" required className="col-span-2" hint={`Leaves ${formatDay(checkOutDate)}`}>
            <input type="number" min={1} max={90} required value={form.nights || ''} onChange={set('nights')} className={inputClass} />
          </Field>
          <Field label="Adults" required className="sm:col-span-2" hint={roomType && `Up to ${roomType.maxAdults}`}>
            <input type="number" min={1} max={roomType?.maxAdults || 10} required value={form.adults || ''} onChange={set('adults')} className={inputClass} />
          </Field>
          <Field label="Children" className="sm:col-span-2" hint={roomType && `Up to ${roomType.maxChildren}`}>
            <input type="number" min={0} max={roomType?.maxChildren ?? 10} value={form.children} onChange={set('children')} className={inputClass} />
          </Field>
        </div>

        <fieldset className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <legend className="sr-only">Guest</legend>
          <Field label="First name" required>
            <input required value={form.firstName} onChange={set('firstName')} className={inputClass} />
          </Field>
          <Field label="Last name" required>
            <input required value={form.lastName} onChange={set('lastName')} className={inputClass} />
          </Field>
          <Field label="Phone" required>
            <input type="tel" required value={form.phone} onChange={set('phone')} placeholder="+251 9..." className={inputClass} />
          </Field>
          <Field label="Email" hint="The room passcode is sent here">
            <input type="email" value={form.email} onChange={set('email')} className={inputClass} />
          </Field>
          <Field label="ID type">
            <select value={form.idType} onChange={set('idType')} className={inputClass}>
              <option value="PASSPORT">Passport</option>
              <option value="NATIONAL_ID">National ID</option>
              <option value="DRIVERS_LICENSE">Driving licence</option>
            </select>
          </Field>
          <Field label="ID number">
            <input value={form.idNumber} onChange={set('idNumber')} className={inputClass} />
          </Field>
          <Field label="Nationality">
            <input value={form.nationality} onChange={set('nationality')} className={inputClass} />
          </Field>
        </fieldset>

        <div className="space-y-3 rounded-xl bg-slate-50 p-4">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-slate-600">Total with VAT and service charge</span>
            <span className="text-lg font-bold text-slate-900">{roomType && rates ? birr(total) : '—'}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Paid now (ETB)" hint="Leave empty to pay at check-out">
              <input
                type="number"
                min={0}
                max={total || undefined}
                step="0.01"
                value={form.paidAmount}
                onChange={set('paidAmount')}
                placeholder="0"
                className={inputClass}
              />
            </Field>
            <Field label="Paid with">
              <select value={form.paymentMethod} onChange={set('paymentMethod')} className={inputClass}>
                {DESK_PAYMENT_METHODS.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <FormActions onCancel={onClose} submitLabel="Book and check in" busy={busy} variant="success" />
      </form>
    </Modal>
  );
};
