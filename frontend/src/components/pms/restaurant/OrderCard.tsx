import React from 'react';
import { Clock } from 'lucide-react';
import { StatusBadge } from '../../common/StatusBadge';
import { Button } from '../../common/Form';
import { formatDateTime } from '../../../lib/dates';
import { guestName } from '../../../lib/labels';
import { birr } from '../../../lib/money';

export const ACTIVE = ['NEW', 'PREPARING', 'READY'];

/** Still needs work: cooking, serving or taking the payment. */
export const isOpenOrder = (order: any): boolean =>
  ACTIVE.includes(order.status) || (order.status === 'SERVED' && !order.chargedToRoom);

export const placeOf = (order: any): string =>
  order.room ? `Room ${order.room.roomNumber}` : order.table ? `Table ${order.table.tableNumber}` : order.orderType === 'TAKEAWAY' ? 'Takeaway' : 'Restaurant';

interface Props {
  order: any;
  now: number;
  busy: boolean;
  onStatus: (status: string) => void;
  onPay: () => void;
  onTime: () => void;
  onCharge: () => void;
  onCancel: () => void;
}

export const OrderCard: React.FC<Props> = ({ order, now, busy, onStatus, onPay, onTime, onCharge, onCancel }) => {
  const cooking = order.status === 'NEW' || order.status === 'PREPARING';
  const minutesLeft = order.estimatedReadyAt ? Math.ceil((Date.parse(order.estimatedReadyAt) - now) / 60_000) : null;

  const next =
    order.status === 'NEW'
      ? { label: 'Start cooking', run: () => onStatus('PREPARING') }
      : order.status === 'PREPARING'
        ? { label: 'Food is ready', run: () => onStatus('READY') }
        : order.status === 'READY' && (order.chargedToRoom || order.orderType !== 'TAKEAWAY')
          ? { label: order.orderType === 'ROOM_SERVICE' ? 'Delivered' : 'Served', run: () => onStatus('SERVED') }
          : isOpenOrder(order)
            ? { label: 'Take payment', run: onPay }
            : null;

  return (
    <article className="flex flex-col rounded-md border border-line bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-ink">{placeOf(order)}</h3>
          <p className="truncate text-[13px] text-moss">
            {order.guest && `${guestName(order.guest)}, `}
            {formatDateTime(order.createdAt)}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      <div className="flex-1 py-3">
        <ul className="space-y-1 text-sm text-ink">
          {order.items.map((item: any, index: number) => (
            <li key={item._id || index} className="flex gap-2">
              <span className="w-6 shrink-0 text-right font-semibold tabular-nums">{item.quantity}</span>
              <span>
                {item.name}
                {item.specialInstructions && <span className="block text-[13px] text-rose-700">{item.specialInstructions}</span>}
              </span>
            </li>
          ))}
        </ul>
        {order.notes && <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-950">{order.notes}</p>}
        <p className="mt-3 flex items-center justify-between text-[13px] text-moss">
          <span>
            {birr(order.total)}
            {order.chargedToRoom && ', on the room bill'}
          </span>
          <span>{order.orderNumber}</span>
        </p>
        {cooking && minutesLeft !== null && (
          <button
            type="button"
            onClick={onTime}
            className={`mt-2 inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold ${
              minutesLeft < 0 ? 'bg-rose-50 text-rose-700' : 'bg-mist text-ink-soft'
            } hover:brightness-95`}
          >
            <Clock className="h-3.5 w-3.5" />
            {minutesLeft < 0 ? `${-minutesLeft} min late` : `Ready in ${minutesLeft} min`}
            <span className="font-normal underline">Change</span>
          </button>
        )}
      </div>

      {next && (
        <div className="space-y-2 border-t border-line pt-3">
          <Button className="w-full" busy={busy} onClick={next.run}>
            {next.label}
          </Button>
          <div className="flex gap-2">
            {!order.chargedToRoom && (
              <Button small variant="secondary" className="flex-1" disabled={busy} onClick={onCharge}>
                Put on room bill
              </Button>
            )}
            {order.status !== 'SERVED' && (
              <Button small variant="danger" className="flex-1" disabled={busy} onClick={onCancel}>
                Cancel order
              </Button>
            )}
          </div>
        </div>
      )}
    </article>
  );
};
