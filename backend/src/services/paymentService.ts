import { randomInt } from 'node:crypto';
import { and, eq, lte, notInArray, sql } from 'drizzle-orm';
import { db, Payment, PaymentProvider, payments, refunds, transaction } from '../db/index.js';
import { Bill, FolioService } from './folioService.js';
import { HttpError } from '../utils/http.js';
import { round2 } from '../utils/pricing.js';

interface NewPayment {
  folioId: string;
  reservationId: string;
  guestId: string;
  amount: number;
  paymentMethod: PaymentProvider;
  notes?: string;
  processedById?: string;
}

export class PaymentService {
  /** Note a payment that Chapa still has to confirm. */
  public static async startPayment(payment: NewPayment & { transactionId: string; metadata?: Record<string, unknown> }): Promise<void> {
    // References are kept in capitals, and looked up that way
    await db()
      .insert(payments)
      .values({ ...payment, transactionId: payment.transactionId.toUpperCase(), status: 'PENDING' });
  }

  /** Record money that staff received, and count it on the bill. */
  public static recordPayment(payment: NewPayment & { providerReference?: string }): Promise<{ payment: Payment; folio: Bill }> {
    return transaction(async () => {
      const [saved] = await db()
        .insert(payments)
        .values({
          providerReference: `VERIFIED-${Date.now()}`,
          ...payment,
          transactionId: `TXN-${Date.now()}-${randomInt(1000, 10000)}`,
          status: 'PAID',
          paidAt: new Date()
        })
        .returning();
      return { payment: saved, folio: await FolioService.recalculateFolio(payment.folioId) };
    });
  }

  /** Mark a payment as paid, once. Returns nothing when another request did it a moment ago. */
  public static async markPaid(
    payment: Payment,
    details: { providerReference: string; metadata: Record<string, unknown> }
  ): Promise<Payment | undefined> {
    const [paid] = await db()
      .update(payments)
      .set({ status: 'PAID', paidAt: new Date(), ...details })
      .where(and(eq(payments._id, payment._id), notInArray(payments.status, ['PAID', 'REFUNDED'])))
      .returning();
    return paid;
  }

  /**
   * Record money given back to the guest, in full or in part. The filter makes sure that two people
   * refunding at the same moment can never give back more than was paid.
   */
  public static processRefund(refund: {
    paymentId: string;
    amount: number;
    method: PaymentProvider;
    reason: string;
    reference?: string;
    processedById?: string;
  }): Promise<Bill> {
    const amount = round2(refund.amount);
    return transaction(async () => {
      const refunded = sql<number>`${payments.refundAmount} + ${amount}`;
      const [payment] = await db()
        .update(payments)
        .set({
          refundAmount: refunded,
          status: sql`case when ${refunded} >= ${payments.amount} then 'REFUNDED'::payment_status else 'PAID'::payment_status end`,
          refundedAt: new Date(),
          refundReason: refund.reason
        })
        .where(and(eq(payments._id, refund.paymentId), eq(payments.status, 'PAID'), lte(refunded, payments.amount)))
        .returning();
      if (!payment) throw new HttpError(409, 'This payment has already been refunded, or less of it is left than you entered.');

      await db()
        .insert(refunds)
        .values({
          paymentId: payment._id,
          folioId: payment.folioId,
          reservationId: payment.reservationId,
          guestId: payment.guestId,
          amount,
          method: refund.method,
          reason: refund.reason,
          reference: refund.reference,
          processedById: refund.processedById,
          refundedAt: new Date()
        });
      return FolioService.recalculateFolio(payment.folioId);
    });
  }
}
