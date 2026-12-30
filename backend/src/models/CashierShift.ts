import mongoose, { Schema, Document, Types } from 'mongoose';

export interface MethodTotal {
  method: string;
  received: number;
  refunded: number;
}

/** One staff member's time at the cash drawer, from counting the starting cash to counting it again. */
export interface ICashierShift extends Document {
  staff: Types.ObjectId;
  staffName: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: Date;
  openingCash: number;
  closedAt?: Date;
  closedBy?: Types.ObjectId;
  closedByName?: string;
  countedCash?: number;
  expectedCash?: number;
  difference?: number;
  notes?: string;
  totals: MethodTotal[];
}

const CashierShiftSchema = new Schema<ICashierShift>(
  {
    staff: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    staffName: { type: String, required: true },
    status: { type: String, enum: ['OPEN', 'CLOSED'], default: 'OPEN' },
    openedAt: { type: Date, required: true, index: true },
    openingCash: { type: Number, required: true, min: 0 },
    closedAt: { type: Date },
    closedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    closedByName: { type: String },
    countedCash: { type: Number },
    expectedCash: { type: Number },
    difference: { type: Number },
    notes: { type: String },
    totals: [{ _id: false, method: String, received: Number, refunded: Number }]
  },
  { timestamps: true }
);

// Nobody can have two shifts open at once
CashierShiftSchema.index({ staff: 1 }, { unique: true, partialFilterExpression: { status: 'OPEN' } });

export const CashierShift = mongoose.model<ICashierShift>('CashierShift', CashierShiftSchema);
