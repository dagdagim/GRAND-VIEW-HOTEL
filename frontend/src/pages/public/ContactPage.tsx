import React, { useState } from 'react';
import { CheckCircle2, Clock, Mail, MapPin, Phone, Send } from 'lucide-react';
import api from '../../api/client';
import { Field } from '../../components/common/Form';
import { errorMessage } from '../../lib/errors';
import { telHref, useHotelInfo } from '../../lib/hotel';

const SUBJECTS = ['General question', 'Room booking', 'Group or embassy booking', 'Dining and events', 'Airport shuttle'];
const EMPTY = { name: '', email: '', phone: '', subject: SUBJECTS[0], message: '' };

export const ContactPage: React.FC = () => {
  const hotel = useHotelInfo();
  const [form, setForm] = useState(EMPTY);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');

  const set =
    (field: keyof typeof EMPTY) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((old) => ({ ...old, [field]: event.target.value }));

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    setError('');
    try {
      await api.post('/public/contact', form);
      setSentTo(form.email);
      setForm(EMPTY);
    } catch (err) {
      setError(errorMessage(err, `Your message was not sent. Please try again or call ${hotel.phone}.`));
    } finally {
      setSending(false);
    }
  };

  const details: [React.ComponentType<{ className?: string }>, string, React.ReactNode][] = [
    [MapPin, 'Address', hotel.address],
    [Phone, 'Phone', <a href={telHref(hotel.phone)} className="-my-2.5 inline-block py-2.5 hover:underline">{hotel.phone}</a>],
    [Mail, 'Email', <a href={`mailto:${hotel.email}`} className="-my-2.5 inline-block break-all py-2.5 hover:underline">{hotel.email}</a>],
    [Clock, 'Hours', `Reception is open 24 hours. Check-in from ${hotel.checkInTime}, check-out by ${hotel.checkOutTime}.`]
  ];

  return (
    <div className="min-h-screen bg-white py-10 sm:py-14">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-8">
        <header className="mb-10 max-w-2xl">
          <h1 className="text-[2.6rem] leading-[1.06] sm:text-6xl">Contact us</h1>
          <p className="mt-3 text-base leading-relaxed text-moss">
            Ask about a room, an event or an airport pickup. For anything urgent, please call reception.
          </p>
        </header>

        <div className="grid gap-8 lg:grid-cols-12">
          <dl className="h-fit space-y-6 lg:col-span-5">
            {details.map(([Icon, label, value]) => (
              <div key={label} className="flex items-start gap-3">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-pine" />
                <div>
                  <dt className="text-sm font-semibold text-ink">{label}</dt>
                  <dd className="mt-0.5 text-sm leading-relaxed text-moss">{value}</dd>
                </div>
              </div>
            ))}
          </dl>

          <div className="rounded-[3px] border border-line bg-white p-5 sm:p-8 lg:col-span-7">
            {sentTo ? (
              <div role="status" className="py-10 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
                <h2 className="mt-3 font-display text-2xl text-ink">Message sent</h2>
                <p className="mt-2 text-sm text-moss">Reception has your message and will reply to {sentTo}.</p>
                <button type="button" onClick={() => setSentTo('')} className="mt-5 text-sm font-semibold text-pine underline underline-offset-4">
                  Send another message
                </button>
              </div>
            ) : (
              <form onSubmit={send} className="space-y-4">
                <h2 className="font-display text-2xl text-ink">Send a message</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name" required>
                    <input required maxLength={100} autoComplete="name" value={form.name} onChange={set('name')} className="site-input" />
                  </Field>
                  <Field label="Email" required>
                    <input type="email" required maxLength={150} autoComplete="email" value={form.email} onChange={set('email')} className="site-input" />
                  </Field>
                  <Field label="Phone">
                    <input type="tel" maxLength={30} autoComplete="tel" value={form.phone} onChange={set('phone')} className="site-input" />
                  </Field>
                  <Field label="About">
                    <select value={form.subject} onChange={set('subject')} className="site-input">
                      {SUBJECTS.map((subject) => (
                        <option key={subject}>{subject}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Message" required>
                  <textarea required rows={5} maxLength={2000} value={form.message} onChange={set('message')} className="site-input" />
                </Field>
                {error && (
                  <p role="alert" className="rounded-[3px] border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={sending}
                  className="btn"
                >
                  <Send className="h-4 w-4" />
                  {sending ? 'Sending…' : 'Send message'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
