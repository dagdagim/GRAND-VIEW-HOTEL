import { Response } from 'express';
import { Folio, Guest, Payment, Refund, Reservation, Stay, HotelSettings } from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { FolioService } from '../services/folioService.js';
import { PaymentService } from '../services/paymentService.js';
import { reservationSearch } from './pmsReservationController.js';
import { HttpError, sendError } from '../utils/http.js';
import { round2 } from '../utils/pricing.js';

/** Bills, newest first, with search by guest, phone, booking, folio or room. */
export const listFolios = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, search } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = 25;
    const filter: any = {};
    if (status === 'UNPAID') Object.assign(filter, { status: 'OPEN', balance: { $gt: 0 } });
    else if (status === 'REFUND_DUE') filter.balance = { $lt: 0 };
    else if (status === 'IN_HOUSE') filter.stay = { $in: await Stay.find({ status: 'IN_HOUSE' }).distinct('_id') };
    else if (status && status !== 'ALL') filter.status = String(status);

    if (search) {
      const { guestIds, roomIds, number } = await reservationSearch(String(search));
      const bookings = await Reservation.find({ bookingNumber: number }).distinct('_id');
      filter.$or = [
        { folioNumber: number },
        { guest: { $in: guestIds } },
        { room: { $in: roomIds } },
        { reservation: { $in: bookings } }
      ];
    }

    const [total, folios] = await Promise.all([
      Folio.countDocuments(filter),
      Folio.find(filter)
        .select('-items -payments')
        .populate('guest', 'firstName lastName phone')
        .populate('room', 'roomNumber')
        .populate('reservation', 'bookingNumber status checkInDate checkOutDate')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
    ]);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), folios });
  } catch (error) {
    sendError(res, error);
  }
};

/** Bills of finished stays and cancelled bookings are records and must not change. */
const assertOpenBill = async (folioId: string, takingPayment = false) => {
  const folio = await Folio.findById(folioId).populate('stay', 'status');
  if (!folio) throw new HttpError(404, 'Bill not found.');
  if (folio.status === 'CLOSED') throw new HttpError(400, 'This bill is closed because the booking was cancelled.');
  if (!takingPayment && (folio.stay as any)?.status === 'CHECKED_OUT') {
    throw new HttpError(400, 'The guest has checked out, so this bill can no longer be changed.');
  }
  return folio;
};

export const getFolioDetails = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const folio = await Folio.findById(id)
      .populate('guest')
      .populate('room')
      .populate('reservation')
      .populate('payments')
      .populate('items.postedBy', 'name');

    if (!folio) {
      res.status(404).json({ error: 'Folio not found' });
      return;
    }

    const refunds = await Refund.find({ folio: folio._id }).populate('processedBy', 'name').sort({ refundedAt: 1 });
    res.json({ folio, refunds });
  } catch (error) {
    sendError(res, error);
  }
};

export const addFolioCharge = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { category, description, quantity = 1, unitPrice } = req.body;

    if (!category || !description || unitPrice === undefined) {
      throw new HttpError(400, 'Please fill in what the charge is for and its price.');
    }
    if (!(Number(unitPrice) > 0) || !(Number(quantity) >= 1)) {
      throw new HttpError(400, 'The price and quantity must be more than zero.');
    }
    await assertOpenBill(id);

    const updatedFolio = await FolioService.addCharge(id, {
      category,
      description,
      quantity: Number(quantity),
      unitPrice: Number(unitPrice),
      postedBy: req.user?._id
    });

    await logAuditAction(
      req, 
      'ADD_FOLIO_CHARGE', 
      'Folio', 
      id, 
      `Added charge: ${description} (ETB ${unitPrice * quantity})`
    );

    res.json({ message: 'The charge was added to the bill.', folio: updatedFolio });
  } catch (error) {
    sendError(res, error);
  }
};

export const processPayment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params; // folio ID
    const { amount, paymentMethod, notes, providerReference } = req.body;

    const folio = await FolioService.recalculateFolio((await assertOpenBill(id, true))._id as any);
    const pmtAmount = Math.round((Number(amount) || 0) * 100) / 100;
    if (pmtAmount <= 0) throw new HttpError(400, 'Please enter the amount paid.');
    if (pmtAmount > folio.balance + 0.01) {
      throw new HttpError(400, `The payment is more than the balance of ETB ${Math.max(0, folio.balance).toLocaleString('en-US')}.`);
    }
    // Chapa payments are recorded only when Chapa confirms them
    if (!['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER'].includes(paymentMethod)) {
      throw new HttpError(400, 'Please choose cash, card, Telebirr or bank transfer.');
    }

    const payment = await PaymentService.initializePayment({
      folioId: folio._id.toString(),
      reservationId: folio.reservation.toString(),
      guestId: folio.guest.toString(),
      amount: pmtAmount,
      paymentMethod,
      notes,
      processedBy: req.user?._id?.toString()
    });

    // Mark confirmed
    await PaymentService.confirmPayment(payment._id.toString(), {
      providerReference: providerReference || `${paymentMethod}-REF-${Date.now()}`
    });

    const refreshedFolio = await Folio.findById(id).populate('payments');

    await logAuditAction(
      req, 
      'RECORD_PAYMENT', 
      'Payment', 
      payment._id.toString(), 
      `Recorded payment of ETB ${pmtAmount} via ${paymentMethod} on Folio #${folio.folioNumber}`
    );

    res.json({ message: 'The payment was recorded.', payment, folio: refreshedFolio });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Give money back. Front desk staff may return what the guest paid too much; anything beyond that
 * makes the bill unpaid again, so it needs a manager or an accountant.
 */
