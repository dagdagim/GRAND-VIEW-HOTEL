import { Folio, IFolio, IFolioItem, IReservation, Payment, Reservation, Room, Stay } from '../models/index.js';
import { Types } from 'mongoose';
import { getRates, priceOf, round2 } from '../utils/pricing.js';
import { newCode } from '../utils/codes.js';
import { HttpError } from '../utils/http.js';

export class FolioService {
  /**
   * Recalculates all subtotal, tax, service charge, discounts, paid total and remaining balance
   */
  public static async recalculateFolio(folioId: string | Types.ObjectId): Promise<IFolio> {
    const folio = await Folio.findById(folioId).populate('payments');
    if (!folio) {
      throw new Error(`Folio ${folioId} not found`);
    }

    let subtotal = 0;
    let taxTotal = 0;
    let serviceChargeTotal = 0;

    for (const item of folio.items) {
      subtotal += item.subtotal;
      taxTotal += item.tax;
      serviceChargeTotal += item.serviceCharge;
    }

    const discountTotal = folio.discountTotal || 0;
    const grandTotal = Math.max(0, subtotal + taxTotal + serviceChargeTotal - discountTotal);

    // What the guest really paid: payments less what was given back
    const payments = await Payment.find({ folio: folio._id, status: { $in: ['PAID', 'REFUNDED'] } });
    const refunded = payments.reduce((sum, payment) => sum + (payment.refundAmount || 0), 0);
    let paidTotal = payments.reduce((sum, payment) => sum + payment.amount, 0) - refunded;

    // Older walk-in deposits were written on the folio without a payment record, so the first
    // recalculation used to erase them. Give such a deposit its record instead.
    const unrecorded = round2((folio.paidTotal || 0) - paidTotal);
    if (!folio.recalculatedAt && refunded === 0 && unrecorded > 0) {
      const reservation = await Reservation.findById(folio.reservation).select('paymentMethod');
      const method = reservation?.paymentMethod;
      const deposit = await Payment.create({
        transactionId: newCode('DEP'),
        folio: folio._id,
        reservation: folio.reservation,
        guest: folio.guest,
        amount: unrecorded,
        paymentMethod: !method || method === 'PAY_AT_HOTEL' ? 'CASH' : method,
        status: 'PAID',
        paidAt: folio.createdAt,
        notes: 'Deposit taken when the booking was made'
      });
      folio.payments.push(deposit._id as Types.ObjectId);
      paidTotal += unrecorded;
    }
    const balance = Math.round((grandTotal - paidTotal) * 100) / 100;

    folio.subtotal = Math.round(subtotal * 100) / 100;
    folio.taxTotal = Math.round(taxTotal * 100) / 100;
    folio.serviceChargeTotal = Math.round(serviceChargeTotal * 100) / 100;
    folio.grandTotal = Math.round(grandTotal * 100) / 100;
    folio.paidTotal = Math.round(paidTotal * 100) / 100;
    folio.balance = balance;

    const booking = await Reservation.findById(folio.reservation).select('status');
    const hasEnded = booking?.status === 'CANCELLED' || booking?.status === 'NO_SHOW';
    if (hasEnded) {
      // The bill of a cancelled booking stays open only while a fee or a refund is due
      if (folio.status !== 'CLOSED' && balance === 0) {
        folio.status = 'CLOSED';
        folio.closedAt = new Date();
      } else if (folio.status === 'CLOSED' && balance < 0) {
        folio.status = 'OPEN';
      } else if (folio.status === 'SETTLED') {
        folio.status = 'OPEN';
      }
    } else if (folio.status === 'CLOSED') {
      // Closed by hand earlier: leave it
    } else if (balance <= 0 && paidTotal > 0) {
      folio.status = 'SETTLED';
    } else if (folio.status === 'SETTLED' && balance > 0) {
      folio.status = 'OPEN';
    }

    folio.recalculatedAt = new Date();
    await folio.save();

    const paymentStatus =
      refunded > 0 && folio.paidTotal <= 0
        ? 'REFUNDED'
        : balance <= 0 && !(hasEnded && folio.paidTotal === 0)
          ? 'PAID'
          : folio.paidTotal > 0
            ? 'PARTIAL'
            : 'PENDING';

    // Also update reservation pricing summary
    await Reservation.findByIdAndUpdate(folio.reservation, {
      'pricing.subtotal': folio.subtotal,
      'pricing.tax': folio.taxTotal,
      'pricing.serviceCharge': folio.serviceChargeTotal,
      'pricing.discount': folio.discountTotal,
      'pricing.total': folio.grandTotal,
      'pricing.paidAmount': folio.paidTotal,
      'pricing.balance': folio.balance,
      paymentStatus
    });

    return folio;
  }

