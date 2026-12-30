import React, { useEffect, useState } from 'react';
import { Clock, Minus, Plus, Search, ShoppingBag, Utensils } from 'lucide-react';
import guestClient from '../../api/guestClient';
import { errorMessage } from '../../lib/errors';
import { percent, useHotelInfo } from '../../lib/hotel';
import { birr } from '../../lib/money';
import { Count } from '../../lib/motion';
import { Picture, fetchAhead } from '../../lib/photos';
import { toast } from '../common/Feedback';
import { Field, FilterTabs, inputClass } from '../common/Form';
import { Modal } from '../common/Modal';
import { EmptyState, ErrorState, LoadingCards } from '../common/PageStates';
import { DEFAULT_DISH_IMAGE, dishImage } from './dishImages';
import { guestButton } from './styles';

const MAX_QUANTITY = 20;
const DISH_SIZES = '(max-width: 640px) and (min-resolution: 2.5dppx) 66vw, (max-width: 640px) 100vw, 24rem';

const Quantity: React.FC<{ name: string; value: number; onChange: (change: number) => void }> = ({ name, value, onChange }) => (
  <div className="flex shrink-0 items-center rounded-xl border border-stone-300 bg-white">
    <button type="button" aria-label={`One less ${name}`} onClick={() => onChange(-1)} className="p-3 text-stone-700 hover:bg-stone-50">
      <Minus className="h-4 w-4" />
    </button>
    <span key={value} className="min-w-[20px] animate-bump text-center text-sm font-bold text-stone-900">
      {value}
    </span>
    <button type="button" aria-label={`One more ${name}`} disabled={value >= MAX_QUANTITY} onClick={() => onChange(1)} className="p-3 text-stone-700 hover:bg-stone-50 disabled:opacity-40">
      <Plus className="h-4 w-4" />
    </button>
  </div>
);

// The page asks for the menu as soon as the guest is signed in, before the menu itself is on the screen
let menu: Promise<{ data: { categories?: Record<string, any[]> } }> | null = null;
export const fetchMenu = () => {
  menu ||= guestClient.get('/guest-portal/menu').finally(() => window.setTimeout(() => (menu = null), 5000));
  return menu;
};

/** The photo of a dish, or a general one when that cannot be loaded. */
const DishPhoto: React.FC<{ src: string; first: boolean; className: string }> = ({ src, ...image }) => {
  const [broken, setBroken] = useState(false);
  return (
    <Picture
      key={String(broken)}
      src={broken ? DEFAULT_DISH_IMAGE : src}
      sizes={DISH_SIZES}
      onError={() => setBroken(true)}
      {...image}
    />
  );
};

