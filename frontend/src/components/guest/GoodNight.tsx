import React, { useState } from 'react';
import guestClient from '../../api/guestClient';
import { errorMessage } from '../../lib/errors';
import { toast } from '../common/Feedback';
import { Field, inputClass } from '../common/Form';
import { Modal } from '../common/Modal';
import { guestButton } from './styles';

const BREAKFASTS = ['', 'Breakfast in the restaurant', 'Breakfast in my room'];

/** Tell reception the day is over: quiet hours, wake-up call, evening service and breakfast. */
export const GoodNight: React.FC<{ stay: any; onClose: () => void; onSaved: (stay: any) => void }> = ({ stay, onClose, onSaved }) => {
  const [quiet, setQuiet] = useState(true);
  const [wakeUp, setWakeUp] = useState(/^\d{2}:\d{2}$/.test(stay.wakeUpCallTime) ? stay.wakeUpCallTime : '');
  const [turndown, setTurndown] = useState(!!stay.dayFinished && stay.turndownRequested);
  const [breakfast, setBreakfast] = useState(BREAKFASTS.includes(stay.breakfastPreference) ? stay.breakfastPreference : '');
  const [notes, setNotes] = useState(stay.dayFinished ? stay.dayFinishedNotes : '');
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await guestClient.post('/guest-portal/day-finished', {
        enableDnd: quiet,
        wakeUpCallTime: wakeUp,
        turndownRequested: turndown,
        turndownItem: 'Evening room service and drinking water',
        breakfastPreference: breakfast,
        notes: notes.trim()
      });
      toast.success('Reception has your plans. Good night!');
      onSaved({
        dayFinished: true,
        wakeUpCallTime: data.wakeUpCallTime,
        doNotDisturb: data.doNotDisturb,
        turndownRequested: data.turndownRequested,
        breakfastPreference: data.breakfastPreference,
        dayFinishedNotes: data.dayFinishedNotes
      });
    } catch (err) {
      toast.error(errorMessage(err, 'We could not save this. Please try again.'));
      setSaving(false);
    }
  };

  const check = (label: string, text: string, value: boolean, onChange: (value: boolean) => void) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 p-3">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-stone-900" />
      <span>
        <span className="block text-sm font-semibold text-stone-900">{label}</span>
        <span className="block text-xs text-stone-500">{text}</span>
      </span>
    </label>
  );

  return (
    <Modal isOpen onClose={onClose} title="Good night" subtitle="Tell reception your plans for tonight and tomorrow" maxWidth="md">
      <form onSubmit={save} className="space-y-4">
        {check('Do not disturb', 'Nobody knocks until you turn it off', quiet, setQuiet)}
        {check('Evening room service', 'We prepare your bed and bring drinking water', turndown, setTurndown)}
        <Field label="Wake-up call" hint="Leave empty for no call.">
          <input type="time" value={wakeUp} onChange={(e) => setWakeUp(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Breakfast tomorrow">
          <select value={breakfast} onChange={(e) => setBreakfast(e.target.value)} className={inputClass}>
            {BREAKFASTS.map((option) => (
              <option key={option} value={option}>
                {option || 'Not decided'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Note for reception">
          <textarea rows={2} maxLength={500} placeholder="A taxi to the airport at 8" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
        </Field>
        <button type="submit" disabled={saving} className={`${guestButton} w-full`}>
          {saving ? 'Sending…' : 'Tell reception'}
        </button>
      </form>
    </Modal>
  );
};
