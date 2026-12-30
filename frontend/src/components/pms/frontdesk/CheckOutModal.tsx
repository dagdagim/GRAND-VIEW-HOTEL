import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Modal } from '../../common/Modal';
import { ErrorState, LoadingRows } from '../../common/PageStates';
import { Button, Field, FormActions, inputClass } from '../../common/Form';
import { confirmDialog, toast } from '../../common/Feedback';
import { useAuth } from '../../../context/AuthContext';
import { errorMessage } from '../../../lib/errors';
import { guestName } from '../../../lib/labels';
import { birr, DESK_PAYMENT_METHODS } from '../../../lib/money';
import api from '../../../api/client';

interface Props {
  stayId: string | null;
  onClose: () => void;
  onDone: () => void;
}

interface ChapaSession {
  txRef: string;
  checkoutUrl: string;
  amount: number;
}

/** Shows the bill of a stay, takes the last payment and checks the guest out. */
export const CheckOutModal: React.FC<Props> = ({ stayId, onClose, onDone }) => {
  const { hasRole } = useAuth();
  const [summary, setSummary] = useState<any>(null);
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [busy, setBusy] = useState(false);
  const [chapa, setChapa] = useState<ChapaSession | null>(null);
  const [checkingChapa, setCheckingChapa] = useState(false);
  const finished = useRef(false);

  const load = async () => {
    setSummary(null);
    setError('');
    try {
      const res = await api.get(`/pms/frontdesk/stay/${stayId}/checkout-summary`);
      setSummary(res.data.data);
      setAmount(String(Math.max(0, res.data.data.balanceDue)));
    } catch (err) {
      setError(errorMessage(err, 'The bill could not be opened.'));
    }
  };

  useEffect(() => {
    if (!stayId) return;
    setChapa(null);
    setMethod('CASH');
    finished.current = false;
    load();
  }, [stayId]);

  const finish = (message: string) => {
    if (finished.current) return;
    finished.current = true;
    toast.success(message);
    onDone();
    onClose();
  };

  /** Ask Chapa whether the guest has paid. Finishes the check-out when they have. */
  const checkChapa = async (tellStaff: boolean) => {
    if (!chapa) return;
    try {
      const res = await api.post('/pms/frontdesk/confirm-chapa-checkout', { txRef: chapa.txRef });
      if (res.data.checkedOut) {
        finish(res.data.message);
      } else {
        // Paid, but something was added to the bill in the meantime
        toast.error(res.data.message);
        setChapa(null);
        load();
      }
    } catch (err) {
      if (tellStaff) toast.error(errorMessage(err, 'Chapa has not confirmed the payment yet.'));
    }
  };

  useEffect(() => {
    if (!chapa) return;
    const timer = setInterval(() => checkChapa(false), 5000);
    return () => clearInterval(timer);
  }, [chapa]);

  const close = async () => {
    if (chapa) {
      const leave = await confirmDialog({
        title: 'Stop waiting for this payment?',
        message: 'The guest stays checked in. If they have already paid, the payment is still added to the bill.',
        confirmLabel: 'Stop waiting',
        cancelLabel: 'Keep waiting'
      });
      if (!leave) return;
    }
    setChapa(null);
    onClose();
  };

  const checkOut = async (allowUnpaid = false) => {
    setBusy(true);
    try {
      const res = await api.post('/pms/frontdesk/check-out', {
        stayId,
        paymentMethod: method,
        paidAmount: Number(amount) || 0,
        allowUnpaid
      });
      if (res.data.requiresRedirect) {
        setChapa({ txRef: res.data.txRef, checkoutUrl: res.data.checkoutUrl, amount: res.data.amount });
      } else {
        finish(res.data.message);
      }
    } catch (err: any) {
      const message = errorMessage(err, 'Check-out failed.');
      if (err.response?.data?.code === 'BALANCE_DUE' && hasRole('HOTEL_MANAGER')) {
        const agreed = await confirmDialog({
          title: 'Check out with an unpaid balance?',
          message: `${message} As a manager you can allow it. The unpaid amount stays on the bill.`,
          confirmLabel: 'Check out unpaid',
          danger: true
        });
        if (agreed) await checkOut(true);
      } else {
        toast.error(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const folio = summary?.folio;
  const balance = summary?.balanceDue || 0;
  const paying = Number(amount) || 0;

  return (
    <Modal
      isOpen={!!stayId}
      onClose={close}
      title={summary ? `Check out Room ${summary.room?.roomNumber}` : 'Check out'}
      subtitle={summary ? `${guestName(summary.guest)}, bill ${folio?.folioNumber || ''}` : undefined}
      maxWidth="xl"
    >
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !summary ? (
        <LoadingRows rows={4} label="Loading the bill" />
      ) : chapa ? (
        <div className="space-y-5 text-center">
          <div>
            <p className="text-sm text-slate-600">Waiting for the guest to pay</p>
            <p className="text-3xl font-bold text-slate-900">{birr(chapa.amount)}</p>
          </div>
          <div className="mx-auto w-fit rounded-xl border border-slate-200 p-4">
            <QRCodeSVG value={chapa.checkoutUrl} size={190} level="M" />
          </div>
          <p className="mx-auto max-w-sm text-sm text-slate-600">
            The guest scans this code with their phone and pays with Telebirr, CBE Birr or a card. This window finishes the
            check-out by itself once Chapa confirms the payment.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <a
              href={chapa.checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-4 w-4" />
              Pay on this device
            </a>
            <Button
              busy={checkingChapa}
              onClick={async () => {
                setCheckingChapa(true);
                await checkChapa(true);
                setCheckingChapa(false);
              }}
            >
              Check payment now
            </Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            checkOut();
          }}
          className="space-y-4"
        >
          <div className="rounded-xl border border-slate-200">
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto px-4">
              {(folio?.items || []).map((item: any, index: number) => (
                <li key={item._id || index} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <span className="text-slate-800">
                    {item.description}
                    {item.quantity > 1 && (
                      <span className="block text-xs text-slate-500">
                        {item.quantity} x {birr(item.unitPrice)}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums text-slate-900">{birr(item.subtotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1.5 border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              {[
                ['Subtotal', folio?.subtotal],
                ['VAT', folio?.taxTotal],
                ['Service charge', folio?.serviceChargeTotal],
                ['Discount', -(folio?.discountTotal || 0)],
                ['Already paid', -(folio?.paidTotal || 0)]
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label} className="flex justify-between">
                    <dt>{label}</dt>
                    <dd className="tabular-nums">{birr(value as number)}</dd>
                  </div>
                ))}
              <div className="flex items-baseline justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
                <dt>{balance < 0 ? 'To give back to the guest' : 'Left to pay'}</dt>
                <dd className="text-lg tabular-nums">{birr(Math.abs(balance))}</dd>
              </div>
            </dl>
          </div>

          {summary.openOrdersCount > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {summary.openOrdersCount} food order{summary.openOrdersCount === 1 ? ' has' : 's have'} not been served yet. Ask
              the restaurant before you check the guest out.
            </p>
          )}

          {balance > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Paid now (ETB)" required>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={balance}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Paid with">
                <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass}>
                  {DESK_PAYMENT_METHODS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                  <option value="CHAPA">Chapa (guest pays by phone)</option>
                </select>
              </Field>
            </div>
          )}

          <FormActions
            onCancel={close}
            busy={busy}
            submitLabel={
              paying <= 0 ? 'Check out' : method === 'CHAPA' ? `Request ${birr(paying)}` : `Take ${birr(paying)} and check out`
            }
          />
        </form>
      )}
    </Modal>
  );
};
