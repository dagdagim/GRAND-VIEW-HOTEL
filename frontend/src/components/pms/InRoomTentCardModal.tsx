import React, { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Mail, Printer, RefreshCw } from 'lucide-react';
import api from '../../api/client';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { wifiQr } from '../../lib/wifi';
import { confirmDialog, toast } from '../common/Feedback';
import { Button, Field, inputClass } from '../common/Form';
import { Modal } from '../common/Modal';
import { ErrorState, LoadingRows } from '../common/PageStates';

// Guest phones cannot open "localhost", so codes made on a development computer point to the live website
const PUBLIC_ORIGIN = 'https://grand-view-hotel.onrender.com';
const portalOrigin = () => (/localhost|127\.0\.0\.1/.test(window.location.host) ? PUBLIC_ORIGIN : window.location.origin);

/** The QR card for a room, and the passcode of the guest who is in it. */
export const InRoomTentCardModal: React.FC<{ isOpen: boolean; onClose: () => void; roomNumber: string }> = ({
  isOpen,
  onClose,
  roomNumber
}) => {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'' | 'email' | 'passcode'>('');

  const load = useCallback(async () => {
    setError('');
    setData(null);
    try {
      const res = await api.get(`/pms/frontdesk/room/${roomNumber}/portal-access`);
      setData(res.data.data);
      setEmail(res.data.data.activeStay?.guestEmail || '');
    } catch (err) {
      setError(errorMessage(err, 'Could not load the room card.'));
    }
  }, [roomNumber]);

  useEffect(() => {
    if (isOpen && roomNumber) load();
  }, [isOpen, roomNumber, load]);

  const newPasscode = async () => {
    const yes = await confirmDialog({
      title: 'Make a new passcode?',
      message: 'The old passcode stops working. Give the new one to the guest.',
      confirmLabel: 'Make new passcode'
    });
    if (!yes) return;
    setBusy('passcode');
    try {
      const res = await api.post(`/pms/frontdesk/room/${roomNumber}/regenerate-passcode`);
      setData((old: any) => ({
        ...old,
        activeStay: {
          ...old.activeStay,
          guestAccessCode: res.data.passcode,
          guestAccessCodeExpiresAt: res.data.expiresAt,
          isExpired: res.data.isExpired
        }
      }));
      toast.success(res.data.message);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not make a new passcode.'));
    } finally {
      setBusy('');
    }
  };

  const sendEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('email');
    try {
      const res = await api.post(`/pms/frontdesk/room/${roomNumber}/send-passcode-email`, { customEmail: email.trim() });
      if (res.data.emailDelivered) toast.success(res.data.message);
      else toast.error(res.data.message);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not send the email.'));
    } finally {
      setBusy('');
    }
  };

  const stay = data?.activeStay;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Room ${roomNumber}: guest page`} subtitle="QR card for the room and the guest's passcode" maxWidth="xl">
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <LoadingRows />
      ) : (
        <div className="space-y-5">
          {stay ? (
            <section className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">Passcode for {stay.guestName}</p>
                  <p className="text-2xl font-bold tracking-[0.2em] text-slate-900">{stay.guestAccessCode || 'None'}</p>
                  <p className={`text-xs ${stay.isExpired ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                    {stay.isExpired ? 'Expired' : 'Works until'} {formatDateTime(stay.guestAccessCodeExpiresAt)}
                  </p>
                </div>
                <Button variant="secondary" small icon={RefreshCw} busy={busy === 'passcode'} disabled={!!busy} onClick={newPasscode}>
                  New passcode
                </Button>
              </div>
              <form onSubmit={sendEmail} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <Field label="Send it by email" className="flex-1">
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
                </Field>
                <Button type="submit" icon={Mail} busy={busy === 'email'} disabled={!!busy}>
                  Send
                </Button>
              </form>
            </section>
          ) : (
            <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Nobody is checked in. A guest gets a passcode at check-in.</p>
          )}

          <div className="print-area mx-auto max-w-sm rounded-2xl border border-gold-300 bg-white p-6 text-center">
            <p className="font-serif text-lg font-bold text-slate-900">Grand View Hotel & Suites</p>
            <p className="mt-1 font-serif text-3xl font-bold text-gold-dark">Room {roomNumber}</p>
            <p className="mt-3 text-sm text-slate-700">Scan with your phone to order food, ask for service and see your bill.</p>
            <div className="mt-4 flex justify-center">
              <QRCodeSVG value={`${portalOrigin()}/room/${roomNumber}`} size={190} level="M" />
            </div>
            <p className="mt-4 text-xs text-slate-600">Use the 6-digit passcode we emailed you at check-in.</p>
            {data.wifiSsid && (
              <div className="mt-5 flex items-center gap-4 border-t border-slate-200 pt-5 text-left">
                <QRCodeSVG value={wifiQr(data.wifiSsid, data.wifiPassword)} size={72} level="M" className="shrink-0" />
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-slate-900">Wi-Fi: {data.wifiSsid}</p>
                  {data.wifiPassword && <p className="break-all text-slate-600">Password: {data.wifiPassword}</p>}
                </div>
              </div>
            )}
            <p className="mt-5 text-xs text-slate-600">
              Reception: dial 0{data.hotelPhone && ` or ${data.hotelPhone}`}
            </p>
          </div>

          <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row">
            <p className="text-xs text-slate-500">The card has no passcode or guest name, so it can stay in the room.</p>
            <Button icon={Printer} onClick={() => window.print()}>
              Print card
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
