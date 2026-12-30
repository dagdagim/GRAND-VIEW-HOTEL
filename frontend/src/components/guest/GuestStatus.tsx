import React from 'react';
import { ClipboardList } from 'lucide-react';
import { formatDateTime } from '../../lib/dates';
import { birr } from '../../lib/money';
import { EmptyState, ErrorState, LoadingRows } from '../common/PageStates';

export interface GuestActivity {
  orders: any[];
  requests: any[];
}

const tones = {
  waiting: 'bg-amber-50 text-amber-800',
  active: 'bg-blue-50 text-blue-800',
  done: 'bg-emerald-50 text-emerald-800',
  off: 'bg-stone-100 text-stone-600'
};

const ORDER_STATUS: Record<string, [string, keyof typeof tones]> = {
  NEW: ['Kitchen has your order', 'waiting'],
  PREPARING: ['Cooking', 'active'],
  READY: ['On the way', 'active'],
  SERVED: ['Delivered', 'done'],
  PAID: ['Delivered', 'done'],
  CANCELLED: ['Cancelled', 'off']
};
const REQUEST_STATUS: Record<string, [string, keyof typeof tones]> = {
  PENDING: ['Sent to the team', 'waiting'],
  IN_PROGRESS: ['On the way', 'active'],
  COMPLETED: ['Done', 'done'],
  CANCELLED: ['Cancelled', 'off']
};

/** "Ready in about 12 minutes" for an order the kitchen is still working on. */
export const readyText = (order: any, now: number): string => {
  if (order.status === 'READY') return 'Your food is on the way to your room.';
  if (!order.estimatedReadyAt) return 'The kitchen is working on your order.';
  const minutes = Math.ceil((Date.parse(order.estimatedReadyAt) - now) / 60_000);
  return minutes > 0 ? `Ready in about ${minutes} minute${minutes === 1 ? '' : 's'}.` : 'Almost ready.';
};

export const isOpenOrder = (order: any) => ['NEW', 'PREPARING', 'READY'].includes(order.status);

const Badge: React.FC<{ status: [string, keyof typeof tones] }> = ({ status: [label, tone] }) => (
  <span className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}>{label}</span>
);

/** How far an open order is: with the kitchen, cooking, on the way. The part that is happening now shimmers. */
const Steps: React.FC<{ status: string }> = ({ status }) => {
  const now = ['NEW', 'PREPARING', 'READY'].indexOf(status);
  return (
    <div aria-hidden className="mt-3 flex gap-1.5">
      {[0, 1, 2].map((step) => (
        <span key={step} className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200">
          <span className={`block h-full origin-left rounded-full bg-gold-dark transition-transform duration-700 ease-out ${step > now ? 'scale-x-0' : ''} ${step === now ? 'sheen' : ''}`} />
        </span>
      ))}
    </div>
  );
};

const card = 'rounded-2xl border border-stone-200 bg-white p-4 shadow-sm';

/** What the guest ordered and asked for, and how far it is. */
export const GuestStatus: React.FC<{ activity: GuestActivity | null; error: string; now: number; onRetry: () => void }> = ({
  activity,
  error,
  now,
  onRetry
}) => {
  if (!activity) return error ? <ErrorState message={error} onRetry={onRetry} /> : <LoadingRows label="Loading your orders" />;
  const { orders, requests } = activity;
  if (!orders.length && !requests.length) {
    return <EmptyState icon={ClipboardList} title="Nothing here yet" text="Your food orders and requests show up here, so you can follow them." />;
  }

  return (
    <div className="space-y-8">
      {orders.length > 0 && (
        <section>
          <h2 className="mb-3 font-serif text-xl font-bold text-stone-900">Food orders</h2>
          <ul className="space-y-3">
            {orders.map((order) => (
              <li key={order._id} className={card}>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs text-stone-500">{formatDateTime(order.createdAt)}</p>
                  <Badge status={ORDER_STATUS[order.status] || [order.status, 'off']} />
                </div>
                {isOpenOrder(order) && <p className="mt-2 text-sm font-semibold text-stone-900">{readyText(order, now)}</p>}
                {isOpenOrder(order) && <Steps status={order.status} />}
                <ul className="mt-2 space-y-1 text-sm text-stone-700">
                  {order.items?.map((item: any, index: number) => (
                    <li key={index}>
                      {item.quantity} × {item.name}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex justify-between border-t border-stone-100 pt-3 text-sm">
                  <span className="text-stone-500">{order.status === 'CANCELLED' ? 'Taken off your bill' : 'On your room bill'}</span>
                  <span className="font-semibold text-stone-900">{birr(order.total)}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {requests.length > 0 && (
        <section>
          <h2 className="mb-3 font-serif text-xl font-bold text-stone-900">Requests</h2>
          <ul className="space-y-3">
            {requests.map((request) => (
              <li key={request._id} className={card}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-stone-900">{request.item}</p>
                    <p className="mt-0.5 text-xs text-stone-500">{formatDateTime(request.createdAt)}</p>
                  </div>
                  <Badge status={REQUEST_STATUS[request.status] || [request.status, 'off']} />
                </div>
                {request.status === 'IN_PROGRESS' && request.assignedStaffName && (
                  <p className="mt-2 text-sm text-stone-600">{request.assignedStaffName} is taking care of it.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
