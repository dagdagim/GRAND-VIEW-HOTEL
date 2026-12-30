import { Payment, IFolio, IPayment, Folio, PaymentProvider, PaymentGatewayStatus, Refund } from '../models/index.js';
import { FolioService } from './folioService.js';
import { randomInt } from 'node:crypto';
import { HttpError } from '../utils/http.js';
import { round2 } from '../utils/pricing.js';

export interface InitializePaymentParams {
  folioId: string;
  reservationId: string;
  guestId: string;
  amount: number;
  currency?: string;
  paymentMethod: PaymentProvider;
  notes?: string;
  processedBy?: string;
  transactionId?: string;
  metadata?: Record<string, unknown>;
}

export class PaymentService {
  /**
   * Initializes a payment record in PENDING or PROCESSING state
   */
  public static async initializePayment(params: InitializePaymentParams): Promise<IPayment> {
    const transactionId = params.transactionId || `TXN-${Date.now()}-${randomInt(1000, 10000)}`;

    const payment = new Payment({
      transactionId,
      folio: params.folioId,
      reservation: params.reservationId,
      guest: params.guestId,
      amount: params.amount,
      currency: params.currency || 'ETB',
      paymentMethod: params.paymentMethod,
      status: 'PENDING',
      notes: params.notes,
      processedBy: params.processedBy,
      metadata: params.metadata
    });

    await payment.save();

    // Link to folio
    await Folio.findByIdAndUpdate(params.folioId, {
      $addToSet: { payments: payment._id }
    });

    return payment;
  }

  /**
   * Verifies and confirms a payment. For cash/card at front desk or webhook confirmation from Chapa/Telebirr
   */
  public static async confirmPayment(
    paymentId: string,
    verificationData?: {
      providerReference?: string;
      status?: PaymentGatewayStatus;
      metadata?: any;
    }
  ): Promise<IPayment> {
    const payment = await Payment.findById(paymentId);
    if (!payment) throw new Error(`Payment ${paymentId} not found`);

    if (payment.status === 'PAID') {
      return payment; // Already confirmed
    }

    payment.status = verificationData?.status || 'PAID';
    payment.providerReference = verificationData?.providerReference || `VERIFIED-${Date.now()}`;
    payment.paidAt = new Date();
    if (verificationData?.metadata) {
      payment.metadata = verificationData.metadata;
    }

    await payment.save();

    // Recalculate Folio balances
    await FolioService.recalculateFolio(payment.folio);

    return payment;
  }

  /**
   * Record money given back to the guest, in full or in part. The filter makes sure that two people
   * refunding at the same moment can never give back more than was paid.
   */
  public static async processRefund(refund: {
    paymentId: string;
    amount: number;
    method: PaymentProvider;
    reason: string;
    reference?: string;
    processedBy?: unknown;
  }): Promise<IFolio> {
    const amount = round2(refund.amount);
    const payment = await Payment.findOneAndUpdate(
      {
        _id: refund.paymentId,
        status: 'PAID',
        $expr: { $lte: [{ $add: [{ $ifNull: ['$refundAmount', 0] }, amount] }, { $add: ['$amount', 0.001] }] }
      },
      { $inc: { refundAmount: amount }, $set: { refundedAt: new Date(), refundReason: refund.reason } },
      { new: true }
    );
    if (!payment) throw new HttpError(409, 'This payment has already been refunded, or less of it is left than you entered.');

    await Refund.create({
      payment: payment._id,
      folio: payment.folio,
      reservation: payment.reservation,
      guest: payment.guest,
      amount,
      method: refund.method,
      reason: refund.reason,
      reference: refund.reference,
      processedBy: refund.processedBy,
      refundedAt: new Date()
    });
    payment.refundAmount = round2(payment.refundAmount || 0);
    if (payment.refundAmount >= payment.amount) payment.status = 'REFUNDED';
    await payment.save();
    return FolioService.recalculateFolio(payment.folio);
  }
}
