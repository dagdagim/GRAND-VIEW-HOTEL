import mongoose, { Schema, Document, Types } from 'mongoose';

/** A closed hotel day with its final figures. Each day is closed once, in order. */
export interface INightAudit extends Document {
  day: Date;
  closedAt: Date;
  closedBy?: Types.ObjectId;
  closedByName: string;
  notes?: string;
  figures: Record<string, any>;
}

const NightAuditSchema = new Schema<INightAudit>(
  {
    day: { type: Date, required: true, unique: true },
    closedAt: { type: Date, required: true },
    closedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    closedByName: { type: String, required: true },
    notes: { type: String },
    figures: { type: Schema.Types.Mixed, required: true }
  },
  { timestamps: true }
);

export const NightAudit = mongoose.model<INightAudit>('NightAudit', NightAuditSchema);
