import React, { useCallback, useEffect, useState } from 'react';
import { ChefHat, Plus } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Button, Field, FilterTabs, FormActions, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingCards } from '../../components/common/PageStates';
import { confirmDialog, toast } from '../../components/common/Feedback';
import { NewOrder } from '../../components/pms/restaurant/NewOrder';
import { ACTIVE, isOpenOrder, OrderCard, placeOf } from '../../components/pms/restaurant/OrderCard';
import { errorMessage } from '../../lib/errors';
import { birr, DESK_PAYMENT_METHODS } from '../../lib/money';
import { Flow } from '../../lib/motion';
import api from '../../api/client';

const REFRESH_MS = 15_000;
type Action = { kind: 'pay' | 'charge' | 'time'; order: any } | null;

export const PmsRestaurantPage: React.FC = () => {
  const [view, setView] = useState('OPEN');
  const [orders, setOrders] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [busyId, setBusyId] = useState('');

  const [action, setAction] = useState<Action>(null);
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [rooms, setRooms] = useState<{ roomNumber: string; guestName: string }[]>([]);
  const [roomNumber, setRoomNumber] = useState('');
  const [itemMinutes, setItemMinutes] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      setOrders((await api.get('/pms/restaurant/orders')).data.orders);
      setNow(Date.now());
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'The orders could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (id: string, request: () => Promise<any>, failure: string) => {
    setBusyId(id);
    try {
      toast.success((await request()).data.message);
      setAction(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, failure));
    } finally {
      setBusyId('');
    }
  };

  const setStatus = (order: any, body: object) =>
    run(order._id, () => api.patch(`/pms/restaurant/orders/${order._id}/status`, body), 'The order could not be updated.');

  const cancel = async (order: any) => {
    const agreed = await confirmDialog({
      title: `Cancel the order for ${placeOf(order)}?`,
      message: order.chargedToRoom
        ? `${birr(order.total)} is taken off the room bill.`
        : 'The kitchen stops preparing it. This cannot be undone.',
      confirmLabel: 'Cancel order',
      cancelLabel: 'Keep order',
      danger: true
    });
    if (agreed) await setStatus(order, { status: 'CANCELLED' });
  };

  const openCharge = async (order: any) => {
    try {
      setRooms((await api.get('/pms/restaurant/in-house-rooms')).data.rooms);
      setRoomNumber('');
      setAction({ kind: 'charge', order });
    } catch (err) {
      toast.error(errorMessage(err, 'The rooms could not be loaded.'));
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const { kind, order } = action!;
    if (kind === 'pay') return setStatus(order, { status: 'PAID', paymentMethod });
    if (kind === 'charge') {
      return run(order._id, () => api.post(`/pms/restaurant/orders/${order._id}/charge-room`, { roomNumber }), 'The order could not be charged.');
    }
    const minutes = itemMinutes.map((value) => Number(value) || 15);
    return run(
      order._id,
      () =>
        api.patch(`/pms/restaurant/orders/${order._id}/timer`, {
          minutes: Math.max(...minutes),
          itemTimers: minutes.map((value, index) => ({ index, minutes: value }))
        }),
      'The time could not be changed.'
    );
  };

  const all = orders || [];
  const open = all.filter(isOpenOrder).reverse(); // oldest first, so nothing waits too long
  const finished = all.filter((order) => !isOpenOrder(order));

  // A room that ordered more than once is usually served in one go
  const activeByRoom = new Map<string, any[]>();
  for (const order of open) {
    if (order.room && ACTIVE.includes(order.status)) {
      const list = activeByRoom.get(order.room.roomNumber) || [];
      activeByRoom.set(order.room.roomNumber, [...list, order]);
    }
  }
  const sharedRooms = [...activeByRoom].filter(([, list]) => list.length > 1);

  const card = (order: any) => (
    <OrderCard
      key={order._id}
      order={order}
      now={now}
      busy={busyId === order._id}
      onStatus={(status) => setStatus(order, { status })}
      onPay={() => {
        setPaymentMethod('CASH');
        setAction({ kind: 'pay', order });
      }}
      onTime={() => {
        setItemMinutes(order.items.map((item: any) => String(item.preparationTimeMinutes || 20)));
        setAction({ kind: 'time', order });
      }}
      onCharge={() => openCharge(order)}
      onCancel={() => cancel(order)}
    />
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Restaurant" text="Orders from tables, rooms and takeaway">
        {view !== 'NEW_ORDER' && (
          <Button icon={Plus} onClick={() => setView('NEW_ORDER')}>
            New order
          </Button>
        )}
      </PageHeader>

      <FilterTabs
        label="View"
        value={view}
        onChange={setView}
        options={[
          { value: 'OPEN', label: 'Open orders', count: orders ? open.length : undefined },
          { value: 'FINISHED', label: 'Finished' },
          { value: 'NEW_ORDER', label: 'Take an order' }
        ]}
      />

      {view === 'NEW_ORDER' ? (
        <NewOrder
          onPlaced={() => {
            setView('OPEN');
            load();
          }}
        />
      ) : !orders ? (
        error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <LoadingCards label="Loading orders" />
        )
      ) : (
        <>
          {error && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
              {error} You are looking at older information.
            </p>
          )}
          {view === 'OPEN' &&
            sharedRooms.map(([room, list]) => (
              <div key={room} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                <p className="text-sm text-slate-700">
                  <span className="font-semibold text-slate-900">Room {room}</span> has {list.length} orders in the kitchen
                </p>
                <div className="flex gap-2">
                  {(['READY', 'SERVED'] as const).map((status) => (
                    <Button
                      key={status}
                      small
                      variant="secondary"
                      busy={busyId === `${room}-${status}`}
                      onClick={() =>
                        run(
                          `${room}-${status}`,
                          () => api.patch(`/pms/restaurant/rooms/${room}/orders`, { status }),
                          'The orders could not be updated.'
                        )
                      }
                    >
                      {status === 'READY' ? 'All ready' : 'All delivered'}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          {(view === 'OPEN' ? open : finished).length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white">
              <EmptyState
                icon={ChefHat}
                title={view === 'OPEN' ? 'No open orders' : 'No finished orders yet'}
                text={view === 'OPEN' ? 'Orders that guests make from their rooms appear here by themselves.' : undefined}
              />
            </div>
          ) : (
            <Flow className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{(view === 'OPEN' ? open : finished).map(card)}</Flow>
          )}
        </>
      )}

      <Modal
        isOpen={!!action}
        onClose={() => setAction(null)}
        title={action?.kind === 'pay' ? 'Take payment' : action?.kind === 'charge' ? 'Put on a room bill' : 'Cooking time'}
        subtitle={action ? `${placeOf(action.order)}, ${birr(action.order.total)}` : undefined}
      >
        {action && (
          <form onSubmit={submit} className="space-y-4">
            {action.kind === 'pay' && (
              <Field label={`How was ${birr(action.order.total)} paid?`}>
                <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} className={inputClass}>
                  {DESK_PAYMENT_METHODS.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {action.kind === 'charge' && (
              <Field label="Guest's room" required hint={rooms.length === 0 ? 'No guest is checked in right now.' : undefined}>
                <select required value={roomNumber} onChange={(event) => setRoomNumber(event.target.value)} className={inputClass}>
                  <option value="">Choose a room</option>
                  {rooms.map((room) => (
                    <option key={room.roomNumber} value={room.roomNumber}>
                      Room {room.roomNumber}, {room.guestName}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {action.kind === 'time' && (
              <>
                <p className="text-sm text-slate-600">Minutes from now for each dish. The guest sees the longest one.</p>
                {action.order.items.map((item: any, index: number) => (
                  <Field key={item._id || index} label={`${item.quantity} x ${item.name}`}>
                    <input
                      type="number"
                      min={1}
                      max={240}
                      required
                      value={itemMinutes[index] || ''}
                      onChange={(event) => setItemMinutes(itemMinutes.map((value, i) => (i === index ? event.target.value : value)))}
                      className={inputClass}
                    />
                  </Field>
                ))}
              </>
            )}
            <FormActions
              onCancel={() => setAction(null)}
              busy={busyId === action.order._id}
              submitLabel={action.kind === 'pay' ? 'Payment received' : action.kind === 'charge' ? 'Put on room bill' : 'Save time'}
            />
          </form>
        )}
      </Modal>
    </div>
  );
};
