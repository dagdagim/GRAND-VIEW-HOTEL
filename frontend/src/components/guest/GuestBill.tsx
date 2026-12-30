import React, { useCallback, useEffect, useState } from 'react';
import guestClient from '../../api/guestClient';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { birr } from '../../lib/money';
import { ErrorState, LoadingRows } from '../common/PageStates';

/** The room bill so far. */
export const GuestBill: React.FC = () => {
  const [bill, setBill] = useState<any>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = await guestClient.get('/guest-portal/folio');
      setBill(data.data);
    } catch (err) {
      setError(errorMessage(err, 'We could not load your bill.'));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!bill) return <LoadingRows label="Loading your bill" />;

  const total = (label: string, value: number, sign = '') => (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="whitespace-nowrap">
        {sign}
        {birr(value)}
      </dd>
    </div>
  );

  return (
    <section aria-label="Your bill" className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <p className="text-sm text-stone-600">{bill.balance > 0 ? 'Left to pay' : bill.balance < 0 ? 'The hotel owes you' : 'All paid'}</p>
      <p className="font-serif text-3xl font-bold text-stone-900">{birr(Math.abs(bill.balance))}</p>
      <p className="mt-1 text-xs text-stone-500">Pay at reception, any time before you leave.</p>

      <ul className="mt-5 divide-y divide-stone-100 border-y border-stone-100">
        {bill.items.map((item: any, index: number) => (
          <li key={item._id || index} className="flex justify-between gap-4 py-3 text-sm">
            <div className="min-w-0">
              <p className="break-words font-medium text-stone-900">{item.description}</p>
              <p className="text-xs text-stone-500">
                {formatDateTime(item.date)}
                {item.quantity > 1 && `, ${item.quantity} × ${birr(item.unitPrice)}`}
              </p>
            </div>
            <span className="whitespace-nowrap font-medium text-stone-900">{birr(item.subtotal ?? item.total)}</span>
          </li>
        ))}
        {bill.items.length === 0 && <li className="py-6 text-center text-sm text-stone-500">Nothing on your bill yet.</li>}
      </ul>

      <dl className="mt-4 space-y-1.5 text-sm text-stone-600">
        {total('Subtotal', bill.subtotal)}
        {total('VAT', bill.taxTotal)}
        {total('Service charge', bill.serviceChargeTotal)}
        {bill.discountTotal > 0 && total('Discount', bill.discountTotal, '− ')}
        <div className="font-semibold text-stone-900">{total('Total', bill.grandTotal)}</div>
        {total('Paid so far', bill.paidTotal, '− ')}
      </dl>
    </section>
  );
};
