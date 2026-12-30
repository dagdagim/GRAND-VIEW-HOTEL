import { CashierShift, ICashierShift, MethodTotal, Payment, Refund, RestaurantOrder } from '../models/index.js';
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

const nameOf = (guest: any): string | undefined => (guest ? `${guest.firstName} ${guest.lastName}` : undefined);

/**
 * Every payment and refund between two moments, oldest first. Restaurant orders paid at the table
 * are included; orders charged to a room are not, because the guest pays those with the bill.
 */
export const moneyMoves = async (from: Date, to: Date, staffId?: unknown): Promise<MoneyMove[]> => {
  const when = { $gte: from, $lt: to };
  const [payments, refunds, orders] = await Promise.all([
    Payment.find({ status: { $in: ['PAID', 'REFUNDED'] }, paidAt: when, ...(staffId ? { processedBy: staffId as any } : {}) })
      .populate('guest', 'firstName lastName')
      .populate('processedBy', 'name')
      .populate('reservation', 'bookingNumber'),
    Refund.find({ refundedAt: when, ...(staffId ? { processedBy: staffId as any } : {}) })
      .populate('guest', 'firstName lastName')
      .populate('processedBy', 'name')
      .populate('reservation', 'bookingNumber'),
    RestaurantOrder.find({ status: 'PAID', chargedToRoom: false, paidAt: when, ...(staffId ? { paidTo: staffId as any } : {}) }).populate(
      'paidTo',
      'name'
    )
  ]);

  const staff = (user: any) => ({ staffId: user ? String(user._id) : undefined, staffName: user?.name });
  const moves: MoneyMove[] = [
    ...payments.map((payment) => ({
      at: payment.paidAt!,
      kind: 'PAYMENT' as const,
      method: payment.paymentMethod,
      amount: payment.amount,
      reference: `#${(payment.reservation as any)?.bookingNumber || payment.transactionId}`,
      guestName: nameOf(payment.guest),
      ...staff(payment.processedBy)
    })),
    ...refunds.map((refund) => ({
      at: refund.refundedAt,
      kind: 'REFUND' as const,
      method: refund.method,
      amount: -refund.amount,
      reference: `#${(refund.reservation as any)?.bookingNumber || ''}`,
      guestName: nameOf(refund.guest),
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
export const shiftReport = async (shift: ICashierShift) => {
  const moves = await moneyMoves(shift.openedAt, shift.closedAt || new Date(), shift.staff);
  const totals = totalsByMethod(moves);
  const cash = totals.find((row) => row.method === 'CASH');
  const expectedCash = round2(shift.openingCash + (cash?.received || 0) - (cash?.refunded || 0));
  return { shift, moves, totals, expectedCash };
};

/** Cash that staff took or gave back while they had no shift open, so no drawer count covers it. */
export const cashOutsideShifts = async (moves: MoneyMove[]) => {
  const cash = moves.filter((move) => move.method === 'CASH');
  if (cash.length === 0) return [];
  const shifts = await CashierShift.find({
    openedAt: { $lte: cash[cash.length - 1].at },
    $or: [{ status: 'OPEN' }, { closedAt: { $gte: cash[0].at } }]
  });
  const loose = new Map<string, { staffName: string; amount: number }>();
  for (const move of cash) {
    const covered = shifts.some(
      (shift) => String(shift.staff) === move.staffId && shift.openedAt <= move.at && (!shift.closedAt || shift.closedAt >= move.at)
    );
    if (covered) continue;
    const row = loose.get(move.staffId || '') || { staffName: move.staffName || 'Not known', amount: 0 };
    row.amount = round2(row.amount + move.amount);
    loose.set(move.staffId || '', row);
  }
  return [...loose.values()];
};
