import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { BellOff, CheckCircle2, ClipboardList, Copy, LogOut, Moon, Phone, Receipt, Sparkles, Timer, Utensils, Wifi } from 'lucide-react';
import guestClient from '../../api/guestClient';
import { toast } from '../../components/common/Feedback';
import { Modal } from '../../components/common/Modal';
import { ErrorState, LoadingRows } from '../../components/common/PageStates';
import { GoodNight } from '../../components/guest/GoodNight';
import { GuestBill } from '../../components/guest/GuestBill';
import { GuestLogin } from '../../components/guest/GuestLogin';
import { GuestMenu, fetchMenu } from '../../components/guest/GuestMenu';
import { GuestServices } from '../../components/guest/GuestServices';
import { GuestActivity, GuestStatus, isOpenOrder, readyText } from '../../components/guest/GuestStatus';
import { guestButton, guestButtonLight } from '../../components/guest/styles';
import { formatDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { telHref } from '../../lib/hotel';
import { Glide } from '../../lib/motion';
import { wifiQr } from '../../lib/wifi';

const TOKEN_KEY = 'guest_portal_token';
const REFRESH_MS = 10_000;

const TABS = [
  { id: 'menu', label: 'Food', icon: Utensils },
  { id: 'services', label: 'Services', icon: Sparkles },
  { id: 'status', label: 'Status', icon: ClipboardList },
  { id: 'bill', label: 'Bill', icon: Receipt }
] as const;
type Tab = (typeof TABS)[number]['id'];

/** The page a guest opens on their phone from the QR code in the room. */
export const GuestRoomPortalPage: React.FC = () => {
  const { roomNumber } = useParams<{ roomNumber?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const code = (searchParams.get('code') || searchParams.get('passcode') || '').trim();

  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [endMessage, setEndMessage] = useState('');
  const [checkedOut, setCheckedOut] = useState(false);
  const [details, setDetails] = useState<any>(null);
  const [error, setError] = useState('');
  const [activity, setActivity] = useState<GuestActivity | null>(null);
  const [activityError, setActivityError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [tab, setTab] = useState<Tab>('menu');
  const [showWifi, setShowWifi] = useState(false);
  const [showNight, setShowNight] = useState(false);
  const [saving, setSaving] = useState(false);
  const tabBar = useRef<HTMLElement>(null);

  const signOut = () => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setDetails(null);
    setActivity(null);
    setTab('menu');
  };

  // The API says the session is over: either the guest checked out or needs a new passcode
  useEffect(() => {
    const onEnd = (event: Event) => {
      const { message, checkedOut: left } = (event as CustomEvent).detail;
      setEndMessage(left ? '' : message || 'Please enter your passcode again.');
      setCheckedOut(left);
      setShowWifi(false);
      setShowNight(false);
      signOut();
    };
    window.addEventListener('guest_session_ended', onEnd);
    return () => window.removeEventListener('guest_session_ended', onEnd);
  }, []);

  const loadStay = useCallback(async () => {
    setError('');
    try {
      const { data } = await guestClient.get('/guest-portal/stay');
      setDetails(data.data);
    } catch (err) {
      setError(errorMessage(err, 'We could not open your room.'));
    }
  }, []);

  const loadActivity = useCallback(async () => {
    try {
      const { data } = await guestClient.get('/guest-portal/activity');
      setActivity(data.data);
      setActivityError('');
    } catch (err) {
      setActivityError(errorMessage(err, 'We could not load your orders.'));
    }
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (!token) return;
    loadStay();
    loadActivity();
    fetchMenu().catch(() => {}); // the menu shows the error itself
    const timer = window.setInterval(() => !document.hidden && loadActivity(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [token, loadStay, loadActivity]);

  const openTab = (next: Tab) => {
    setTab(next);
    tabBar.current?.scrollIntoView({ block: 'start' });
  };
  const showStatus = () => {
    loadActivity();
    openTab('status');
  };

  if (checkedOut) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-stone-50 px-6 py-10 text-center">
        <CheckCircle2 className="h-12 w-12 text-emerald-600" />
        <h1 className="mt-4 font-serif text-3xl font-bold text-stone-900">Thank you for staying with us</h1>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-stone-600">
          You have checked out, so this page is closed. We hope to welcome you again soon.
        </p>
        <Link to="/booking" className={`${guestButton} mt-8`}>
          Book your next stay
        </Link>
        <button type="button" onClick={() => setCheckedOut(false)} className="mt-5 text-sm font-semibold text-stone-600 underline underline-offset-4">
          Open another room
        </button>
      </main>
    );
  }

  if (!token) {
    return (
      <GuestLogin
        room={roomNumber || searchParams.get('room') || ''}
        code={code}
        message={endMessage}
        onSignedIn={(newToken, room) => {
          localStorage.setItem(TOKEN_KEY, newToken);
          setEndMessage('');
          setToken(newToken);
          // Take the passcode out of the address bar
          navigate(`/room/${encodeURIComponent(room)}`, { replace: true });
        }}
      />
    );
  }

  if (!details) {
    return (
      <main className="mx-auto min-h-screen max-w-3xl px-4 py-10">
        {error ? <ErrorState message={error} onRetry={loadStay} /> : <LoadingRows label="Opening your room" />}
      </main>
    );
  }

  const { room, guest, stay, hotelInfo } = details;
  const updateStay = (changes: object) => setDetails((old: any) => old && { ...old, stay: { ...old.stay, ...changes } });

  const toggleQuiet = async () => {
    setSaving(true);
    try {
      const { data } = await guestClient.post('/guest-portal/dnd');
      updateStay({ doNotDisturb: data.doNotDisturb });
      toast.success(data.doNotDisturb ? 'Do not disturb is on.' : 'Do not disturb is off.');
    } catch (err) {
      toast.error(errorMessage(err, 'We could not change this. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const startDay = async () => {
    setSaving(true);
    try {
      await guestClient.post('/guest-portal/day-reopen');
      updateStay({ dayFinished: false });
      toast.success('Good morning!');
    } catch (err) {
      toast.error(errorMessage(err, 'We could not change this. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(hotelInfo.wifiPassword);
      toast.success('Password copied.');
    } catch {
      toast.error('Please copy the password by hand.');
    }
  };

  const openOrder = activity?.orders.find(isOpenOrder);
  const openCount =
    (activity?.orders.filter(isOpenOrder).length || 0) +
    (activity?.requests.filter((request) => ['PENDING', 'IN_PROGRESS'].includes(request.status)).length || 0);

  const tile = 'flex min-h-[76px] flex-col items-start justify-between gap-2 rounded-2xl border p-3 text-left text-sm font-semibold transition duration-200 active:scale-[0.97] disabled:opacity-60';
  const plainTile = `${tile} border-stone-200 bg-white text-stone-800 hover:border-gold-dark`;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4">
          <div className="min-w-0">
            <h1 className="font-serif text-2xl font-bold">Room {room.roomNumber}</h1>
            <p className="truncate text-sm text-stone-600">
              {guest.name}, until {formatDay(stay.scheduledCheckOut)}
            </p>
          </div>
          <button type="button" onClick={signOut} className={`${guestButtonLight} shrink-0 whitespace-nowrap`}>
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            aria-pressed={stay.doNotDisturb}
            disabled={saving}
            onClick={toggleQuiet}
            className={stay.doNotDisturb ? `${tile} border-rose-700 bg-rose-700 text-white` : plainTile}
          >
            <BellOff className="h-5 w-5" />
            {stay.doNotDisturb ? 'Do not disturb: on' : 'Do not disturb'}
          </button>
          {hotelInfo.wifiSsid && (
            <button type="button" onClick={() => setShowWifi(true)} className={plainTile}>
              <Wifi className="h-5 w-5 text-gold-dark" />
              Wi-Fi
            </button>
          )}
          <button type="button" onClick={() => setShowNight(true)} className={plainTile}>
            <Moon className="h-5 w-5 text-gold-dark" />
            {stay.dayFinished ? 'Change night plan' : 'Good night'}
          </button>
          <a href={telHref(hotelInfo.frontDeskPhone)} className={plainTile}>
            <Phone className="h-5 w-5 text-gold-dark" />
            Call reception
          </a>
        </div>

        {stay.dayFinished && (
          <div className="flex animate-pop-in flex-col gap-3 rounded-2xl bg-navy-900 p-4 text-white sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed">
              <span className="font-semibold">Sleep well.</span>{' '}
              {stay.wakeUpCallTime ? `We will call you at ${stay.wakeUpCallTime}.` : 'No wake-up call is set.'}
              {stay.breakfastPreference && ` ${stay.breakfastPreference}.`}
            </p>
            <button type="button" disabled={saving} onClick={startDay} className={`${guestButtonLight} shrink-0`}>
              Good morning, start my day
            </button>
          </div>
        )}

        {openOrder && tab !== 'status' && (
          <button type="button" onClick={showStatus} className="flex w-full items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-left">
            <Timer className="h-5 w-5 shrink-0 text-amber-800" />
            <span className="flex-1 text-sm font-semibold text-amber-950">{readyText(openOrder, now)}</span>
            <span className="text-sm font-semibold text-amber-900 underline underline-offset-4">Follow</span>
          </button>
        )}

        <nav ref={tabBar} aria-label="Room pages" className="sticky top-0 z-30 -mx-4 scroll-mt-0 border-b border-stone-200 bg-stone-50 px-4">
          <div className="relative grid grid-cols-4">
            <Glide on={tab} className="border-b-2 border-stone-900" />
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                data-on={tab === id}
                onClick={() => (id === 'status' ? showStatus() : openTab(id))}
                className={`flex flex-col items-center gap-1 py-3.5 text-xs font-semibold transition-colors duration-200 sm:flex-row sm:justify-center sm:gap-2 sm:text-sm ${
                  tab === id ? 'text-stone-900' : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>
                  {label}
                  {id === 'status' && openCount > 0 && ` (${openCount})`}
                </span>
              </button>
            ))}
          </div>
        </nav>

        {/* The menu stays mounted so the basket is kept while looking at other pages */}
        <div hidden={tab !== 'menu'}>
          <GuestMenu onOrdered={showStatus} />
        </div>
        {tab !== 'menu' && (
          <div key={tab} className="page-in">
            {tab === 'services' && <GuestServices onSent={showStatus} />}
            {tab === 'status' && <GuestStatus activity={activity} error={activityError} now={now} onRetry={loadActivity} />}
            {tab === 'bill' && <GuestBill />}
          </div>
        )}
      </main>

      <Modal isOpen={showWifi} onClose={() => setShowWifi(false)} title="Wi-Fi" maxWidth="sm">
        <div className="flex flex-col items-center text-center">
          <QRCodeSVG value={wifiQr(hotelInfo.wifiSsid, hotelInfo.wifiPassword)} size={180} level="M" />
          <p className="mt-3 text-sm text-stone-600">Scan with another phone or laptop, or type the password.</p>
          <dl className="mt-4 w-full space-y-2 rounded-xl bg-stone-50 p-4 text-left text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-stone-600">Network</dt>
              <dd className="break-all text-right font-semibold">{hotelInfo.wifiSsid}</dd>
            </div>
            {hotelInfo.wifiPassword && (
              <div className="flex justify-between gap-4">
                <dt className="text-stone-600">Password</dt>
                <dd className="break-all text-right font-semibold">{hotelInfo.wifiPassword}</dd>
              </div>
            )}
          </dl>
          {hotelInfo.wifiPassword && (
            <button type="button" onClick={copyPassword} className={`${guestButton} mt-4 w-full`}>
              <Copy className="h-4 w-4" />
              Copy password
            </button>
          )}
        </div>
      </Modal>

      {showNight && (
        <GoodNight
          stay={stay}
          onClose={() => setShowNight(false)}
          onSaved={(changes) => {
            updateStay(changes);
            setShowNight(false);
            loadActivity();
          }}
        />
      )}
    </div>
  );
};