export const refundPayment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id, paymentId } = req.params;
    const { method, reference } = req.body;
    const amount = round2(Number(req.body.amount) || 0);
    const reason = String(req.body.reason || '').trim();

    const payment = await Payment.findOne({ _id: paymentId, folio: id });
    if (!payment) throw new HttpError(404, 'Payment not found.');
    if (payment.status !== 'PAID') throw new HttpError(400, 'Only a payment that was received can be refunded.');
    if (amount <= 0) throw new HttpError(400, 'Please enter the amount to give back.');
    if (!reason) throw new HttpError(400, 'Please write why the money is given back.');
    const left = round2(payment.amount - (payment.refundAmount || 0));
    if (amount > left) throw new HttpError(400, `Only ETB ${left.toLocaleString('en-US')} of this payment is left to refund.`);
    if (!['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER', 'CHAPA'].includes(method)) {
      throw new HttpError(400, 'Please choose how the money goes back.');
    }
    if (method === 'CHAPA' && payment.paymentMethod !== 'CHAPA') {
      throw new HttpError(400, 'Only a Chapa payment can go back through Chapa.');
    }
    if (method === 'CHAPA' && !String(reference || '').trim()) {
      throw new HttpError(400, 'Please make the refund in your Chapa account first, then enter its reference here.');
    }

    const before = await FolioService.recalculateFolio(payment.folio);
    const overpaid = Math.max(0, -before.balance);
    const mayRefundAll = ['SUPER_ADMIN', 'HOTEL_MANAGER', 'ACCOUNTANT'].includes(req.user?.role || '');
    if (amount > overpaid && !mayRefundAll) {
      throw new HttpError(
        403,
        overpaid > 0
          ? `Only ETB ${overpaid.toLocaleString('en-US')} is due back to the guest. A larger refund needs a manager.`
          : 'Nothing is due back to the guest on this bill. A refund here needs a manager.'
      );
    }

    const folio = await PaymentService.processRefund({
      paymentId,
      amount,
      method,
      reason,
      reference: String(reference || '').trim() || undefined,
      processedBy: req.user?._id
    });
    // Money returned after check-out no longer counts as spent by the guest
    if (await Stay.exists({ folio: folio._id, status: 'CHECKED_OUT' })) {
      await Guest.updateOne({ _id: folio.guest }, { $inc: { totalSpend: -amount } });
    }

    await logAuditAction(
      req,
      'REFUND_PAYMENT',
      'Payment',
      paymentId,
      `Refunded ETB ${amount} (${method}) on bill ${folio.folioNumber}. Reason: ${reason}`
    );
    res.json({ message: `ETB ${amount.toLocaleString('en-US')} was refunded.`, folio });
  } catch (error) {
    sendError(res, error);
  }
};

export const applyDiscount = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { discountAmount, reason } = req.body;

    const folio = await assertOpenBill(id);
    const amount = Number(discountAmount);
    const beforeDiscount = folio.subtotal + folio.taxTotal + folio.serviceChargeTotal;
    if (!(amount >= 0 && amount <= beforeDiscount)) {
      throw new HttpError(400, `The discount must be between 0 and ETB ${beforeDiscount.toLocaleString('en-US')}.`);
    }
    folio.discountTotal = amount;
    await folio.save();

    const updatedFolio = await FolioService.recalculateFolio(folio._id);

    await logAuditAction(
      req, 
      'APPLY_DISCOUNT', 
      'Folio', 
      id, 
      `Applied discount of ETB ${discountAmount}. Reason: ${reason}`
    );

    res.json({ message: 'The discount was applied.', folio: updatedFolio });
  } catch (error) {
    sendError(res, error);
  }
};

export const getInvoice = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params; // folio ID
    const folio = await Folio.findById(id)
      .populate('guest')
      .populate('room')
      .populate({
        path: 'reservation',
        populate: [{ path: 'roomType' }]
      })
      .populate('payments')
      .populate('stay');

    if (!folio) {
      res.status(404).json({ error: 'Folio not found' });
      return;
    }

    const hotel = await HotelSettings.findOne();

    res.json({
      invoiceNumber: `INV-${folio.folioNumber.replace('FOL-', '')}`,
      invoiceDate: new Date(),
      hotel,
      folio,
      guest: folio.guest,
      reservation: folio.reservation,
      stay: folio.stay,
      room: folio.room,
      items: folio.items,
      payments: folio.payments,
      totals: {
        subtotal: folio.subtotal,
        taxTotal: folio.taxTotal,
        serviceChargeTotal: folio.serviceChargeTotal,
        discountTotal: folio.discountTotal,
        grandTotal: folio.grandTotal,
        paidTotal: folio.paidTotal,
        balance: folio.balance
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};
