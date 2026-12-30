import { and, eq, gte, inArray, lt, lte, or } from 'drizzle-orm';
import { CashierShift, cashierShifts, db, MethodTotal, payments, refunds, restaurantOrders } from '../db/index.js';
import { round2 } from '../utils/pricing.js';

/** Money that came in or, as a minus, went back out. */
export interface MoneyMove {
  at: Date;
  kind: 'PAYMENT' | 'RESTAURANT' | 'REFUND';
  method: string;
  amount: number;
  reference: string;
  guestName?: string;
  staffId?: string;
  staffName?: string;
}

/**
 * Every payment and refund between two moments, oldest first. Restaurant orders paid at the table
 * are included; orders charged to a room are not, because the guest pays those with the bill.
 */
export const moneyMoves = async (from: Date, to: Date, staffId?: string): Promise<MoneyMove[]> => {
  const who = {
    guest: { columns: { fullName: true } },
    processedBy: { columns: { _id: true, name: true } },
    reservation: { columns: { bookingNumber: true } }
  } as const;
  const [paid, returned, orders] = await Promise.all([
    db().query.payments.findMany({
      where: and(
        inArray(payments.status, ['PAID', 'REFUNDED']),
        gte(payments.paidAt, from),
        lt(payments.paidAt, to),
        staffId ? eq(payments.processedById, staffId) : undefined
      ),
      with: who
    }),
    db().query.refunds.findMany({
      where: and(
        gte(refunds.refundedAt, from),
        lt(refunds.refundedAt, to),
        staffId ? eq(refunds.processedById, staffId) : undefined
      ),
      with: who
    }),
    db().query.restaurantOrders.findMany({
      where: and(
        eq(restaurantOrders.status, 'PAID'),
        eq(restaurantOrders.chargedToRoom, false),
        gte(restaurantOrders.paidAt, from),
        lt(restaurantOrders.paidAt, to),
        staffId ? eq(restaurantOrders.paidToId, staffId) : undefined
      ),
      with: { paidTo: { columns: { _id: true, name: true } } }
    })
  ]);

  const staff = (user: { _id: string; name: string } | null) => ({ staffId: user?._id, staffName: user?.name });
  const moves: MoneyMove[] = [
    ...paid.map((payment) => ({
      at: payment.paidAt!,
      kind: 'PAYMENT' as const,
      method: payment.paymentMethod,
      amount: payment.amount,
      reference: `#${payment.reservation.bookingNumber}`,
      guestName: payment.guest.fullName,
      ...staff(payment.processedBy)
    })),
    ...returned.map((refund) => ({
      at: refund.refundedAt,
      kind: 'REFUND' as const,
      method: refund.method,
      amount: -refund.amount,
      reference: `#${refund.reservation.bookingNumber}`,
      guestName: refund.guest.fullName,
      ...staff(refund.processedBy)
    })),
    ...orders.map((order) => ({
      at: order.paidAt!,
      kind: 'RESTAURANT' as const,
      method: order.paymentMethod || 'CASH',
      amount: order.total,
      reference: order.orderNumber,
      ...staff(order.paidTo)
    }))
  ];
  return moves.sort((a, b) => a.at.getTime() - b.at.getTime());
};

export const totalsByMethod = (moves: MoneyMove[]): MethodTotal[] => {
  const totals = new Map<string, MethodTotal>();
  for (const { method, amount } of moves) {
    const row = totals.get(method) || { method, received: 0, refunded: 0 };
    if (amount >= 0) row.received = round2(row.received + amount);
    else row.refunded = round2(row.refunded - amount);
    totals.set(method, row);
  }
  return [...totals.values()].sort((a, b) => b.received - a.received);
};

/** A shift with its money. An open shift is counted up to now. */
export const shiftReport = async (shift: CashierShift) => {
  const moves = await moneyMoves(shift.openedAt, shift.closedAt || new Date(), shift.staffId);
  const totals = totalsByMethod(moves);
  const cash = totals.find((row) => row.method === 'CASH');
  const expectedCash = round2(shift.openingCash + (cash?.received || 0) - (cash?.refunded || 0));
  return { shift, moves, totals, expectedCash };
};

/** Cash that staff took or gave back while they had no shift open, so no drawer count covers it. */
export const cashOutsideShifts = async (moves: MoneyMove[]) => {
  const cash = moves.filter((move) => move.method === 'CASH');
  if (cash.length === 0) return [];
  const shifts = await db()
    .select()
    .from(cashierShifts)
    .where(
      and(
        lte(cashierShifts.openedAt, cash[cash.length - 1].at),
        or(eq(cashierShifts.status, 'OPEN'), gte(cashierShifts.closedAt, cash[0].at))
      )
    );
  const loose = new Map<string, { staffName: string; amount: number }>();
  for (const move of cash) {
    const covered = shifts.some(
      (shift) => shift.staffId === move.staffId && shift.openedAt <= move.at && (!shift.closedAt || shift.closedAt >= move.at)
    );
    if (covered) continue;
    const row = loose.get(move.staffId || '') || { staffName: move.staffName || 'Not known', amount: 0 };
    row.amount = round2(row.amount + move.amount);
    loose.set(move.staffId || '', row);
  }
  return [...loose.values()];
};
