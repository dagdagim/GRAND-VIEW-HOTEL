import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  db,
  Folio,
  FolioItem,
  folioItems,
  folios,
  Payment,
  payments,
  Pricing,
  Reservation,
  reservations,
  rooms,
  stays,
  transaction
} from '../db/index.js';
import { getRates, priceOf, round2 } from '../utils/pricing.js';
import { newCode } from '../utils/codes.js';
import { HttpError } from '../utils/http.js';

/** A folio with its lines and payments. */
export type Bill = Folio & { items: FolioItem[]; payments: Payment[] };

/** Load the lines and payments of a folio, oldest first. */
export const billParts = {
  items: { orderBy: asc(folioItems.line) },
  payments: { orderBy: asc(payments.createdAt) }
} as const;

export const findBill = (folioId: string): Promise<Bill | undefined> =>
  db().query.folios.findFirst({ where: eq(folios._id, folioId), with: billParts });

export const findBillOf = (reservationId: string): Promise<Bill | undefined> =>
  db().query.folios.findFirst({ where: eq(folios.reservationId, reservationId), with: billParts });

const nightsLabel = (nights: number): string => `Room stay - ${nights} night${nights === 1 ? '' : 's'}`;

export class FolioService {
  /** Work out the totals, the balance and the status of a bill again from its lines and payments. */
  public static recalculateFolio(folioId: string): Promise<Bill> {
    return transaction(async () => {
      // Locked, so that two charges or payments at the same moment are both counted
      const [folio] = await db().select().from(folios).where(eq(folios._id, folioId)).for('update');
      if (!folio) throw new HttpError(404, 'Bill not found.');
      const booking = (await db().query.reservations.findFirst({ where: eq(reservations._id, folio.reservationId) }))!;
      const items = await db().select().from(folioItems).where(eq(folioItems.folioId, folioId));
      const received = await db()
        .select()
        .from(payments)
        .where(and(eq(payments.folioId, folioId), inArray(payments.status, ['PAID', 'REFUNDED'])));

      const sum = (key: 'subtotal' | 'tax' | 'serviceCharge') => round2(items.reduce((total, item) => total + item[key], 0));
      const subtotal = sum('subtotal');
      const taxTotal = sum('tax');
      const serviceChargeTotal = sum('serviceCharge');
      const grandTotal = round2(Math.max(0, subtotal + taxTotal + serviceChargeTotal - folio.discountTotal));

      // What the guest really paid: payments less what was given back
      const refunded = received.reduce((total, payment) => total + payment.refundAmount, 0);
      let paidTotal = round2(received.reduce((total, payment) => total + payment.amount, 0) - refunded);

      // Older walk-in deposits were written on the folio without a payment record, so the first
      // recalculation used to erase them. Give such a deposit its record instead.
      const unrecorded = round2(folio.paidTotal - paidTotal);
      if (!folio.recalculatedAt && refunded === 0 && unrecorded > 0) {
        await db()
          .insert(payments)
          .values({
            transactionId: newCode('DEP'),
            folioId,
            reservationId: folio.reservationId,
            guestId: folio.guestId,
            amount: unrecorded,
            paymentMethod: booking.paymentMethod === 'PAY_AT_HOTEL' ? 'CASH' : booking.paymentMethod,
            status: 'PAID',
            paidAt: folio.createdAt,
            notes: 'Deposit taken when the booking was made'
          });
        paidTotal = round2(paidTotal + unrecorded);
      }
      const balance = round2(grandTotal - paidTotal);

      let { status, closedAt } = folio;
      const hasEnded = booking.status === 'CANCELLED' || booking.status === 'NO_SHOW';
      if (hasEnded) {
        // The bill of a cancelled booking stays open only while a fee or a refund is due
        if (status !== 'CLOSED' && balance === 0) {
          status = 'CLOSED';
          closedAt = new Date();
        } else if (status === 'SETTLED' || (status === 'CLOSED' && balance < 0)) {
          status = 'OPEN';
        }
      } else if (status === 'CLOSED') {
        // Closed by hand earlier: leave it
      } else if (balance <= 0 && paidTotal > 0) {
        status = 'SETTLED';
      } else if (status === 'SETTLED' && balance > 0) {
        status = 'OPEN';
      }

      await db()
        .update(folios)
        .set({ subtotal, taxTotal, serviceChargeTotal, grandTotal, paidTotal, balance, status, closedAt, recalculatedAt: new Date() })
        .where(eq(folios._id, folioId));

      const paymentStatus =
        refunded > 0 && paidTotal <= 0
          ? 'REFUNDED'
          : balance <= 0 && !(hasEnded && paidTotal === 0)
            ? 'PAID'
            : paidTotal > 0
              ? 'PARTIAL'
              : 'PENDING';
      await this.setPricing(
        folio.reservationId,
        {
          subtotal,
          tax: taxTotal,
          serviceCharge: serviceChargeTotal,
          discount: folio.discountTotal,
          total: grandTotal,
          paidAmount: paidTotal,
          balance
        },
        { paymentStatus }
      );

      return (await findBill(folioId))!;
    });
  }

