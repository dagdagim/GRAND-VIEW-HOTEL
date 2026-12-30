import React, { useState } from 'react';
import { BedDouble, Brush, LogOut, Luggage, Send, ShowerHead, Snowflake, Sparkles } from 'lucide-react';
import guestClient from '../../api/guestClient';
import { errorMessage } from '../../lib/errors';
import { confirmDialog, toast } from '../common/Feedback';
import { Field, inputClass } from '../common/Form';
import { guestButton } from './styles';

const QUICK = [
  { title: 'Clean my room', text: 'We make the bed and tidy up', icon: Brush, category: 'HOUSEKEEPING', item: 'Room Cleaning' },
  { title: 'Extra towels', text: 'Fresh bath and hand towels', icon: ShowerHead, category: 'HOUSEKEEPING', item: 'Extra towels' },
  { title: 'Pillows or blanket', text: 'Brought to your room', icon: BedDouble, category: 'HOUSEKEEPING', item: 'Extra pillows and blanket' },
  { title: 'Toiletries', text: 'Soap, shampoo, toothbrush', icon: Sparkles, category: 'HOUSEKEEPING', item: 'Toiletries' },
  { title: 'Air conditioning', text: 'Too hot, too cold or not working', icon: Snowflake, category: 'MAINTENANCE', item: 'Air conditioning problem' },
  { title: 'Help with bags', text: 'Someone comes to your room', icon: Luggage, category: 'CONCIERGE', item: 'Help with luggage' }
];

/** Ask the hotel for something. Every request shows up under Status. */
export const GuestServices: React.FC<{ onSent: () => void }> = ({ onSent }) => {
  const [sending, setSending] = useState('');
  const [text, setText] = useState('');
  const [category, setCategory] = useState('HOUSEKEEPING');

  const send = async (key: string, path: string, body: object, done: string) => {
    setSending(key);
    try {
      await guestClient.post(path, body);
      toast.success(done);
      onSent();
    } catch (err) {
      toast.error(errorMessage(err, 'Your request was not sent. Please try again.'));
    } finally {
      setSending('');
    }
  };

  const quick = async (option: (typeof QUICK)[number]) => {
    const yes = await confirmDialog({ title: `${option.title}?`, message: 'We will send your request to the hotel team now.', confirmLabel: 'Send request' });
    if (yes) send(option.title, '/guest-portal/service-request', { category: option.category, item: option.item }, 'Request sent. We are on it.');
  };

  const checkOut = async () => {
    const yes = await confirmDialog({
      title: 'Leaving soon?',
      message: 'Reception will prepare your bill so check-out is quick. You still pay and return the key at reception.',
      confirmLabel: 'Prepare my bill'
    });
    if (yes) send('checkout', '/guest-portal/express-checkout', { preferredTime: 'As soon as possible' }, 'Reception is preparing your bill.');
  };

  const tile = 'flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-sm transition duration-200 hover:border-gold-dark active:scale-[0.98] disabled:opacity-50';

  return (
    <section aria-label="Services" className="space-y-5">
      <ul className="deal grid gap-3 sm:grid-cols-2">
        {QUICK.map((option) => (
          <li key={option.title}>
            <button type="button" disabled={!!sending} onClick={() => quick(option)} className={`${tile} h-full w-full`}>
              <option.icon className="mt-0.5 h-5 w-5 shrink-0 text-gold-dark" />
              <span>
                <span className="block text-sm font-semibold text-stone-900">{sending === option.title ? 'Sending…' : option.title}</span>
                <span className="mt-0.5 block text-xs text-stone-500">{option.text}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          send('custom', '/guest-portal/service-request', { category, item: text.trim() }, 'Request sent. We are on it.').then(() => setText(''));
        }}
        className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
      >
        <h2 className="font-serif text-lg font-bold text-stone-900">Something else</h2>
        <Field label="What do you need?">
          <input required maxLength={200} placeholder="An iron, a taxi at 8, a light is broken" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Who can help?">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
            <option value="HOUSEKEEPING">Housekeeping</option>
            <option value="MAINTENANCE">Repairs</option>
            <option value="CONCIERGE">Reception</option>
          </select>
        </Field>
        <button type="submit" disabled={!!sending || !text.trim()} className={`${guestButton} w-full sm:w-auto`}>
          <Send className="h-4 w-4" />
          {sending === 'custom' ? 'Sending…' : 'Send request'}
        </button>
      </form>

      <button type="button" disabled={!!sending} onClick={checkOut} className={`${tile} w-full`}>
        <LogOut className="mt-0.5 h-5 w-5 shrink-0 text-gold-dark" />
        <span>
          <span className="block text-sm font-semibold text-stone-900">Prepare my check-out</span>
          <span className="mt-0.5 block text-xs text-stone-500">Reception gets your bill ready before you come down</span>
        </span>
      </button>
    </section>
  );
};
