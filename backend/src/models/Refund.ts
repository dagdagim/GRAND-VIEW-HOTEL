import mongoose, { Schema, Document, Types } from 'mongoose';
import type { PaymentProvider } from './Payment.js';

/** Money given back to a guest. A payment can be refunded in parts, each part with its own record. */
export interface IRefund extends Document {
  payment: Types.ObjectId;
  folio: Types.ObjectId;
  reservation: Types.ObjectId;
  guest: Types.ObjectId;
  amount: number;
  /** How the money went back, which can differ from how it was paid. */
  method: PaymentProvider;
  reason: string;
  reference?: string;
  processedBy?: Types.ObjectId;
  refundedAt: Date;
}

const RefundSchema = new Schema<IRefund>(
  {
    payment: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, index: true },
    folio: { type: Schema.Types.ObjectId, ref: 'Folio', required: true, index: true },
    reservation: { type: Schema.Types.ObjectId, ref: 'Reservation', required: true },
    guest: { type: Schema.Types.ObjectId, ref: 'Guest', required: true },
    amount: { type: Number, required: true, min: 0 },
    method: {
      type: String,
      enum: ['CASH', 'CREDIT_CARD', 'CHAPA', 'TELEBIRR', 'BANK_TRANSFER', 'STRIPE'],
      required: true
    },
    reason: { type: String, required: true },
    reference: { type: String },
    processedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    refundedAt: { type: Date, required: true, index: true }
  },
  { timestamps: true }
);

export const Refund = mongoose.model<IRefund>('Refund', RefundSchema);
