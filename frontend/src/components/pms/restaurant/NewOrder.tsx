import React, { useEffect, useState } from 'react';
import { Minus, Plus, Search, UtensilsCrossed } from 'lucide-react';
import { Button, Field, FilterTabs, inputClass } from '../../common/Form';
import { EmptyState, ErrorState, LoadingCards } from '../../common/PageStates';
import { toast } from '../../common/Feedback';
import { errorMessage } from '../../../lib/errors';
import { readable } from '../../../lib/labels';
import { birr } from '../../../lib/money';
import api from '../../../api/client';

type OrderType = 'DINE_IN' | 'ROOM_SERVICE' | 'TAKEAWAY';
const TYPES: { value: OrderType; label: string }[] = [
  { value: 'DINE_IN', label: 'At a table' },
  { value: 'ROOM_SERVICE', label: 'To a room' },
  { value: 'TAKEAWAY', label: 'Takeaway' }
];

/** The menu on the left and the order being taken on the right. */
export const NewOrder: React.FC<{ onPlaced: () => void }> = ({ onPlaced }) => {
  const [catalog, setCatalog] = useState<{ categories: any[]; items: any[]; tables: any[] } | null>(null);
  const [rooms, setRooms] = useState<{ roomNumber: string; guestName: string }[]>([]);
  const [rates, setRates] = useState({ taxRate: 0.15, serviceChargeRate: 0.1 });
  const [error, setError] = useState('');
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');

  const [cart, setCart] = useState<Record<string, number>>({});
  const [type, setType] = useState<OrderType>('DINE_IN');
  const [tableId, setTableId] = useState('');
  const [chargeToRoom, setChargeToRoom] = useState(false);
  const [roomNumber, setRoomNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError('');
    try {
      const [catalogRes, roomsRes, settingsRes] = await Promise.all([
        api.get('/pms/restaurant/catalog'),
        api.get('/pms/restaurant/in-house-rooms'),
        api.get('/pms/settings')
      ]);
      setCatalog(catalogRes.data);
      setRooms(roomsRes.data.rooms);
      setRates(settingsRes.data.settings.finance);
    } catch (err) {
      setError(errorMessage(err, 'The menu could not be loaded.'));
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!catalog) return <LoadingCards label="Loading the menu" />;

  const change = (id: string, by: number) =>
    setCart((current) => {
      const { [id]: quantity = 0, ...others } = current;
      const next = Math.min(99, quantity + by);
      return next > 0 ? { ...others, [id]: next } : others;
    });

  const text = search.trim().toLowerCase();
  const shown = catalog.items.filter(
    (item) => (category === 'ALL' || item.category?._id === category) && item.name.toLowerCase().includes(text)
  );
  const lines = catalog.items.filter((item) => cart[item._id]).map((item) => ({ ...item, quantity: cart[item._id] }));
  const cents = (amount: number) => Math.round(amount * 100) / 100;
  const subtotal = lines.reduce((total, line) => total + line.price * line.quantity, 0);
  const tax = cents(subtotal * rates.taxRate);
  const serviceCharge = cents(subtotal * rates.serviceChargeRate);
  const toRoomBill = type === 'ROOM_SERVICE' || chargeToRoom;

  const place = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api.post('/pms/restaurant/orders', {
        orderType: type,
        tableId: type === 'DINE_IN' ? tableId || undefined : undefined,
        chargeRoomNumber: toRoomBill ? roomNumber : undefined,
        items: lines.map((line) => ({ menuItemId: line._id, quantity: line.quantity })),
        notes: notes || undefined
      });
      toast.success(res.data.message);
      setCart({});
      setNotes('');
      setTableId('');
      setRoomNumber('');
      setChargeToRoom(false);
      onPlaced();
    } catch (err) {
      toast.error(errorMessage(err, 'The order could not be placed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      <div className="min-w-0 space-y-3 lg:col-span-7 xl:col-span-8">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search the menu"
            placeholder="Search the menu"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
        <FilterTabs
          label="Menu section"
          value={category}
          onChange={setCategory}
          options={[{ value: 'ALL', label: 'Whole menu' }, ...catalog.categories.map((entry) => ({ value: entry._id, label: entry.name }))]}
        />
        {shown.length === 0 ? (
          <EmptyState icon={UtensilsCrossed} title="Nothing on the menu matches" />
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((item) => (
              <button
                key={item._id}
                type="button"
                onClick={() => change(item._id, 1)}
                className={`flex items-start justify-between gap-3 rounded-xl border bg-white p-3.5 text-left transition-colors hover:border-slate-400 ${
                  cart[item._id] ? 'border-slate-900' : 'border-slate-200'
                }`}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold leading-snug text-slate-900">{item.name}</span>
                  <span className="mt-0.5 block text-sm tabular-nums text-slate-600">{birr(item.price)}</span>
                </span>
                <span
                  className={`flex h-7 min-w-[1.75rem] shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold ${
                    cart[item._id] ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {cart[item._id] || <Plus className="h-4 w-4" />}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <form
        id="new-order"
        onSubmit={place}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:sticky lg:top-20 lg:col-span-5 xl:col-span-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900">Order</h2>
          {lines.length > 0 && (
            <button type="button" onClick={() => setCart({})} className="text-xs font-semibold text-rose-700 hover:underline">
              Clear
            </button>
          )}
        </div>

        <FilterTabs label="Where the food goes" value={type} onChange={(value) => setType(value as OrderType)} options={TYPES} />

        {type === 'DINE_IN' && (
          <Field label="Table" required>
            <select required value={tableId} onChange={(event) => setTableId(event.target.value)} className={inputClass}>
              <option value="">Choose a table</option>
              {catalog.tables.map((table) => (
                <option key={table._id} value={table._id}>
                  {table.tableNumber}, {table.capacity} seats{table.status !== 'AVAILABLE' && ` (${readable(table.status).toLowerCase()})`}
                </option>
              ))}
            </select>
          </Field>
        )}
        {type !== 'ROOM_SERVICE' && (
          <label className="flex items-center gap-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={chargeToRoom}
              onChange={(event) => setChargeToRoom(event.target.checked)}
              className="h-4 w-4 accent-slate-900"
            />
            Put it on a room bill
          </label>
        )}
        {toRoomBill && (
          <Field label="Room" required hint={rooms.length === 0 ? 'No guest is checked in right now.' : 'The amount goes on this guest\'s bill.'}>
            <select required value={roomNumber} onChange={(event) => setRoomNumber(event.target.value)} className={inputClass}>
              <option value="">Choose the guest's room</option>
              {rooms.map((room) => (
                <option key={room.roomNumber} value={room.roomNumber}>
                  Room {room.roomNumber}, {room.guestName}
                </option>
              ))}
            </select>
          </Field>
        )}

        {lines.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">Tap dishes on the menu to add them.</p>
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {lines.map((line) => (
                <li key={line._id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">{line.name}</span>
                    <span className="text-xs tabular-nums text-slate-500">{birr(line.price * line.quantity)}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Button small variant="secondary" className="!px-2" icon={Minus} aria-label={`One less ${line.name}`} onClick={() => change(line._id, -1)} />
                    <span className="w-7 text-center text-sm font-bold tabular-nums">{line.quantity}</span>
                    <Button small variant="secondary" className="!px-2" icon={Plus} aria-label={`One more ${line.name}`} onClick={() => change(line._id, 1)} />
                  </span>
                </li>
              ))}
            </ul>
            <Field label="Note for the kitchen">
              <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="No onions" className={inputClass} />
            </Field>
            <dl className="space-y-1 border-t border-slate-100 pt-3 text-sm text-slate-600">
              {[
                ['Subtotal', subtotal],
                ['VAT', tax],
                ['Service charge', serviceCharge]
              ].map(([label, amount]) => (
                <div key={label} className="flex justify-between">
                  <dt>{label}</dt>
                  <dd className="tabular-nums">{birr(amount as number)}</dd>
                </div>
              ))}
              <div className="flex items-baseline justify-between pt-1 font-bold text-slate-900">
                <dt>Total</dt>
                <dd className="text-lg tabular-nums">{birr(subtotal + tax + serviceCharge)}</dd>
              </div>
            </dl>
          </>
        )}

        <Button type="submit" variant="success" busy={busy} disabled={lines.length === 0} className="w-full">
          Send to kitchen
        </Button>
        {!toRoomBill && <p className="text-center text-xs text-slate-500">The guest pays when the food is served.</p>}
      </form>

      {lines.length > 0 && (
        <a
          href="#new-order"
          className="fixed inset-x-4 bottom-4 z-30 flex items-center justify-between rounded-xl bg-slate-900 px-5 py-3.5 text-sm font-semibold text-white shadow-xl lg:hidden"
        >
          <span>
            {lines.reduce((total, line) => total + line.quantity, 0)} in the order
          </span>
          <span className="tabular-nums">{birr(subtotal + tax + serviceCharge)}</span>
        </a>
      )}
    </div>
  );
};
