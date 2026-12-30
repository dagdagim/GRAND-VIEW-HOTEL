import React, { useEffect, useState } from 'react';
import guestClient from '../../api/guestClient';
import { errorMessage } from '../../lib/errors';
import { telHref, useHotelInfo } from '../../lib/hotel';
import { guestButton } from './styles';

/** Room number and passcode. Opens by itself when the guest follows the link in the passcode email. */
export const GuestLogin: React.FC<{
  room: string;
  code: string;
  message: string;
  onSignedIn: (token: string, room: string) => void;
}> = ({ room: initialRoom, code, message, onSignedIn }) => {
  const hotel = useHotelInfo();
  const [room, setRoom] = useState(initialRoom);
  const [passcode, setPasscode] = useState(code);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(message);

  const signIn = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await guestClient.post('/guest-portal/login', { roomNumber: room.trim(), passcode: passcode.trim() });
      onSignedIn(data.token, room.trim());
    } catch (err) {
      setError(errorMessage(err, 'We could not sign you in. Please check the room number and passcode.'));
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialRoom && code) signIn();
    // Only once, when the page opens from the email link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const field =
    'w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-center font-bold text-stone-900 placeholder:text-stone-300 focus:border-gold-dark focus:outline-none';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-stone-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <header className="mb-8 text-center">
          <p className="font-serif text-lg font-semibold text-gold-dark">Grand View Hotel & Suites</p>
          <h1 className="mt-2 font-serif text-3xl font-bold text-stone-900">Welcome to your room</h1>
          <p className="mt-3 text-sm leading-relaxed text-stone-600">
            Order food, ask for anything you need, and see your bill from your phone.
          </p>
        </header>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            signIn();
          }}
          className="space-y-5 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
        >
          {error && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </p>
          )}
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-stone-800">Room number</span>
            <input required inputMode="numeric" autoComplete="off" value={room} onChange={(e) => setRoom(e.target.value)} className={`${field} text-xl`} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-stone-800">6-digit passcode</span>
            <input
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              title="6 numbers"
              maxLength={6}
              placeholder="000000"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value.replace(/\D/g, ''))}
              className={`${field} text-2xl tracking-[0.3em]`}
            />
            <span className="mt-1.5 block text-xs text-stone-500">We emailed it to you at check-in. Reception can also give it to you.</span>
          </label>
          <button type="submit" disabled={busy} className={`${guestButton} w-full`}>
            {busy ? 'Opening…' : 'Open my room'}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-stone-600">
          Need help? Dial 0 from your room phone or call{' '}
          <a href={telHref(hotel.phone)} className="whitespace-nowrap font-semibold text-stone-900 underline underline-offset-4">
            {hotel.phone}
          </a>
        </p>
      </div>
    </main>
  );
};