  /** Change part of a booking's price summary, and other fields of the booking with it. */
  public static async setPricing(reservationId: string, pricing: Partial<Pricing>, other: Partial<Reservation> = {}): Promise<void> {
    await db()
      .update(reservations)
      .set({ ...other, pricing: sql`${reservations.pricing} || ${JSON.stringify(pricing)}::jsonb` })
      .where(eq(reservations._id, reservationId));
  }

  /** Post a charge to a folio (e.g. from Restaurant POS, Minibar, Laundry, etc.) */
  public static async addCharge(
    folioId: string,
    item: {
      category: FolioItem['category'];
      description: string;
      quantity: number;
      unitPrice: number;
      referenceId?: string;
      postedById?: string;
    }
  ): Promise<Bill> {
    const price = priceOf(item.quantity * item.unitPrice, await getRates());
    return transaction(async () => {
      await db().insert(folioItems).values({ folioId, date: new Date(), ...item, ...price });
      return this.recalculateFolio(folioId);
    });
  }

  /** Charge an order to the guest staying in a room. */
  public static async chargeRoomByRoomNumber(
    roomNumber: string,
    charge: {
      category: FolioItem['category'];
      description: string;
      amount: number;
      referenceId?: string;
      postedById?: string;
    }
  ) {
    const room = await db().query.rooms.findFirst({ where: and(eq(rooms.roomNumber, roomNumber.trim()), eq(rooms.isActive, true)) });
    const stay =
      room &&
      (await db().query.stays.findFirst({
        where: and(eq(stays.roomId, room._id), eq(stays.status, 'IN_HOUSE')),
        with: { guest: true, folio: true }
      }));
    if (!stay?.folio) throw new HttpError(400, `There is no checked-in guest in Room ${roomNumber}.`);

    const { amount, ...rest } = charge;
    const folio = await this.addCharge(stay.folio._id, { ...rest, quantity: 1, unitPrice: amount });
    return { folio, stay };
  }

  /** The folio of a reservation, created with its room charge when it does not exist yet. */
  public static ensureFolio(reservation: Reservation, roomId: string | null = reservation.assignedRoomId): Promise<Bill> {
    return transaction(async () => {
      const existing = await findBillOf(reservation._id);
      if (existing) return existing;

      const { pricing, nights } = reservation;
      const [folio] = await db()
        .insert(folios)
        .values({
          folioNumber: `FOL-${reservation.bookingNumber.replace('GVH-', '')}`,
          reservationId: reservation._id,
          guestId: reservation.guestId,
          roomId,
          subtotal: pricing.subtotal,
          taxTotal: pricing.tax,
          serviceChargeTotal: pricing.serviceCharge,
          discountTotal: pricing.discount,
          grandTotal: pricing.total,
          paidTotal: pricing.paidAmount,
          balance: pricing.balance,
          status: 'OPEN'
        })
        .returning();
      await db()
        .insert(folioItems)
        .values({
          folioId: folio._id,
          date: new Date(),
          category: 'ROOM_CHARGE',
          description: nightsLabel(nights),
          quantity: nights,
          unitPrice: pricing.roomRatePerNight,
          subtotal: pricing.subtotal,
          tax: pricing.tax,
          serviceCharge: pricing.serviceCharge,
          total: round2(pricing.subtotal + pricing.tax + pricing.serviceCharge)
        });
      return (await findBill(folio._id))!;
    });
  }

  /** Replace the room charge of a bill by a new one, in the same place on the bill. */
  public static async setRoomCharge(
    folioId: string,
    nights: number,
    rate: number,
    price: { subtotal: number; tax: number; serviceCharge: number; total: number }
  ): Promise<void> {
    const [first, ...extra] = await db()
      .select()
      .from(folioItems)
      .where(and(eq(folioItems.folioId, folioId), eq(folioItems.category, 'ROOM_CHARGE')))
      .orderBy(asc(folioItems.line));
    const charge = { description: nightsLabel(nights), quantity: nights, unitPrice: rate, ...price };
    if (first) await db().update(folioItems).set(charge).where(eq(folioItems._id, first._id));
    else await db().insert(folioItems).values({ folioId, date: new Date(), category: 'ROOM_CHARGE', ...charge });
    if (extra.length > 0) await db().delete(folioItems).where(inArray(folioItems._id, extra.map((item) => item._id)));
  }
}