  /**
   * Post a charge to a folio (e.g. from Restaurant POS, Minibar, Laundry, etc.)
   */
  public static async addCharge(
    folioId: string | Types.ObjectId,
    item: {
      category: IFolioItem['category'];
      description: string;
      quantity: number;
      unitPrice: number;
      taxRate?: number;
      serviceChargeRate?: number;
      referenceId?: string;
      postedBy?: Types.ObjectId;
    }
  ): Promise<IFolio> {
    const folio = await Folio.findById(folioId);
    if (!folio) throw new Error('Folio not found');

    const rates = await getRates();
    const { subtotal, tax, serviceCharge, total } = priceOf(item.quantity * item.unitPrice, {
      taxRate: item.taxRate ?? rates.taxRate,
      serviceChargeRate: item.serviceChargeRate ?? rates.serviceChargeRate
    });

    folio.items.push({
      date: new Date(),
      category: item.category,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal,
      tax,
      serviceCharge,
      total,
      referenceId: item.referenceId,
      postedBy: item.postedBy
    });

    await folio.save();
    return this.recalculateFolio(folio._id);
  }

  /** Charge an order to the guest staying in a room. */
  public static async chargeRoomByRoomNumber(
    roomNumber: string,
    charge: {
      category: IFolioItem['category'];
      description: string;
      amount: number;
      referenceId?: string;
      postedBy?: Types.ObjectId;
    }
  ): Promise<{ folio: IFolio; stay: any }> {
    const room = await Room.findOne({ roomNumber: roomNumber.trim(), isActive: true });
    const stay = room && (await Stay.findOne({ room: room._id, status: 'IN_HOUSE' }).populate('guest'));
    if (!stay?.folio) throw new HttpError(400, `There is no checked-in guest in Room ${roomNumber}.`);

    const folio = await this.addCharge(stay.folio, {
      category: charge.category,
      description: charge.description,
      quantity: 1,
      unitPrice: charge.amount,
      referenceId: charge.referenceId,
      postedBy: charge.postedBy
    });
    return { folio, stay };
  }

  /** The folio of a reservation, created with its room charge when it does not exist yet. */
  public static async ensureFolio(reservation: IReservation, roomId?: Types.ObjectId): Promise<IFolio> {
    const existing = await Folio.findOne({ reservation: reservation._id });
    if (existing) return existing;

    const { pricing, nights } = reservation;
    return Folio.create({
      folioNumber: `FOL-${reservation.bookingNumber.replace('GVH-', '')}`,
      reservation: reservation._id,
      guest: (reservation.guest as any)?._id || reservation.guest,
      room: roomId,
      items: [
        {
          date: new Date(),
          category: 'ROOM_CHARGE',
          description: `Room stay - ${nights} night${nights > 1 ? 's' : ''}`,
          quantity: nights,
          unitPrice: pricing.roomRatePerNight,
          subtotal: pricing.subtotal,
          tax: pricing.tax,
          serviceCharge: pricing.serviceCharge,
          total: round2(pricing.subtotal + pricing.tax + pricing.serviceCharge)
        }
      ],
      subtotal: pricing.subtotal,
      taxTotal: pricing.tax,
      serviceChargeTotal: pricing.serviceCharge,
      discountTotal: pricing.discount || 0,
      grandTotal: pricing.total,
      paidTotal: pricing.paidAmount || 0,
      balance: pricing.balance,
      status: 'OPEN'
    });
  }
}