/** Room service menu, basket and order. The order goes on the room bill. */
export const GuestMenu: React.FC<{ onOrdered: () => void }> = ({ onOrdered }) => {
  const { taxRate, serviceChargeRate } = useHotelInfo();
  const [categories, setCategories] = useState<Record<string, any[]> | null>(null);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [reviewing, setReviewing] = useState(false);
  const [notes, setNotes] = useState('');
  const [ordering, setOrdering] = useState(false);

  const load = async () => {
    setError('');
    try {
      const { data } = await fetchMenu();
      setCategories(data.categories || {});
      // The rest of the menu is ready before the guest scrolls to it
      fetchAhead([...new Set((Object.values(data.categories || {}) as any[][]).flat().map(dishImage))], DISH_SIZES);
    } catch (err) {
      menu = null;
      setError(errorMessage(err, 'We could not load the menu.'));
    }
  };
  useEffect(() => {
    load();
  }, []);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!categories) return <LoadingCards cards={4} label="Loading the menu" className="grid gap-4 sm:grid-cols-2" />;

  const dishes = Object.values(categories).flat();
  const words = search.trim().toLowerCase();
  const shown = (category === 'ALL' ? dishes : categories[category] || []).filter(
    (dish) => !words || [dish.name, dish.description, ...(dish.dietaryTags || [])].join(' ').toLowerCase().includes(words)
  );

  const change = (id: string, amount: number) =>
    setBasket((old) => {
      const { [id]: current = 0, ...rest } = old;
      const quantity = Math.min(MAX_QUANTITY, current + amount);
      return quantity > 0 ? { ...rest, [id]: quantity } : rest;
    });

  const lines = dishes.filter((dish) => basket[dish._id]).map((dish) => ({ dish, quantity: basket[dish._id] }));
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const cents = (value: number) => Math.round(value * 100) / 100;
  const subtotal = lines.reduce((sum, line) => sum + line.dish.price * line.quantity, 0);
  const tax = cents(subtotal * taxRate);
  const service = cents(subtotal * serviceChargeRate);
  const total = cents(subtotal + tax + service);

  const order = async () => {
    setOrdering(true);
    try {
      await guestClient.post('/guest-portal/order', {
        items: lines.map(({ dish, quantity }) => ({ menuItemId: dish._id, quantity })),
        notes: notes.trim()
      });
      toast.success('Your order is with the kitchen.');
      setBasket({});
      setNotes('');
      setReviewing(false);
      onOrdered();
    } catch (err) {
      toast.error(errorMessage(err, 'Your order was not sent. Please try again.'));
    } finally {
      setOrdering(false);
    }
  };

  return (
    <section aria-label="Room service menu" className={count ? 'pb-24' : ''}>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input type="search" aria-label="Search the menu" placeholder="Search the menu" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} py-2.5 pl-10`} />
      </div>
      <FilterTabs
        label="Menu section"
        value={category}
        onChange={setCategory}
        options={[{ value: 'ALL', label: 'All' }, ...Object.keys(categories).map((name) => ({ value: name, label: name }))]}
      />

      {shown.length === 0 ? (
        <EmptyState icon={Utensils} title={words ? 'No dish matches your search' : 'Nothing on the menu right now'} />
      ) : (
        <ul key={category} className="deal mt-4 grid gap-4 sm:grid-cols-2">
          {shown.map((dish, i) => (
            <li key={dish._id} className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
              <DishPhoto
                src={dishImage(dish)}
                first={i < 3}
                className="h-40 w-full bg-stone-100 object-cover"
              />
              <div className="flex flex-1 flex-col p-4">
                <h3 className="font-serif text-lg font-bold leading-snug text-stone-900">{dish.name}</h3>
                <p className="mt-1 text-sm leading-relaxed text-stone-600">{dish.description}</p>
                <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {dish.preparationTimeMinutes || 20} min
                  </span>
                  {dish.dietaryTags?.map((tag: string) => (
                    <span key={tag} className="font-semibold text-emerald-700">
                      {tag}
                    </span>
                  ))}
                </p>
                <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                  <span className="font-serif text-lg font-bold text-stone-900">{birr(dish.price)}</span>
                  {basket[dish._id] ? (
                    <Quantity name={dish.name} value={basket[dish._id]} onChange={(amount) => change(dish._id, amount)} />
                  ) : (
                    <button type="button" aria-label={`Add ${dish.name}`} onClick={() => change(dish._id, 1)} className={`${guestButton} !min-h-[44px] !py-2`}>
                      <Plus className="h-4 w-4" />
                      Add
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 animate-slide-up border-t border-stone-200 bg-white p-4 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
          <button type="button" onClick={() => setReviewing(true)} className={`${guestButton} mx-auto flex w-full max-w-3xl !justify-between`}>
            <span className="flex items-center gap-2">
              <ShoppingBag key={count} className="h-4 w-4 animate-bump" />
              See order ({count})
            </span>
            <span className="tabular-nums">
              <Count value={birr(total)} />
            </span>
          </button>
        </div>
      )}

      <Modal isOpen={reviewing && count > 0} onClose={() => setReviewing(false)} title="Your order" subtitle="Delivered to your room" maxWidth="md">
        <ul className="divide-y divide-stone-100">
          {lines.map(({ dish, quantity }) => (
            <li key={dish._id} className="flex items-center justify-between gap-3 py-3 first:pt-0">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-stone-900">{dish.name}</p>
                <p className="text-xs text-stone-500">{birr(dish.price * quantity)}</p>
              </div>
              <Quantity name={dish.name} value={quantity} onChange={(amount) => change(dish._id, amount)} />
            </li>
          ))}
        </ul>
        <Field label="Note for the kitchen" className="mt-3">
          <textarea rows={2} maxLength={500} placeholder="Allergies, no chilli, extra plates" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
        </Field>
        <dl className="mt-4 space-y-1.5 border-t border-stone-100 pt-4 text-sm text-stone-600">
          {[
            ['Food and drinks', subtotal],
            [`VAT (${percent(taxRate)})`, tax],
            [`Service charge (${percent(serviceChargeRate)})`, service]
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between">
              <dt>{label}</dt>
              <dd>{birr(Number(value))}</dd>
            </div>
          ))}
          <div className="flex justify-between pt-2 text-base font-bold text-stone-900">
            <dt>Total on your room bill</dt>
            <dd>{birr(total)}</dd>
          </div>
        </dl>
        <button type="button" disabled={ordering} onClick={order} className={`${guestButton} mt-5 w-full`}>
          {ordering ? 'Sending…' : 'Send order to the kitchen'}
        </button>
      </Modal>
    </section>
  );
};
